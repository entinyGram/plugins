import { copyMarker, stagingName } from './recovery.js'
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
  const tmp = stagingName(path, size)
  const input = new (cls('java.io.FileInputStream'))(file)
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
    if (inu.fs.exists(tmp) && Number(inu.fs.stat(tmp).size) !== size) inu.fs.rm(tmp)
  }
}

export function resumeVideo(path: string, basename: string, size: number) {
  if (!copyMarker(path, basename, size)) return false
  const ctx = cls('org.telegram.messenger.ApplicationLoader').getStaticField('applicationContext')
  const dir = ctx.call('getCacheDir')
  const file = new (cls('java.io.File'))(dir, basename)
  if (!file.call('exists')) return true
  if (file.call('getCanonicalPath') !== file.call('getAbsolutePath') || Number(file.call('length')) !== size)
    return false
  if (!inu.fs.exists(path)) persist(file, path)
  if (Number(inu.fs.stat(path).size) !== size) return false
  return !!file.call('delete')
}

// Try the platform default first. Some devices expose another usable
// encoder (including software implementations) for the same MIME type.
function* candidates(mime: string, hardwareOnly = false) {
  if (!hardwareOnly) yield ''
  if (hardwareOnly && Number(cls('android.os.Build$VERSION').getStaticField('SDK_INT')) < 29) return
  const list = cls('android.media.MediaCodecList')
  const count = Number(list.callStatic('getCodecCount'))
  const array = cls('java.lang.reflect.Array')
  for (let i = 0; i < count; i++) {
    const info = list.callStatic('getCodecInfoAt', i)
    if (!info.call('isEncoder') || (hardwareOnly && !info.call('isHardwareAccelerated'))) continue
    const types = info.call('getSupportedTypes')
    for (let j = 0; j < array.callStatic('getLength', types); j++) {
      if (String(array.callStatic('get', types, j)).toLowerCase() === mime) {
        yield String(info.call('getName'))
        break
      }
    }
  }
}

export type Encoding = {
  codec: 'avc' | 'auto' | 'hevc'
  fps: number
  videoRate: number
  audioRate: number
}

export function video(owner: JavaObject, stream: boolean, path: string, mode = 0, quality = 0,
  options: Encoding = { codec: 'avc', fps: 10, videoRate: 0, audioRate: 48000 }) {
  // A failed attempt owns its own muxer and cache file. Release both before retrying.
  if (options.codec !== 'avc') {
    try { return createMovie(owner, stream, path, mode, quality, options, true) }
    catch { /* Retry AVC at the same resolution before lowering quality. */ }
  }
  try { return createMovie(owner, stream, path, mode, quality, options, false) }
  catch (error) {
    if (!options.videoRate && options.fps === 10 && options.audioRate === 48000) throw error
    return createMovie(owner, stream, path, mode, quality,
      { codec: 'avc', fps: 10, videoRate: 0, audioRate: 48000 }, false)
  }
}

function createMovie(owner: JavaObject, stream: boolean, path: string, mode: number, quality: number,
  options: Encoding, hevc: boolean) {
  const [width, height, defaultRate] = sizes[quality]
  const bitrate = options.videoRate || defaultRate
  let nextFrame = 0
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

  // Android 11's C2 AAC-LC encoder emits two priming frames at 16 kHz.
  // Keep the fix local to that encoder and don't drop speech from other codecs.
  let priming = 0
  let audioPackets = 0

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
          let time = i === 0 ? raw - firstVideo : raw
          if (i === 1 && priming) {
            const sample = audioPackets++ * 1024 - priming
            if (sample < 0 || sample >= samples) {
              if (flags & 4) return
              continue
            }
            time = Math.floor(sample * 1000000 / 16000)
          }
          const pts = Math.max(last[i] + 1, time)
          info.setField('presentationTimeUs', pts)
          mux!.call('writeSampleData', tracks[i], encoder.call('getOutputBuffer', index), info)
          last[i] = pts
          if (i === 0) written = true
        }
        if (flags & 4) return
      } finally {
        encoder.call('releaseOutputBuffer(IZ)V', index, false)
      }
    }
  }

  function queuePcm(bytes: Uint8Array, padding = false) {
    let position = samples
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
      audio.call('queueInputBuffer', id, 0, count, Math.floor((position * 1000000) / 16000), 0)
      pos += count
      position += count / 2
      if (!padding) samples = position
      drain(1)
    }
  }

  function close(save = true, recoverPrefix = false) {
    if (disposed) return false
    disposed = true
    attempt(() => scene?.close())
    if (save && encoders.length === 2) {
      attempt(() => encoders[0].call('signalEndOfInputStream'))
      attempt(() => {
        const padding = priming ? priming + ((1024 - samples % 1024) % 1024) : 0
        if (padding) queuePcm(new Uint8Array(padding * 2), true)
        for (let retry = 0; retry < 5; retry++) {
          const input = encoders[1].call('dequeueInputBuffer', 5000)
          if (input >= 0) {
            encoders[1].call('queueInputBuffer', input, 0, 0, Math.floor((samples + padding) * 1000000 / 16000), 4)
            break
          }
          drain(1)
        }
      })
      // A track with a known format holds its first packet until both tracks
      // are ready. If the second format arrives at EOS, revisit that packet.
      const videoPending = !started
      for (let i = 0; i < 2; i++) attempt(() => drain(i, true))
      if (videoPending && started && !written) attempt(() => drain(0, true))
    }
    for (const encoder of encoders) {
      attempt(() => encoder.call('stop'))
      attempt(() => encoder.call('release'))
    }
    if (surface) attempt(() => surface!.call('release'))
    try {
      const duration = Math.floor(samples * 1000000 / 16000)
      // MP4 otherwise repeats the previous packet duration, even when the
      // final video interval is shorter or AAC has padded its last packet.
      // A failed encoder may stop producing packets well before the PCM clock.
      // Let the muxer end each recovered track at its actual last sample.
      if (!recoverPrefix && started && save && written && last[1] >= 0) {
        const empty = cls('java.nio.ByteBuffer').callStatic('allocateDirect', 1)
        for (let i = 0; i < 2; i++) {
          if (duration <= last[i] || duration - last[i] > 500000) continue
          const end = new Info()
          end.setField('offset', 0)
          end.setField('size', 0)
          end.setField('flags', 4)
          end.setField('presentationTimeUs', duration)
          mux!.call('writeSampleData', tracks[i], empty, end)
        }
      }
      if (started) mux!.call('stop')
      if (!save || !picture || !written || last[1] < 0) return false
      if (!recoverPrefix && last.some((pts) => Math.abs(pts - duration) > 500000)) return false
      let marker: string | undefined
      attempt(() => {
        marker = copyMarker(path, String(file.call('getName')), Number(file.call('length')))
        if (marker) inu.fs.write(marker, new Uint8Array(0))
      })
      try {
        persist(file, path)
        return true
      } finally {
        if (marker) attempt(() => inu.fs.rm(marker!))
      }
    } finally {
      if (mux) attempt(() => mux!.call('release'))
      attempt(() => file.call('delete'))
    }
  }

  try {
    mux = new (cls('android.media.MediaMuxer'))(file.call('getAbsolutePath'), 0)
    const v = format.callStatic('createVideoFormat', hevc ? 'video/hevc' : 'video/avc', width, height)
    for (const [k, n] of [
      ['color-format', 0x7f000789],
      ['bitrate', bitrate],
      ['frame-rate', options.fps],
      ['i-frame-interval', 1],
    ])
      v.call('setInteger', k, n)
    const a = format.callStatic('createAudioFormat', 'audio/mp4a-latm', 16000, 1)
    a.call('setInteger', 'aac-profile', 2)
    a.call('setInteger', 'bitrate', options.audioRate)
    for (const f of [v, a]) {
      const mime = String(f.call('getString', 'mime'))
      let ready = false
      const tried = new Set<string>()
      for (const name of candidates(mime, f === v && hevc && options.codec === 'auto')) {
        if (tried.has(name)) continue
        let enc: JavaObject | undefined
        try {
          const next: JavaObject = name ? codec.callStatic('createByCodecName', name)
            : codec.callStatic('createEncoderByType', mime)
          enc = next
          let codecName = ''
          attempt(() => {
            codecName = String(next.call('getName'))
            tried.add(codecName)
          })
          next.call('configure(Landroid/media/MediaFormat;Landroid/view/Surface;Landroid/media/MediaCrypto;I)V',
            f, null, null, 1)
          if (f === v) surface = next.call('createInputSurface')
          next.call('start')
          if (f === a && codecName === 'c2.android.aac.encoder') {
            attempt(() => {
              if (Number(cls('android.os.Build$VERSION').getStaticField('SDK_INT')) === 30) priming = 2048
            })
          }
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
      hevc,
      fps: options.fps,
      bitrate,
      audioRate: options.audioRate,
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
        // Use the PCM clock, excluding pauses. Skip missed slots on slow devices
        // instead of submitting a burst of copies of the latest camera texture.
        const slot = Math.floor(samples * options.fps / 16000)
        if (slot >= nextFrame) {
          visible = scene!.draw(Math.round(slot * 1000 / options.fps))
          picture ||= visible
          nextFrame = slot + 1
          drain(0)
        }

        queuePcm(bytes)
      },
    }
  } catch (e) {
    close(false)
    throw e
  }
}
