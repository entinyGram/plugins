import { expect, test } from 'bun:test'
import { recoverPcm, header } from '../src/audio'
import { recoverCopies, stagingName, copyMarker, resumeCopies } from '../src/recovery'

test('only complete copies are promoted, scoped to the current account', () => {
  const files = new Map<string, number>([
    [stagingName('12-100.mp4', 500), 500],
    [stagingName('12-101.mp4', 500), 400],
    ['12-101.pcm', 1000],
    ['12-102.mp4', 777],
    [stagingName('12-102.mp4', 500), 500],
    [stagingName('123-100.mp4', 500), 500],
    ['12-103.mp4.part', 123],
  ])
  const previous = globalThis.inu
  try {
    globalThis.inu = { fs: {
      stat: (p: string) => ({ size: files.get(p) }),
      exists: (p: string) => files.has(p),
      move(a: string, b: string) { files.set(b, files.get(a)!); files.delete(a) },
      rm: (p: string) => files.delete(p),
    } } as any
    for (let i = 0; i < 2; i++) recoverCopies(12, [...files.keys()])
    expect(files.get('12-100.mp4')).toBe(500)
    expect(files.has('12-101.mp4.500.part')).toBe(false)
    expect(files.get('12-101.pcm')).toBe(1000)
    expect(files.get('12-102.mp4')).toBe(777)
    expect(files.has('123-100.mp4.500.part')).toBe(true)
    expect(files.has('12-103.mp4.part')).toBe(true)
    expect(() => stagingName('12-104.mp4', 0)).toThrow()
  } finally {
    globalThis.inu = previous
  }
})

test('a torn PCM append still plays and exports without modifying the original', () => {
  const raw = new Uint8Array(323).fill(127)
  const aligned = recoverPcm(raw)
  expect(aligned.length).toBe(640)
  expect(aligned.slice(0, 322)).toEqual(raw.slice(0, 322))
  expect(aligned.slice(322).some(Boolean)).toBe(false)
  expect(raw[322]).toBe(127)
  expect(new DataView(header(aligned.length).buffer).getUint32(40, true)).toBe(640)
  expect(recoverPcm(aligned)).toBe(aligned)
  expect(() => recoverPcm(new Uint8Array(1))).toThrow()
})

test('only retry a verified cache basename for the current user and leave failed retries pending', () => {
  const marker = copyMarker('11-900.mp4', 'inu-rec-785.mp4', 25000)!
  expect(copyMarker('11-900.mp4', '../inu-rec-785.mp4', 25000)).toBeUndefined()
  const previous = globalThis.inu
  const removed: string[] = []
  const calls: unknown[] = []
  try {
    globalThis.inu = { fs: { rm: (s: string) => removed.push(s) } } as any
    const entries = [marker, '111-900.mp4.inu-rec-785.mp4.25000.ready', '11-900.mp4.bad.mp4.3.ready']
    resumeCopies(11, entries, () => false)
    expect(removed).toEqual([])
    resumeCopies(11, entries, (...args) => { calls.push(args); return true })
    expect(calls).toEqual([['11-900.mp4', 'inu-rec-785.mp4', 25000]])
    expect(removed).toEqual([marker])
  } finally {
    globalThis.inu = previous
  }
})
