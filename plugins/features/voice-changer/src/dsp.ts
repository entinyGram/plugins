import type { StringKey } from './i18n.js'

// Delay slope in 1/256 samples, target vowel resonance (Hz), echo %, modulation.
type Profile = [StringKey, number, number, number, number]
export const profiles: Profile[] = [
  ['off', 0, 0, 0, 0],
  ['deep', 51, 0, 0, 0],
  ['high', -102, 0, 0, 0],
  ['girl', -62, 1850, 0, 0],
  ['robot', 0, 0, 0, 1],
  ['child', -116, 2350, 0, 0],
  ['woman', -25, 1550, 0, 2],
  ['man', 37, 720, 0, 3],
  ['male', 47, 580, 0, 0],
  ['ghost', -43, 0, 38, 0],
  ['chipmunk', -222, 0, 0, 0],
  ['alien', -14, 0, 0, 4],
  ['monster', 99, 0, 27, 5],
  ['custom', 0, 0, 0, 0],
]

const IntBuffer: any = inu.jvm.cls('java.nio.IntBuffer')
const ArrayClass = inu.jvm.cls('java.lang.reflect.Array')
export function state(index: number, mix: number, pitch: number, resonance: number, echo: number) {
  let [id, slope, frequency, delayMix, mode] = profiles[index]
  if (id === 'custom') {
    slope = Math.round(-pitch * 2.56)
    frequency = resonance
    delayMix = echo
  }
  const data = IntBuffer.callStatic('allocate', 8208).call('array')
  ;[slope, frequency, delayMix, mode, index ? mix : 0].forEach((value, i) =>
    ArrayClass.callStatic('setInt', data, i, value))
  return data
}

const MathClass: any = inu.jvm.cls('java.lang.Math')
// Shared by AudioRecord and the local sample. Slots 5..12 persist across chunks,
// 16..8207 hold PCM. A bounded fill count prevents reads from a previous session.
export const DSP: any = inu.jvm.defineClass({ staticMethods: {
  render: {
    params: ['java.nio.ByteBuffer', 'int', 'int', 'int', 'int[]'],
    returns: 'void',
    body: inu.jvm.routine(function (buf: any, start: any, end: any, rate: any, s: any) {
      const mix = s[4]
      if (mix === 0) return
      const step = s[0]
      const hz = s[1]
      const echo = s[2]
      const mode = s[3]
      let w = s[5]
      let delay = s[6]
      let phase = s[7]
      let filled = s[8]
      let y1 = s[9]
      let y2 = s[10]
      let noise = s[11]
      let speed = 5
      if (mode === 1) speed = 50
      if (mode === 4) speed = 31
      const inc = (speed * 65536 / rate) | 0
      const lag = (rate * 73 / 1000) | 0
      // Damped two-pole resonator. Q12 coefficients keep products in range.
      let coefficient = 0
      if (hz > 0) coefficient = MathClass.round(7619 * MathClass.cos(6.283185307 * hz / rate))
      for (let at = start; at < end; at += 2) {
        const x = buf.getShort(at)
        let out = x
        let wave = phase - 32768
        if (wave < 0) wave = -wave
        wave -= 16384
        if (mode === 1) {
          out = x * wave / 16384
        } else {
          s[16 + w] = x
          if (step !== 0 || mode === 4) {
            // Two triangular crossfades, 512 samples apart. Q14 weights.
            let other = delay + 131072
            if (other >= 262144) other -= 262144
            const a = delay >> 8
            const b = other >> 8
            let first = 0
            let second = 0
            if (a <= filled) first = s[16 + ((w - a) & 8191)]
            if (b <= filled) second = s[16 + ((w - b) & 8191)]
            let weight = delay >> 3
            if (weight > 16384) weight = 32768 - weight
            out = (first * weight + second * (16384 - weight)) >> 14
            delay += step
            if (mode === 4) delay += wave >> 7
            if (mode === 2 || mode === 3) delay += wave >> 11
            delay = delay & 262143
          }
          if (hz > 0) {
            let y = (out * 280 + coefficient * y1 - 3543 * y2) >> 12
            if (y > 65535) y = 65535
            if (y < -65535) y = -65535
            y2 = y1
            y1 = y
            out = (out * 3 + y) >> 2
          }
          if (echo > 0 && filled >= lag) {
            out = (out * (100 - echo) + s[16 + ((w - lag) & 8191)] * echo) / 100
          }
          if (mode === 2 || mode === 3) {
            out = out * (28672 + (wave >> 2)) >> 15
            noise = (noise * 25173 + 13849) & 65535
            if (mode === 2) out += (out * ((noise >> 8) - 128)) >> 11
            else out = (out * 5 >> 2) - (out % 128)
          }
          if (mode === 5) {
            out = (out * 3 + x) >> 1
            if (out > 14500) out = 14500
            if (out < -14500) out = -14500
          }
          w = (w + 1) & 8191
          if (filled < 8191) filled++
        }
        phase = (phase + inc) & 65535
        out = (out * mix + x * (100 - mix)) / 100
        if (out > 32767) out = 32767
        if (out < -32768) out = -32768
        buf.putShort(at, out)
      }
      s[5] = w
      s[6] = delay
      s[7] = phase
      s[8] = filled
      s[9] = y1
      s[10] = y2
      s[11] = noise
    }),
  },
} })
