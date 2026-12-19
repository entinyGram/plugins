const cls = inu.jvm.cls
function attempt(fn: () => void) { try { fn() } catch {} }

// Feed a separate renderer, never replace Telegram's UI or PiP sink.
function source(owner: JavaObject, stream: boolean) {
  if (stream) {
    const sinks = owner.getField('rtmpStreamVideoSinks')
    if (!sinks) throw Error('No stream picture')
    return { sinks, add: 'addSink', remove: 'removeSink' }
  }
  const reflect = cls('java.lang.reflect.Array')
  let sinks
  if (owner.call('getGroupCall')) {
    const values = owner.getField('remoteSinks').call('values').call('toArray')
    for (let i = 0; i < reflect.callStatic('getLength', values); i++) {
      const item = reflect.callStatic('get', values, i)
      if (item && !item.call('isUnused')) { sinks = item; break }
    }
  } else sinks = reflect.callStatic('get', owner.getField('remoteSink'), 0)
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
    inu.fs.move(tmp, path)
  } finally {
    input.call('close')
    if (inu.fs.exists(tmp)) inu.fs.rm(tmp)
  }
}

export function video(owner: JavaObject, stream: boolean, path: string) {
  const target = source(owner, stream)
  const codec = cls('android.media.MediaCodec')
  const format = cls('android.media.MediaFormat')
  const Info = cls('android.media.MediaCodec$BufferInfo')
  const clock = cls('android.os.SystemClock')
  const file = cls('java.io.File').callStatic('createTempFile', 'inu-rec-', '.mp4', owner.call('getCacheDir'))
  const encoders: JavaObject[] = []
  const tracks = [-1, -1]
  const last = [-1, -1]
  let surface: JavaObject | undefined
  let renderer: JavaObject | undefined
  let mux: JavaObject | undefined
  let started = false, disposed = false, written = false
  let origin = 0, samples = 0, firstVideo = -1, offset = 0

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
        if (tracks.every(t => t >= 0)) { mux!.call('start'); started = true }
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
            offset = Math.max(0, (Number(clock.callStatic('elapsedRealtime')) - origin - 100) * 1000)
          }
          const pts = Math.max(last[i] + 1, i === 0 ? raw - firstVideo + offset : raw)
          last[i] = pts
          info.setField('presentationTimeUs', pts)
          mux!.call('writeSampleData', tracks[i], encoder.call('getOutputBuffer', index), info)
          if (i === 0) written = true
        }
        if (flags & 4) return
      } finally { encoder.call('releaseOutputBuffer(IZ)V', index, false) }
    }
  }

  function close(save = true) {
    if (disposed) return false
    disposed = true
    if (renderer) {
      attempt(() => target.sinks.call(target.remove, renderer))
      attempt(() => renderer!.call('release'))
    }
    if (save && encoders.length === 2) {
      attempt(() => encoders[0].call('signalEndOfInputStream'))
      attempt(() => {
        const input = encoders[1].call('dequeueInputBuffer', 5000)
        if (input >= 0) encoders[1].call('queueInputBuffer', input, 0, 0, Math.floor(samples * 1000000 / 16000), 4)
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
      if (!save || !written || last[1] < 0) return false
      persist(file, path)
      return true
    } finally {
      if (mux) attempt(() => mux!.call('release'))
      attempt(() => file.call('delete'))
    }
  }

  try {
    mux = new (cls('android.media.MediaMuxer'))(file.call('getAbsolutePath'), 0)
    const v = format.callStatic('createVideoFormat', 'video/avc', 640, 480)
    for (const [k, n] of [['color-format', 0x7f000789], ['bitrate', 800000], ['frame-rate', 20], ['i-frame-interval', 1]])
      v.call('setInteger', k, n)
    const a = format.callStatic('createAudioFormat', 'audio/mp4a-latm', 16000, 1)
    a.call('setInteger', 'aac-profile', 2)
    a.call('setInteger', 'bitrate', 48000)
    for (const f of [v, a]) {
      const enc = codec.callStatic('createEncoderByType', f.call('getString', 'mime'))
      encoders.push(enc)
      enc.call('configure(Landroid/media/MediaFormat;Landroid/view/Surface;Landroid/media/MediaCrypto;I)V', f, null, null, 1)
      if (f === v) surface = enc.call('createInputSurface')
      enc.call('start')
    }
    const egl = cls('org.telegram.messenger.voip.VideoCapturerDevice').callStatic('getEglBase')
    renderer = new (cls('org.webrtc.EglRenderer'))('CallRecorder')
    renderer.call('init', egl.call('getEglBaseContext'), cls('org.webrtc.EglBase').getStaticField('CONFIG_RECORDABLE'), new (cls('org.webrtc.GlRectDrawer'))())
    renderer.call('setFpsReduction', 20)
    renderer.call('setLayoutAspectRatio', Math.fround(4 / 3))
    renderer.call('createEglSurface', surface)
    origin = Number(clock.callStatic('elapsedRealtime'))
    target.sinks.call(target.add, renderer)
    return {
      close,
      push(bytes: Uint8Array) {
        drain(1)
        drain(0)
        if (!written && Number(clock.callStatic('elapsedRealtime')) - origin > 5000) throw Error('No video')
        if (Number(file.call('length')) + 2000000 > inu.fs.quota() - inu.fs.usage()) throw Error('Low space')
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
          audio.call('queueInputBuffer', id, 0, count, Math.floor(samples * 1000000 / 16000), 0)
          pos += count
          samples += count / 2
          drain(1)
        }
      },
    }
  } catch (e) { close(false); throw e }
}
