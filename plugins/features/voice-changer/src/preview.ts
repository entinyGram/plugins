import { DSP } from './dsp.js'
import { t } from './i18n.js'

export const little: any = inu.jvm.cls('java.nio.ByteOrder').getStaticField('LITTLE_ENDIAN')
let track: JavaObject | undefined
let generation = 0

export function stopPreview() {
  generation++
  const current = track
  track = undefined
  try { current?.call('release') } catch {}
}

// Two voiced syllables generated locally. No microphone, file or network access.
function sample() {
  const pcm = new Uint8Array(32000)
  let phase = 0
  for (let i = 0; i < 16000; i++) {
    const u = (i % 8000) / 8000
    phase += (i < 8000 ? 138 + 32 * u : 170 - 52 * u) * Math.PI / 8000
    const env = Math.max(0, Math.min(1, u * 15, (0.85 - u) * 6))
    const value = Math.round(4200 * env * (Math.sin(phase) + 0.6 * Math.sin(phase * 2)
      + 0.7 * Math.sin(phase * (i < 8000 ? 5 : 3)) + 0.35 * Math.sin(phase * 10)))
    pcm[i * 2] = value & 255
    pcm[i * 2 + 1] = (value >> 8) & 255
  }
  return pcm
}

export function preview(data: any) {
  stopPreview()
  const token = generation
  function fail(error: unknown) {
    stopPreview()
    console.warn('voice-changer preview', error)
    inu.ui.toast(t('failed'))
  }
  try {
    const bytes = sample()
    const buf = inu.jvm.cls('java.nio.ByteBuffer').callStatic('wrap', bytes)
    buf.call('order', little)
    let offset = 0
    function next() {
      if (token !== generation) return
      try {
        DSP.callStatic('render', buf, offset, offset + 640, 16000, data)
        offset += 640
        if (offset < 32000) {
          setTimeout(next, 0)
          return
        }
        // STREAM_MUSIC, mono PCM16, MODE_STATIC. Available before AudioTrack.Builder.
        track = new (inu.jvm.cls('android.media.AudioTrack'))(3, 16000, 4, 2, offset, 0)
        if (track.call('write([BII)I', buf.call('array'), 0, offset) !== offset) throw Error('short write')
        track.call('play')
        setTimeout(() => { if (token === generation) stopPreview() }, 1250)
      } catch (e) { fail(e) }
    }
    next()
  } catch (e) { fail(e) }
}
