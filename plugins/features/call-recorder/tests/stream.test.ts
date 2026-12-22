import { expect, test } from 'bun:test'
import { Packetizer, streamSession } from '../src/stream'
import { match } from '../src/arm'
test('RTMP reassembles odd splits without retaining the input', () => {
  const p = new Packetizer()
  const b = Buffer.alloc(1764)
  for (let i = 0; i < b.length; i += 2) b.writeInt16LE(-234, i)
  expect(p.push(b.subarray(0, 489), 44100, 2)).toHaveLength(0)
  b.fill(0, 0, 489)
  const frames = p.push(b.subarray(489), 44100, 2)
  expect(frames).toHaveLength(1)
  expect(frames[0].every(n => n === -234)).toBe(true)
})
test('rate switches discard incomplete old frames and reject unsupported layouts', () => {
  const p = new Packetizer()
  p.push(new Uint8Array(100).fill(7), 48000, 1)
  expect(p.push(new Uint8Array(320), 16000, 1)[0].every(n => !n)).toBe(true)
  expect(() => p.push(new Uint8Array(320), 16000, 6)).toThrow()
  expect(() => streamSession({ getField: () => null } as any)).toThrow()
})
test('armed private session cannot follow another account or caller or start after expiry', () => {
  const a = { user: 12, peer: 123, expires: 5000 }
  for (const peer of [12, 123.5, Number.MAX_SAFE_INTEGER + 1])
    expect(match({ ...a, peer }, 12, peer, 4999)).toBe(false)
  expect(match(a, 12, 123, 4999)).toBe(true)
  expect(match(a, 12, 123, 5000)).toBe(false)
  expect(match(a, 12, 456, 4000)).toBe(false)
  expect(match(a, 13, 123, 4000)).toBe(false)
})
test('final short RTMP write is padded once, ignoring incomplete samples', () => {
  const p = new Packetizer()
  p.push(Uint8Array.of(42, 0, 77), 16000, 1)
  const frame = p.flush()!
  expect(frame[0]).toBe(42)
  expect(frame[1]).toBe(0)
  expect(p.flush()).toBeUndefined()
})
