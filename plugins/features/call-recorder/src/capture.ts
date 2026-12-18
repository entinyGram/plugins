import { block, decode, mix } from './audio.js'

const cls = inu.jvm.cls
const Service: any = cls('org.telegram.messenger.voip.VoIPService')
const Clock: any = cls('android.os.SystemClock')
const Thread: any = cls('java.lang.Thread')
const BufferClass = cls('java.nio.ByteBuffer')
const Queue = cls('java.util.concurrent.ArrayBlockingQueue')
const Atomic = cls('java.util.concurrent.atomic.AtomicBoolean')
const established = Service.getStaticField('STATE_ESTABLISHED')

export function current(): JavaObject | null {
  const call = Service.callStatic('getSharedInstance')
  return call && call.call('getCallState') === established && !call.call('isHangingUp') ? call : null
}

export function same(call: JavaObject) {
  const live = current()
  return live !== null && call.call('equals', live)
}

export function attach(call: JavaObject) {
  const owner: any = call
  const running: any = new Atomic(false)
  const failed: any = new Atomic(false)
  const off: Array<() => void> = []
  const start = Number(Clock.callStatic('elapsedRealtime'))
  let cursor = 0
  let heard = false
  let lastRemote = 0
  function lane(mic: boolean) {
    const thread = mic ? 'AudioRecordJavaThread' : 'AudioTrackJavaThread'
    const free: any = new Queue(64)
    const ready: any = new Queue(64)
    for (let n = 0; n < 64; n++)
      free.call('offer', BufferClass.callStatic('allocate', 1940))
    // Only copy completed I/O. Never change the caller's position or do disk I/O here.
    const copy = inu.xposed.routine((ctx) => {
      if (!running.get() || ctx.throwable !== null || ctx.returnValue <= 0) return
      if (Thread.currentThread().getName() !== thread) return
      try {
        if (!owner.equals(Service.getSharedInstance()) || owner.getCallState() !== established || owner.isHangingUp()) {
          running.set(false)
          return
        }
        if (mic && owner.isMicMute()) return
        const src = ctx.args[0]
        const length = ctx.returnValue
        const channels = ctx.thisObject.getChannelCount()
        const rate = ctx.thisObject.getSampleRate()
        if (ctx.thisObject.getAudioFormat() !== 2 || length > 1920 || length * 100 !== rate * channels * 2) {
          failed.set(true)
          return
        }
        const frame = free.poll()
        if (frame === null) {
          failed.set(true)
          return
        }
        const view = src.duplicate()
        const pos = mic ? 0 : src.position() - length
        view.clear()
        view.limit(pos + length)
        view.position(pos)
        frame.clear()
        frame.putLong(Clock.elapsedRealtime())
        frame.putInt(rate)
        frame.putInt(channels)
        frame.putInt(length)
        frame.put(view)
        frame.flip()
        if (!ready.offer(frame)) failed.set(true)
      } catch (e) {
        failed.set(true)
      }
    })
    const type = cls(mic ? 'android.media.AudioRecord' : 'android.media.AudioTrack')
    const sig = mic ? 'read(Ljava/nio/ByteBuffer;I)I' : 'write(Ljava/nio/ByteBuffer;II)I'
    off.push(inu.xposed.hookMethod(type.getDeclaredMethod(sig), { after: copy }))
    const frames = new Map<number, Int16Array>()
    let next = 0
    return {
      frames,
      drain() {
        for (let i = 0; i < 64; i++) {
          const frame = ready.call('poll')
          if (!frame) break
          try {
            const data: Uint8Array = frame.call('array')
            const meta = new DataView(data.buffer, data.byteOffset, 20)
            const when = meta.getUint32(0) * 4294967296 + meta.getUint32(4)
            const tick = Math.max(0, Math.floor((when - start) / 10) - 1)
            const rate = meta.getInt32(8)
            const channels = meta.getInt32(12)
            const size = meta.getInt32(16)
            const index = Math.max(next, tick, cursor)
            if (index - tick > 50 || frames.size >= 128) throw Error('Audio clock drift')
            frames.set(index, decode(data.subarray(20, 20 + size), rate, channels))
            next = index + 1
            if (!mic) { heard = true; lastRemote = tick }
          } finally {
            free.call('offer', frame)
          }
        }
      },
    }
  }

  function close() {
    running.call('set', false)
    for (const remove of off.splice(0)) {
      try { remove() } catch { console.warn('Could not detach inactive audio hook') }
    }
  }
  try {
    const remote = lane(false)
    const local = lane(true)
    running.call('set', true)
    return {
      close,
      active: () => running.call('get') && same(call),
      heard: () => heard,
      read(max: number, final = false) {
        if (failed.call('get')) throw Error('Audio capture interrupted')
        remote.drain()
        local.drain()
        const elapsed = Number(Clock.callStatic('elapsedRealtime')) - start
        if (elapsed - lastRemote * 10 > 3000) throw Error('No WebRTC playout')
        const end = Math.floor(elapsed / 10) - (final ? 0 : 10)
        const count = Math.max(0, Math.min(end - cursor, max))
        if (count > 300) throw Error('Audio worker stalled')
        const out = new Uint8Array(count * block)
        const view = new DataView(out.buffer)
        for (let i = 0; i < count; i++, cursor++) {
          mix(view, i, remote.frames.get(cursor), local.frames.get(cursor))
          remote.frames.delete(cursor)
          local.frames.delete(cursor)
        }
        return out
      },
    }
  } catch (e) {
    close()
    throw e
  }
}
