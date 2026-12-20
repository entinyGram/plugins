import { composite, sizes } from './composite.js'
const cls = inu.jvm.cls
function attempt(fn: () => void) {
  try {
    fn()
  } catch {}
}

// Feed a separate renderer, never replace Telegram's UI or PiP sink.
function source(owner: JavaObject, stream: boolean, local: boolean) {
  if (stream) {
    const sinks = owner.getField('rtmpStreamVideoSinks')
    if (!sinks) throw Error('No stream picture')
    return { sinks, add: 'addSink', remove: 'removeSink' }
  }
  const reflect = cls('java.lang.reflect.Array')
  let sinks
  if (!local && owner.call('getGroupCall')) {
    const values = owner.getField('remoteSinks').call('values').call('toArray')
    for (let i = 0; i < reflect.callStatic('getLength', values); i++) {
      const item = reflect.callStatic('get', values, i)
      if (item && !item.call('isUnused')) {
        sinks = item
        break
      }
    }
  } else sinks = reflect.callStatic('get', owner.getField(local ? 'localSink' : 'remoteSink'), 0)
  if (!sinks) throw Error('No active video source')
  return { sinks, add: 'addExtra', remove: 'removeExtra' }
}

function persist(file: JavaObject, path: string) {
  const size = Number(file.call('length'))
  if (!size || size > inu.fs.quota() - inu.fs.usage()) throw Error('Video too large')
  const input = new (cls('java.io.FileInputStream'))(file)
  const tmp = path + '.part'
  try {
    const channel = input.call('getChannel')
    const buf = cls('java.nio.ByteBuffer').callStatic('allocate', 262144)
    inu.fs.write(tmp, new Uint8Array(0))
    let copied = 0
    while (copied < size) {
      buf.call('clear')
      const n = channel.call('read', buf)
      if (n <= 0) throw Error('Short read')
      inu.fs.append(tmp, buf.call('array').subarray(0, n))
      copied += n
    }
    if (Number(inu.fs.stat(tmp).size) !== size) throw Error('Incomplete MP4')
    inu.fs.move(tmp, path)
  } finally {
    input.call('close')
    if (inu.fs.exists(tmp)) inu.fs.rm(tmp)
  }
}

// Try the platform default first. Some devices expose another usable
// encoder (including software implementations) for the same MIME type.
function* candidates(mime: string) {
  yield ''
  const list = cls('android.media.MediaCodecList')
  const count = Number(list.callStatic('getCodecCount'))
  const array = cls('java.lang.reflect.Array')
  for (let i = 0; i < count; i++) {
    const info = list.callStatic('getCodecInfoAt', i)
    if (!info.call('isEncoder')) continue
    const types = info.call('getSupportedTypes')
    for (let j = 0; j < array.callStatic('getLength', types); j++) {
      if (String(array.callStatic('get', types, j)).toLowerCase() === mime) {
        yield String(info.call('getName'))
        break
      }
    }
  }
}

export function video(owner: JavaObject, stream: boolean, path: string, mode = 0, quality = 0) {
  const [width, height, bitrate] = sizes[quality]
  const codec = cls('android.media.MediaCodec')
  const format = cls('android.media.MediaFormat')
  const Info = cls('android.media.MediaCodec$BufferInfo')
  const file = cls('java.io.File').callStatic('createTempFile', 'inu-rec-', '.mp4', owner.call('getCacheDir'))
  const encoders: JavaObject[] = []
  const tracks = [-1, -1]
  const last = [-1, -1]
  let surface: JavaObject | undefined
  let scene: ReturnType<typeof composite> | undefined
  let mux: JavaObject | undefined
  let started = false,
    disposed = false,
    written = false
  let visible = false
  let samples = 0,
    firstVideo = -1,
    picture = false,
    syncAt = 1000

  function drain(i: number, final = false) {
    // Keep the first keyframe in the codec until the muxer has both formats.
    if (!started && tracks[i] >= 0) return
    const encoder = encoders[i]
    const info = new Info()
    let retries = final ? 10 : 0
    for (let n = 0; n < 64; n++) {
      const index = encoder.call('dequeueOutputBuffer', info, final ? 3000 : 0)
      if (index === -1) {
        // MediaCodec may report TRY_AGAIN_LATER before returning the final frames.
        if (retries-- > 0) continue
        return
      }
      if (index === -2) {
        tracks[i] = mux!.call('addTrack', encoder.call('getOutputFormat'))
        if (tracks.every((t) => t >= 0)) {
          mux!.call('start')
          started = true
        }
        if (!started) return
        continue
      }
      if (index < 0) continue
      try {
        const flags = info.getField('flags')
        if (started && info.getField('size') > 0 && !(flags & 2)) {
          const raw = Number(info.getField('presentationTimeUs'))
          if (i === 0 && firstVideo < 0) {
            if (!(flags & 1)) continue
            firstVideo = raw
          }
          const pts = Math.max(last[i] + 1, i === 0 ? raw - firstVideo : raw)
          last[i] = pts
          info.setField('presentationTimeUs', pts)
          mux!.call('writeSampleData', tracks[i], encoder.call('getOutputBuffer', index), info)
          if (i === 0) written = true
        }
        if (flags & 4) return
      } finally {
        encoder.call('releaseOutputBuffer(IZ)V', index, false)
      }
    }
  }

  function close(save = true) {
    if (disposed) return false
    disposed = true
    attempt(() => scene?.close())
    if (save && encoders.length === 2) {
      attempt(() => encoders[0].call('signalEndOfInputStream'))
      attempt(() => {
        const input = encoders[1].call('dequeueInputBuffer', 5000)
        if (input >= 0) encoders[1].call('queueInputBuffer', input, 0, 0, Math.floor((samples * 1000000) / 16000), 4)
      })
      for (let i = 0; i < 2; i++) attempt(() => drain(i, true))
    }
    for (const encoder of encoders) {
      attempt(() => encoder.call('stop'))
      attempt(() => encoder.call('release'))
    }
    if (surface) attempt(() => surface!.call('release'))
    try {
      if (started) mux!.call('stop')
      if (!save || !picture || !written || last[1] < 0) return false
      const duration = (samples * 1000000) / 16000
      if (last.some((pts) => Math.abs(pts - duration) > 500000)) return false
      persist(file, path)
      return true
    } finally {
      if (mux) attempt(() => mux!.call('release'))
      attempt(() => file.call('delete'))
    }
  }

  try {
    mux = new (cls('android.media.MediaMuxer'))(file.call('getAbsolutePath'), 0)
    const v = format.callStatic('createVideoFormat', 'video/avc', width, height)
    for (const [k, n] of [
      ['color-format', 0x7f000789],
      ['bitrate', bitrate],
      ['frame-rate', 10],
      ['i-frame-interval', 1],
    ])
      v.call('setInteger', k, n)
    const a = format.callStatic('createAudioFormat', 'audio/mp4a-latm', 16000, 1)
    a.call('setInteger', 'aac-profile', 2)
    a.call('setInteger', 'bitrate', 48000)
    for (const f of [v, a]) {
      const mime = String(f.call('getString', 'mime'))
      let ready = false
      const tried = new Set<string>()
      for (const name of candidates(mime)) {
        if (tried.has(name)) continue
        let enc: JavaObject | undefined
        try {
          const next: JavaObject = name ? codec.callStatic('createByCodecName', name)
            : codec.callStatic('createEncoderByType', mime)
          enc = next
          attempt(() => tried.add(String(next.call('getName'))))
          next.call('configure(Landroid/media/MediaFormat;Landroid/view/Surface;Landroid/media/MediaCrypto;I)V',
            f, null, null, 1)
          if (f === v) surface = next.call('createInputSurface')
          next.call('start')
          encoders.push(next)
          ready = true
          break
        } catch {
          if (f === v && surface) {
            attempt(() => surface!.call('release'))
            surface = undefined
          }
          attempt(() => enc?.call('release'))
        }
      }
      if (!ready) throw Error('No compatible encoder')
    }
    scene = composite(surface!, mode, quality, (local) => source(owner, stream, local))
    return {
      close,
      pause: () => scene!.pause(),
      visible: () => visible,
      lowSpace() {
        let free = inu.fs.quota() - inu.fs.usage()
        attempt(() => {
          const disk = Number(file.call('getUsableSpace'))
          if (Number.isFinite(disk) && disk >= 0) free = Math.min(free, disk)
        })
        return Number(file.call('length')) + 2000000 >= free
      },
      push(bytes: Uint8Array) {
        drain(1)
        drain(0)
        const ms = Math.floor(samples / 16)
        if (!written && ms >= syncAt) {
          syncAt = ms + 1000
          attempt(() => {
            const params = new (cls('android.os.Bundle'))()
            params.call('putInt', 'request-sync', 0)
            encoders[0].call('setParameters', params)
          })
          if (ms >= 6000) throw Error('No keyframe')
        }
        visible = scene!.draw(ms)
        picture ||= visible
        drain(0)

        const audio = encoders[1]
        for (let pos = 0; pos < bytes.length;) {
          let id = audio.call('dequeueInputBuffer', 2000)
          for (let retry = 0; id < 0 && retry < 4; retry++) {
            drain(0)
            drain(1)
            id = audio.call('dequeueInputBuffer', 2000)
          }
          if (id < 0) throw Error('AAC stalled')
          const input = audio.call('getInputBuffer', id)
          input.call('clear')
          const count = Math.min(input.call('remaining') & ~1, bytes.length - pos)
          if (!count) throw Error('Invalid AAC buffer')
          input.call('put([B)Ljava/nio/ByteBuffer;', bytes.slice(pos, pos + count))
          audio.call('queueInputBuffer', id, 0, count, Math.floor((samples * 1000000) / 16000), 0)
          pos += count
          samples += count / 2
          drain(1)
        }
      },
    }
  } catch (e) {
    close(false)
    throw e
  }
}
