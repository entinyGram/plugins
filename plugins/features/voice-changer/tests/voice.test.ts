// Run with bun test tests/voice.test.ts. This exercises the routine bodies in
// JS with a minimal bridge double. ART timings and device routing need hardware.
import { expect, test } from 'bun:test'

const prefs = new Map([['preset', 'deep'], ['scope', 'messages']])
const hooks = new Map<string, Function>()
let page: any
let thread = ''
let release = 0
let played: Uint8Array | undefined
let onWrite = () => {}

function buffer(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer)
  return {
    capacity: () => bytes.length, isDirect: () => true, isReadOnly: () => false,
    duplicate() { return this }, clear() {}, order() {},
    getShort: (i: number) => view.getInt16(i, true),
    putShort: (i: number, x: number) => view.setInt16(i, x, true),
    call: (method: string) => method === 'array' ? bytes : null,
  }
}

class Bridge {
  static getDeclaredMethod(name: string) { return name }
  static getStaticField() { return 0 }
  static currentThread() { return { getName: () => thread } }
  static identityHashCode(obj: any) { return obj.id }
  static round = Math.round
  static cos = Math.cos
  static callStatic(method: string, a: any, b: number, c: number) {
    if (method === 'allocate') return { call: () => new Int32Array(a) }
    if (method === 'setInt') a[b] = c
    if (method === 'wrap') return buffer(a.slice())
    if (method === 'getInstance') throw Error('use default locale')
  }

  values: any[] = [null, null, null]
  epoch = 0
  incrementAndGet() { return ++this.epoch }
  get(i?: number) { return i == null ? this.epoch : this.values[i] }
  call(method: string, a: any, b: any) {
    if (method === 'get') return this.get(a)
    if (method === 'set') this.values[a] = b
    if (method === 'release') release++
    if (method.startsWith('write')) {
      played = a
      onWrite()
      return a.length
    }
  }
}

const identity = (a: any) => a
Object.assign(globalThis, {
  localStorage: { getItem: (key: string) => prefs.get(key), setItem: (k: string, v: string) => prefs.set(k, v) },
  inu: {
    jvm: {
      cls: () => Bridge, routine: identity,
      defineClass: ({ staticMethods: { render } }: any) => ({
        render: render.body, callStatic: (_: string, ...args: any[]) => render.body(...args),
      }),
    },
    xposed: {
      routine: identity,
      hookMethod(name: string, options: any) {
        hooks.set(name, options.after)
        return () => hooks.delete(name)
      },
    },
    ui: { settingsPage: (p: any) => ({ ...p, invalidate() {} }), toast() {},
      slider: identity, select: identity, button: identity, separator: identity },
    registerSettings(p: any) { page = p }, onUnload() {},
  },
})

const { DSP, profiles, state } = await import('../src/dsp')
await import('../src/index')
const read = hooks.get('read(Ljava/nio/ByteBuffer;I)I')!
const recorder = { id: 1, getChannelCount: () => 1, getSampleRate: () => 48000, getAudioFormat: () => 2 }
function capture(name: string, input: number, bytes = 4096, device = recorder) {
  thread = name
  const data = new Uint8Array(4096).fill(input)
  read({ args: [buffer(data)], returnValue: bytes, thisObject: device })
  return data
}

test('all effects preserve chunk continuity, PCM bounds and bypass', () => {
  for (const rate of [8000, 16000, 44100, 48000, 96000]) {
    for (let i = 0; i < profiles.length; i++) {
      const raw = Int16Array.from({ length: 9500 }, (_, j) => Math.round(32767 * Math.sin(j * 0.123)))
      const render = (mix: number, size: number) => {
        const s = state(i, mix, -45, 3000, 60)
        const copy = raw.slice()
        const pcm = buffer(new Uint8Array(copy.buffer))
        pcm.putShort = (at, x) => {
          if (!Number.isFinite(x) || x < -32768 || x > 32767) throw Error(profiles[i][0])
          copy[at / 2] = x
        }
        for (let at = 0; at < copy.byteLength; at += size)
          DSP.render(pcm, at, Math.min(at + size, copy.byteLength), rate, s)
        return copy
      }
      expect(render(0, 320)).toEqual(raw)
      const wet = render(100, 640)
      expect(wet).toEqual(render(100, raw.byteLength))
      if (i) expect(wet.some((x, j) => x !== raw[j])).toBe(true)
    }
  }
})

test('legacy migration, malformed reads, isolated routes and restart', () => {
  const voice = 'AudioRecorderCapture'
  const dry = new Uint8Array(4096).fill(42)
  for (const name of ['AudioRecordJavaThread', 'unrelated']) expect(capture(name, 42)).toEqual(dry)
  for (const count of [-3, 0, 13, 4098]) expect(capture(voice, 42, count)).toEqual(dry)
  expect(capture(voice, 42, 4096, { ...recorder, getChannelCount: () => 2 })).toEqual(dry)
  expect(capture(voice, 42)).not.toEqual(dry)
  expect(capture('RoundVideoAudioEncoder', 0).some(Boolean)).toBe(false)
  hooks.get('startRecording()V')!()
  expect(capture(voice, 0).some(Boolean)).toBe(false)
  capture('recordQueue', 42)
  expect(capture(voice, 0, 4096, { ...recorder, id: 2 }).some(Boolean)).toBe(false)
})

test('preview renders a copy, cancels cleanly and only Apply persists a route', async () => {
  const select = (id: string) => page.items().find((item: any) => item.id === id + '.preset')
  const click = (label: string, index: number) => page.items().filter((item: any) => item.text === label)[index].onClick()
  function listen() {
    return new Promise<void>(resolve => {
      onWrite = resolve
      click('Play synthetic sample', 2)
    })
  }
  select('calls').onChange(4)
  await listen()
  expect(played?.length).toBe(32000)
  const wet = played
  page.items().find((item: any) => item.id === 'calls.intensity').onChange(50)
  expect(release).toBe(1)
  page.onClose()
  expect(release).toBe(1)
  expect(select('calls').selected).toBe(0)
  await listen()
  expect(played).not.toEqual(wet)
  select('calls').onChange(4)
  click('Apply', 2)
  expect(prefs.get('calls.preset')).toBe('robot')
  expect(capture('AudioRecordJavaThread', 42)[101]).not.toBe(42)
  for (const [i, id] of ['voice', 'round', 'calls'].entries()) {
    select(id).onChange(0)
    click('Apply', i)
  }
  expect(hooks.size).toBe(0)
})
