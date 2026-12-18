import { expect, test } from 'bun:test'
import { block, decode, header, limit, mix, supported } from '../src/audio'

test('API floor and no invented upper bound', () => {
  for (const n of [22, NaN, 22.9]) expect(supported(n)).toBe(false)
  for (const n of [23, 24, 29, 33, 36, 37, 38]) expect(supported(n)).toBe(true)
})
test('mono and stereo blocks normalize without modifying the source', () => {
  for (const rate of [8000, 16000, 32000, 44100, 48000]) {
    for (const channels of [1, 2]) {
      const samples = new Int16Array(rate / 100 * channels)
      for (let i = 0; i < samples.length; i++) samples[i] = channels === 2 && i % 2 ? -500 : 1000
      const copy = samples.slice()
      const out = decode(new Uint8Array(samples.buffer), rate, channels)
      expect(out.length).toBe(160)
      expect(out.every(v => v === (channels === 2 ? 250 : 1000))).toBe(true)
      expect(samples).toEqual(copy)
    }
  }
  expect(() => decode(new Uint8Array(319), 16000, 1)).toThrow()
  expect(() => decode(new Uint8Array(320), 16000, 0)).toThrow()
})
test('mute, silence and clipping', () => {
  const view = new DataView(new ArrayBuffer(block * 4))
  const loud = new Int16Array(160).fill(26000)
  const low = new Int16Array(160).fill(-26000)
  mix(view, 0, loud)
  mix(view, 1, loud, loud)
  mix(view, 2, low, low)
  mix(view, 3)
  expect([0, 1, 2, 3].map(i => view.getInt16(i * block, true))).toEqual([26000, 32767, -32768, 0])
})
test('WAV metadata and storage boundaries', () => {
  const size = block * limit
  const h = new DataView(header(size).buffer)
  expect(h.getUint32(4, true)).toBe(size + 36)
  expect(h.getUint32(24, true)).toBe(16000)
  expect(h.getUint32(40, true)).toBe(size)
  for (const invalid of [-1, 0, 321, size + block]) expect(() => header(invalid)).toThrow()
})
