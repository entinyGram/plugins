// WebRTC delivers one 10 ms block at a time. Downmix to mono 16 kHz.
export const block = 320
export const partBlocks = 30000
export function supported(api: number) {
  return Number.isInteger(api) && api >= 23
}

export function decode(bytes: Uint8Array, rate: number, channels: number) {
  const count = rate / 100
  if (
    ![8000, 16000, 32000, 44100, 48000].includes(rate) ||
    (channels !== 1 && channels !== 2) ||
    bytes.length !== count * channels * 2
  )
    throw Error('Unsupported audio format')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const out = new Int16Array(160)
  for (let i = 0; i < 160; i++) {
    const start = Math.floor((i * count) / 160)
    const end = Math.max(start + 1, Math.floor(((i + 1) * count) / 160))
    let sum = 0
    for (let j = start * channels; j < end * channels; j++) sum += view.getInt16(j * 2, true)
    out[i] = Math.round(sum / ((end - start) * channels))
  }
  return out
}

function voiceGain(frame: Int16Array | undefined, previous: number) {
  let power = 0
  if (frame) for (let i = 0; i < 160; i++) power += frame[i] * frame[i]
  const rms = Math.sqrt(power / 160)
  const target = Math.min(1 + Math.max(0, rms - 80) / 80, 3, 3800 / Math.max(1, rms))
  return previous + (Math.max(1, target) - previous) * (target < previous ? 0.32 : 0.085)
}
export function mix(
  out: DataView,
  index: number,
  remote?: Int16Array,
  mic?: Int16Array,
  levels = { remote: 1, mic: 1, boost: false },
) {
  const r = levels.remote,
    m = levels.mic
  const nextR = levels.boost ? voiceGain(remote, r) : 1
  const nextM = levels.boost ? voiceGain(mic, m) : 1
  for (let i = 0; i < 160; i++) {
    const t = (i + 1) / 160
    let value = (remote?.[i] ?? 0) * (r + (nextR - r) * t) + (mic?.[i] ?? 0) * (m + (nextM - m) * t)
    const excess = Math.abs(value) - 23500
    if (levels.boost && excess > 0) value = Math.sign(value) * (23500 + (8500 * excess) / (8500 + excess))
    out.setInt16(index * block + i * 2, Math.max(-32768, Math.min(32767, Math.round(value))), true)
  }
  levels.remote = nextR
  levels.mic = nextM
}
export async function louderWav(wav: Uint8Array) {
  const pcm = new DataView(wav.buffer, wav.byteOffset + 44, wav.length - 44)
  const frames = Math.ceil(pcm.byteLength / 640)
  const gains = new Float32Array(frames + 1)
  let gain = 1
  for (let f = 0; f < frames; f++) {
    const start = f * 640,
      end = Math.min(start + 640, pcm.byteLength)
    let peak = 0,
      power = 0
    for (let j = start; j < end; j += 2) {
      const x = pcm.getInt16(j, true)
      peak = Math.max(peak, Math.abs(x))
      power += x * x
    }
    const rms = Math.sqrt((power * 2) / (end - start))
    const target = rms < 90 ? 1 : Math.max(1, Math.min(4, 4200 / rms))
    gain += (target - gain) * (target < gain ? 0.24 : 0.11)
    gains[f] = Math.min(gain, 30000 / Math.max(1, peak))
    if ((f & 511) === 511) await new Promise<void>((resolve) => setTimeout(() => resolve(), 1))
  }
  for (let f = frames - 2; f >= 0; f--) gains[f] = Math.min(gains[f], gains[f + 1] * 1.3)
  for (let f = 1; f < frames; f++) gains[f] = Math.min(gains[f], gains[f - 1] * 1.09)
  gains[frames] = gains[frames - 1]
  for (let f = 0; f < frames; f++) {
    const start = f * 640,
      end = Math.min(start + 640, pcm.byteLength)
    const a = Math.min(gains[f], gains[Math.max(0, f - 1)])
    const b = Math.min(gains[f], gains[f + 1])
    for (let j = start; j < end; j += 2) {
      const scale = a + ((b - a) * (j - start)) / (end - start)
      pcm.setInt16(j, Math.round(pcm.getInt16(j, true) * scale), true)
    }
    if ((f & 511) === 511) await new Promise<void>((resolve) => setTimeout(() => resolve(), 1))
  }
}
export function header(size: number) {
  if (size <= 0 || size % block || size > block * 60000) throw Error('Invalid recording length')
  const data = new Uint8Array(44)
  const v = new DataView(data.buffer)
  for (const [pos, text] of [
    [0, 'RIFF'],
    [8, 'WAVEfmt '],
    [36, 'data'],
  ] as const)
    for (let i = 0; i < text.length; i++) data[pos + i] = text.charCodeAt(i)
  for (const [pos, value] of [
    [4, size + 36],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, size],
  ])
    v.setUint32(pos, value, true)
  for (const [pos, value] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    v.setUint16(pos, value, true)
  return data
}

// A process kill can interrupt append in the middle of a 10 ms block.
// Keep every whole PCM16 sample and pad only the in-memory playback/export copy.
export function recoverPcm(raw: Uint8Array) {
  if (raw.length < 2 || raw.length > block * 60000) throw Error('Invalid recording length')
  if (raw.length % block === 0) return raw
  const aligned = new Uint8Array(Math.ceil(raw.length / block) * block)
  aligned.set(raw.subarray(0, raw.length - raw.length % 2))
  return aligned
}
