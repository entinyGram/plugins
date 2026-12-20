import { expect, test } from 'bun:test'
import { key, parseWindow, Queue } from '../src/queue'
import { decode } from '../src/storage'

function message(id: number) {
  return { id, dialogId: -456, mediaType: 'document', text: 'private',
    media: { _: 'messageMediaDocument' }, document: { _: 'document', id: String(id) } } as inu.Message
}

function session() {
  let disk = ''
  const starts: string[] = []
  const cached = new Set<number>()
  const account = {
    userId: 123,
    getMessagesCached: (_: number, id: number) => message(id),
    getMessages: async (_: number, id: number) => message(id),
    getMessageFile: (m: inu.Message) => ({ exists: cached.has(m.id), path: '/cache/' + key(m) }),
    downloadMediaToFile: (m: inu.Message) => {
      starts.push(key(m)!)
      return new Promise(() => {})
    },
  }
  function launch() {
    const q = new Queue(account as unknown as inu.Account, {
      current: () => true, minute: () => 10, wifi: () => true, loading: () => false,
      changed() {}, save: s => { disk = JSON.stringify(s) },
    })
    const saved = decode(disk, account.userId)
    if (saved) q.restore(saved)
    return q
  }
  return { launch, starts, cached, account, read: () => disk }
}

test('restart keeps order and interrupted work, skipping completed media', async () => {
  const s = session()
  const first = s.launch()
  first.add([message(1), message(2), message(3)])
  await Bun.sleep(40)
  expect(s.starts).toEqual(['1'])
  first.dispose()
  const second = s.launch()
  await Bun.sleep(50)
  expect(s.starts).toEqual(['1', '1'])
  second.dispose()
  s.cached.add(1)
  const third = s.launch()
  await Bun.sleep(90)
  expect(s.starts).toEqual(['1', '1', '2'])
  expect([...third.pending.keys()]).toEqual(['3'])
  third.clear()
  third.dispose()
  const fourth = s.launch()
  expect(fourth.pending.size).toBe(0)
  fourth.dispose()
})

test('paused rules persist, raw content and foreign or damaged snapshots do not', () => {
  const s = session()
  const first = s.launch()
  first.paused = true
  first.hours = parseWindow('23:00-06:00')!
  first.wifiOnly = false
  first.add([message(1)])
  first.dispose()
  expect(s.read()).not.toContain('private')
  expect(decode(s.read(), 321)).toBeNull()
  expect(decode('{', 123)).toBeNull()
  expect(decode(s.read().replace('23:00', '25:00'), 123)).toBeNull()
  const next = s.launch()
  expect(next.paused).toBe(true)
  expect(next.hours.text).toBe('23:00-06:00')
  expect(next.wifiOnly).toBe(false)
  expect(next.pending.size).toBe(1)
  next.dispose()
})

test('late network lookup after clear cannot revive a file', async () => {
  const s = session()
  const first = s.launch()
  first.add([message(1)])
  first.dispose()
  s.account.getMessagesCached = () => null as any
  let resolve!: (m: inu.Message) => void
  s.account.getMessages = () => new Promise(r => { resolve = r })
  const next = s.launch()
  await Bun.sleep(30)
  next.clear()
  resolve(message(1))
  await Bun.sleep(40)
  expect(s.starts).toEqual([])
  expect(decode(s.read(), 123)?.files).toEqual([])
  next.dispose()
})

test('edited message cannot substitute a different document', async () => {
  const s = session()
  const first = s.launch()
  first.add([message(1)])
  first.dispose()
  s.account.getMessagesCached = () => ({ ...message(2), id: 1 } as inu.Message)
  const next = s.launch()
  await Bun.sleep(50)
  expect(s.starts).toEqual([])
  expect(next.failed).toBe(1)
  expect(decode(s.read(), 123)?.files).toEqual([])
  next.dispose()
})

test('clear lets a new batch start even if the old lookup never finishes', async () => {
  const s = session()
  const first = s.launch()
  first.add([message(1)])
  first.dispose()
  s.account.getMessagesCached = () => null as any
  s.account.getMessages = () => new Promise(() => {})
  const next = s.launch()
  await Bun.sleep(30)
  next.clear()
  next.add([message(2)])
  await Bun.sleep(40)
  expect(s.starts).toEqual(['2'])
  next.dispose()
})
