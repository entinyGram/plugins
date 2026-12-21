import { expect, test } from 'bun:test'

let now = 0, muted = false, thread = '', failRead = false
const hooks = new Map<string, Function>()
class Handle {
  call(name: string, ...args: any[]) { return (this as any)[name](...args) }
}
class Atomic extends Handle {
  value = false
  get() { return this.value }
  set(v: boolean) { this.value = v }
}
class Queue extends Handle {
  items: any[] = []
  offer(x: unknown) { this.items.push(x); return true }
  poll() { return this.items.shift() ?? null }
}
class Frame extends Handle {
  buf = Buffer.alloc(1940)
  i = 0
  clear() { this.i = 0 }
  putInt(n: number) { this.i = this.buf.writeInt32BE(n, this.i) }
  putLong(n: number) { this.i = this.buf.writeBigInt64BE(BigInt(n), this.i) }
  put(src: any) { this.buf.set(src.data.subarray(src.pos, src.end), this.i) }
  flip() {}
  array() { return this.buf.slice() }
}
class Service extends Handle {
  equals(other: unknown) { return this === other }
  isMicMute() { return muted }
  getCallState() { return 3 }
  isHangingUp() { return false }
}
let service = new Service()
const classes: Record<string, any> = {
  VoIPService: { getStaticField: () => 3, getSharedInstance: () => service, callStatic: () => service },
  SystemClock: { callStatic: () => now, elapsedRealtime: () => now },
  Thread: { currentThread: () => ({ getName: () => thread }) },
  ByteBuffer: { callStatic: () => new Frame() },
  ArrayBlockingQueue: Queue,
  AtomicBoolean: Atomic,
}
;(globalThis as any).inu = {
  jvm: { cls: (name: string) => classes[name.split('.').pop()!] ?? { getDeclaredMethod: (s: string) => s.split('(')[0] } },
  xposed: {
    routine: (fn: Function) => fn,
    hookMethod(name: string, opts: any) {
      if (failRead && name === 'read') throw Error('unsupported')
      hooks.set(name, opts.after)
      return () => hooks.delete(name)
    },
  },
}
const { attach } = await import('../src/capture')
function send(mic: boolean, value: number, otherThread = false) {
  thread = otherThread ? 'music' : mic ? 'AudioRecordJavaThread' : 'AudioTrackJavaThread'
  const data = Buffer.alloc(960)
  for (let i = 0; i < 960; i += 2) data.writeInt16LE(value, i)
  const src = {
    position: () => 960,
    duplicate: () => ({ data, clear() {}, limit(n: number) { this.end = n }, position(n: number) { this.pos = n } }),
  }
  hooks.get(mic ? 'read' : 'write')!({
    throwable: null, returnValue: 960, args: [src],
    thisObject: { getChannelCount: () => 1, getSampleRate: () => 48000, getAudioFormat: () => 2 },
  })
}
test('active session mixes both directions, excludes muted mic and unrelated audio, stops on call change', () => {
  const sink = attach(service as any)
  now += 10
  send(true, 1000)
  send(false, 2500)
  muted = true
  now += 10
  send(true, 5000)
  send(false, 2500)
  now += 10
  send(false, 5000, true)
  const out = Buffer.from(sink.read(100, true))
  expect([0, 320, 640].map(i => out.readInt16LE(i))).toEqual([3500, 2500, 0])
  service = new Service()
  send(false, 100)
  expect(sink.active()).toBe(false)
  sink.close()
  expect(hooks.size).toBe(0)
})
test('unavailable microphone hook rolls back the playout hook', () => {
  failRead = true
  expect(() => attach(service as any)).toThrow()
  expect(hooks.size).toBe(0)
  failRead = false
})
test('bounded queue fails closed and absent playout times out', () => {
  const sink = attach(service as any)
  for (let i = 0; i < 257; i++) send(false, 1)
  expect(() => sink.read(100)).toThrow()
  sink.close()
  const fresh = attach(service as any)
  now += 3100
  expect(() => fresh.read(100)).toThrow()
  fresh.close()
})
test('RTMP matches the player session only and never hooks the microphone', () => {
  const sink = attach(service as any, 123)
  expect(hooks.has('read')).toBe(false)
  const write = hooks.get('write')!
  const data = Buffer.alloc(640)
  data.writeInt16LE(1122, 0)
  data.writeInt16LE(3344, 320)
  const packet = (id: number) => write({
    throwable: null, returnValue: data.length,
    args: [{ position: () => data.length, duplicate: () => ({
      data, clear() {}, limit(n: number) { this.end = n }, position(n: number) { this.pos = n },
    }) }],
    thisObject: { getAudioSessionId: () => id, getChannelCount: () => 1,
      getSampleRate: () => 16000, getAudioFormat: () => 2 },
  })
  now += 20
  packet(456)
  expect(sink.heard()).toBe(false)
  packet(123)
  const out = Buffer.from(sink.read(100, true))
  expect(out.readInt16LE(0)).toBe(1122)
  expect(out.readInt16LE(320)).toBe(3344)
  sink.close()
  expect(hooks.size).toBe(0)
})
test('RTMP survives initial buffering and long gaps without admitting other sessions', () => {
  const sink = attach(service as any, 123)
  const write = hooks.get('write')!
  function packet(id: number, size = 320) {
    const data = Buffer.alloc(size, 1)
    write({
      throwable: null, returnValue: size,
      args: [{ position: () => size, duplicate: () => ({
        data, clear() {}, limit(n: number) { this.end = n }, position(n: number) { this.pos = n },
      }) }],
      thisObject: { getAudioSessionId: () => id, getChannelCount: () => 1,
        getSampleRate: () => 16000, getAudioFormat: () => 2 },
    })
  }
  function wait(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) {
      now += 100
      if (i % 10 === 0) packet(456)
      const pcm = sink.read(300)
      expect(pcm.every(n => n === 0)).toBe(true)
      expect(pcm.length).toBe(i === 0 && !sink.heard() ? 0 : 3200)
    }
    expect(sink.waitingForStream()).toBe(true)
  }
  wait(20)
  expect(sink.heard()).toBe(false)
  for (const gap of [65, 20]) {
    packet(123)
    now += 100
    expect(Buffer.from(sink.read(300)).readInt16LE(9 * 320)).toBe(257)
    expect(sink.waitingForStream()).toBe(false)
    packet(123, 1)
    wait(gap)
  }
  sink.close()
  expect(hooks.size).toBe(0)
})
test('stopping within a clock tick preserves buffered samples', () => {
  const sink = attach(service as any)
  send(false, 712)
  send(false, 713)
  sink.close()
  const out = Buffer.from(sink.read(300, true))
  expect(out.length).toBe(640)
  expect(out.readInt16LE(320)).toBe(713)
})
