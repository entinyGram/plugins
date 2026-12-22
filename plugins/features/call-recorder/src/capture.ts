import { Packetizer } from './stream.js'
import { block, mix } from './audio.js'

const cls = inu.jvm.cls
export let setupFailed = false
function resolve<T>(get: () => T): T {
  try {
    return get()
  } catch {
    setupFailed = true
    return null as T
  }
}
const Service: any = resolve(() => cls('org.telegram.messenger.voip.VoIPService'))
const Clock: any = resolve(() => cls('android.os.SystemClock'))
const Thread: any = resolve(() => cls('java.lang.Thread'))
const BufferClass: any = resolve(() => cls('java.nio.ByteBuffer'))
const Queue: any = resolve(() => cls('java.util.concurrent.ArrayBlockingQueue'))
const Atomic: any = resolve(() => cls('java.util.concurrent.atomic.AtomicBoolean'))
const established: any = resolve(() => Service.getStaticField('STATE_ESTABLISHED'))

if (established == null) setupFailed = true
export function current(): JavaObject | null {
  if (setupFailed) return null
  const call = Service.callStatic('getSharedInstance')
  return call && call.call('getCallState') === established && !call.call('isHangingUp') ? call : null
}

export function same(call: JavaObject) {
  const live = current()
  return live !== null && call.call('equals', live)
}

export function attach(call: JavaObject, session = 0, boost = false) {
  const stream = session > 0
  const levels = { remote: 1, mic: 1, boost }
  const depth = stream ? 64 : 256
  const owner: any = call
  const running: any = new Atomic(false)
  const failed: any = new Atomic(false)
  const off: Array<() => void> = []
  let start: number
  let cursor = 0
  let heard = false
  let lastRemote = 0
  function lane(mic: boolean) {
    const thread = mic ? 'AudioRecordJavaThread' : 'AudioTrackJavaThread'
    const capacity = stream ? 32768 : 1920
    let packets = new Packetizer()
    let lastWrite = 0
    const free: any = new Queue(depth)
    const ready: any = new Queue(depth)
    for (let n = 0; n < depth; n++) free.call('offer', BufferClass.callStatic('allocate', capacity + 20))
    // Only copy completed I/O. Never change the caller's position or do disk I/O here.
    const copy = inu.xposed.routine((ctx) => {
      if (!running.get() || ctx.throwable !== null || ctx.returnValue <= 0) return
      if (!stream && Thread.currentThread().getName() !== thread) return
      if (stream && ctx.thisObject.getAudioSessionId() !== session) return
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
        if (
          ctx.thisObject.getAudioFormat() !== 2 ||
          length > capacity ||
          (!stream && length * 100 !== rate * channels * 2)
        ) {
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
      drain(final: boolean) {
        for (let i = 0; i < depth; i++) {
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
            // Do not join a partial sample from before a dropout to new audio.
            if (stream && when - lastWrite > 3000) packets = new Packetizer()
            lastWrite = when
            const batch = packets.push(data.subarray(20, 20 + size), rate, channels)
            const first = Math.max(next, tick - batch.length + 1, cursor)
            if (first - tick > 100 || frames.size + batch.length > 320) throw Error('Audio clock drift')
            for (const pcm of batch) {
              next = Math.max(next, first)
              frames.set(next++, pcm)
              if (!mic) {
                heard = true
                lastRemote = tick
              }
            }
          } finally {
            free.call('offer', frame)
          }
        }
        if (final) {
          const tail = packets.flush()
          if (tail) {
            next = Math.max(cursor, next)
            frames.set(next++, tail)
            if (!mic) heard = true
          }
        }
        return next
      },
    }
  }

  function close() {
    running.call('set', false)
    for (const remove of off.splice(0)) {
      try {
        remove()
      } catch {
        console.warn('Could not detach inactive audio hook')
      }
    }
  }
  try {
    const remote = lane(false)
    const local = stream ? undefined : lane(true)
    start = Number(Clock.callStatic('elapsedRealtime'))
    running.call('set', true)
    return {
      close,
      active: () => running.call('get') && same(call),
      heard: () => heard,
      waitingForStream: () => stream && (!heard || Number(Clock.callStatic('elapsedRealtime')) - start - lastRemote * 10 > 3000),
      read(max: number, final = false) {
        if (failed.call('get')) throw Error('Audio hook failed or queue full')
        const buffered = Math.max(remote.drain(final), local?.drain(final) ?? 0)
        const elapsed = Number(Clock.callStatic('elapsedRealtime')) - start
        // RTMP can buffer indefinitely. Keep emitting timed silence for the muxer
        // while the session controller checks for a replacement player or call end.
        if (!stream && !final && elapsed - lastRemote * 10 > 3000) throw Error('No matching playout')
        const due = Math.floor(elapsed / 10) - 10
        if (!final && due - cursor > 300) throw Error('Audio worker stalled')
        // At stop, include queued frames even if the device delivered them in a burst.
        const end = final ? Math.max(buffered, Math.min(cursor + 300, due + 10)) : due
        const count = Math.max(0, Math.min(end - cursor, max))
        const out = new Uint8Array(count * block)
        const view = new DataView(out.buffer)
        for (let i = 0; i < count; i++, cursor++) {
          mix(view, i, remote.frames.get(cursor), local?.frames.get(cursor), levels)
          remote.frames.delete(cursor)
          local?.frames.delete(cursor)
        }
        return out
      },
    }
  } catch (e) {
    close()
    throw e
  }
}
