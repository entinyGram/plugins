// WebRTC delivers one 10 ms block at a time. Downmix to mono 16 kHz.
export const block = 320
export const partBlocks = 30000
export function supported(api: number) {
  return Number.isInteger(api) && api >= 23
}

export function decode(bytes: Uint8Array, rate: number, channels: number) {
  const count = rate / 100
  if (![8000, 16000, 32000, 44100, 48000].includes(rate)
    || (channels !== 1 && channels !== 2) || bytes.length !== count * channels * 2)
    throw Error('Unsupported audio format')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const out = new Int16Array(160)
  for (let i = 0; i < 160; i++) {
    const start = Math.floor(i * count / 160)
    const end = Math.max(start + 1, Math.floor((i + 1) * count / 160))
    let sum = 0
    for (let j = start * channels; j < end * channels; j++)
      sum += view.getInt16(j * 2, true)
    out[i] = Math.round(sum / ((end - start) * channels))
  }
  return out
}

export function mix(out: DataView, index: number, remote?: Int16Array, mic?: Int16Array) {
  for (let i = 0; i < 160; i++) {
    const value = (remote?.[i] ?? 0) + (mic?.[i] ?? 0)
    out.setInt16(index * block + i * 2, Math.max(-32768, Math.min(32767, value)), true)
  }
}

export function header(size: number) {
  if (size <= 0 || size % block || size > block * 60000) throw Error('Invalid recording length')
  const data = new Uint8Array(44)
  const v = new DataView(data.buffer)
  for (const [pos, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const)
    for (let i = 0; i < text.length; i++) data[pos + i] = text.charCodeAt(i)
  for (const [pos, value] of [[4, size + 36], [16, 16], [24, 16000], [28, 32000], [40, size]])
    v.setUint32(pos, value, true)
  for (const [pos, value] of [[20, 1], [22, 1], [32, 2], [34, 16]])
    v.setUint16(pos, value, true)
  return data
}
