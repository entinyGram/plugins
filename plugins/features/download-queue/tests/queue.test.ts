import { expect, test } from 'bun:test'
import { key, parseWindow, Queue, within } from '../src/queue'

function file(id: string, mediaType = 'document', ttl = 0) {
  return { id: 1, mediaType, dialogId: 123, media: { _: 'messageMediaDocument', ttl_seconds: ttl },
    document: { _: 'document', id } } as inu.Message
}

test('time syntax, local digits and half-open boundaries', () => {
  for (const bad of ['24:00-05:00', '00:00-00:00', '11:60-12:00', '1:00-9:00', 'abc'])
    expect(parseWindow(bad)).toBeNull()
  const night = parseWindow('۲۳:۰۰-۰۶:۰۰')!
  const day = parseWindow('٠٦:٠٠-٢٣:٠٠')!
  for (let i = 0; i < 1440; i++) {
    expect(within(night, i)).toBe(i >= 1380 || i < 360)
    expect(within(day, i)).toBe(i >= 360 && i < 1380)
    expect(within(parseWindow('')!, i)).toBe(true)
  }
})

test('only non-expiring documents and music with real ids', () => {
  for (const type of ['video', 'photo', 'voice', 'roundVideo', 'sticker', 'gif'])
    expect(key(file('1', type))).toBeNull()
  expect(key(file('1', 'music', 5))).toBeNull()
  expect(key(file('0'))).toBeNull()
  expect(key(file('9223372036854775807', 'music'))).toBe('9223372036854775807')
})

function fixture() {
  const starts: string[] = []
  let done: (ok: boolean) => void = () => {}
  const host = { current: () => true, minute: () => 600, wifi: () => true,
    loading: (_name: string) => false, changed: () => {} }
  const account = {
    getMessageFile: (m: inu.Message) => ({ exists: key(m) === '9', path: '/cache/' + key(m) }),
    downloadMediaToFile: (m: inu.Message) => {
      starts.push(key(m)!)
      return new Promise((resolve, reject) => {
        done = ok => ok ? resolve({ path: '' }) : reject(Error())
      })
    },
  } as unknown as inu.Account
  const queue = new Queue(account, host)
  return { queue, starts, host, finish: (ok = true) => done(ok) }
}

const wait = () => Bun.sleep(45)

test('deduplicate, skip cache and serialize across pause, clear and errors', async () => {
  const { queue, starts, finish } = fixture()
  queue.add(['9', '1', '1', '2'].map(id => file(id)))
  await wait()
  expect(starts).toEqual(['1'])
  queue.add([file('1')])
  expect(queue.pending.size).toBe(1)
  queue.paused = true
  finish()
  await wait()
  expect(starts).toEqual(['1'])
  queue.paused = false
  queue.refresh()
  await wait()
  queue.clear()
  queue.add([file('3')])
  await wait()
  expect(starts).toEqual(['1', '2'])
  finish(false)
  await wait()
  expect(starts).toEqual(['1', '2', '3'])
  expect(queue.failed).toBe(1)
  queue.dispose()
  finish()
})

test('network, time, external transfer and logout gates', async () => {
  const { queue, host, starts } = fixture()
  host.wifi = () => false
  queue.add([file('1')])
  await wait()
  expect(starts).toEqual([])
  host.wifi = () => { throw Error() }
  queue.refresh()
  await wait()
  expect(starts).toEqual([])
  queue.wifiOnly = false
  queue.hours = parseWindow('23:00-05:00')!
  queue.refresh()
  await wait()
  expect(starts).toEqual([])
  host.minute = () => 30
  host.loading = name => name === '1'
  queue.refresh()
  await wait()
  expect(queue.pending.size).toBe(1)
  host.loading = () => false
  host.current = () => false
  queue.refresh()
  await wait()
  expect(queue.pending.size).toBe(0)
  expect(starts).toEqual([])
})

test('dispose cannot restart a retired account from a late completion', async () => {
  const { queue, starts, finish } = fixture()
  queue.add([file('1'), file('2')])
  await wait()
  queue.dispose()
  finish()
  await wait()
  expect(starts).toEqual(['1'])
})
