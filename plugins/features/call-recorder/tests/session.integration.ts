// Run separately with bun tests/session.integration.ts so module stubs cannot leak.
import assert from 'node:assert/strict'
import { mock } from 'bun:test'
let now = 1700000000000
Date.now = () => now
let tick: Function | undefined, page: any, closed = 0, pending = 0, active = true
const files = new Map<string, number>()
let quota = 1000000000, sent = 0, consent = 'positive'
const owner = {
  call(name: string) {
    if (name === 'getAccount') return 1
    if (name === 'getUser') return { getField: () => 789 }
    return null
  },
  getField: () => false,
}
mock.module('../src/capture.js', () => ({
  current: () => active ? owner : null, same: () => active,
  attach: () => ({
    close: () => closed++, heard: () => true, active: () => active,
    read(max: number, final: boolean) {
      if (final) return new Uint8Array()
      const frames = Math.min(max, 13)
      pending += frames
      return new Uint8Array(frames * 320)
    },
  }),
}))
let failNotice = false
Object.assign(globalThis, {
  setInterval: (f: Function) => { tick = f; return 42 },
  clearInterval: (id: number) => { if (id === 42) tick = undefined },
  localStorage: { getItem: () => null },
  inu: {
    jvm: { cls: () => ({ getStaticField: () => 23 }) },
    account: () => ({ userId: 123, id: 1, isCurrent: () => true,
      sendMessage() { sent++; if (failNotice) throw Error() } }),
    registerSettings: (p: any) => { page = p }, onUnload() {},
    fs: {
      exists: (p: string) => files.has(p), usage: () => [...files.values()].reduce((a,b) => a+b, 0),
      quota: () => quota, write: (p: string, data: Uint8Array) => files.set(p, data.length),
      append: (p: string, data: Uint8Array) => files.set(p, files.get(p)! + data.length),
      readdir: () => [...files.keys()], stat: (p: string) => ({ size: files.get(p) }),
    },
    ui: { dialog: async () => consent, prompt: async () => '789', toast() {},
      button: (x: any) => x, check: (x: any) => x, separator: () => ({}),
      settingsPage: (x: any) => ({ ...x, invalidate() {} }) },
  },
})
await import('../src/index')
const click = (text: string) => page.items().find((i: any) => i.text?.startsWith(text)).onClick()
consent = 'negative'
await click('Record current')
assert.equal(tick, undefined)
consent = 'positive'
await click('Record current')
for (let i = 0; i < 5600; i++) {
  now += 130
  tick!()
}
assert.equal(pending, 72800)
assert.deepEqual([...files.values()], [9600000, 9600000, 4096000])
await click('Pause')
tick!()
assert.equal(pending, 72800)
await click('Resume')
quota = 72800 * 320 + 20000
tick!()
assert.equal(tick, undefined)
assert.equal(closed, 2)
quota = 1000000000
active = false
await click('Auto-record')
failNotice = true
active = true
tick!()
await Bun.sleep(0)
assert.equal(sent, 2)
assert.equal(tick, undefined)
active = false
await click('Auto-record')
active = true
failNotice = false
tick!()
await Bun.sleep(0)
assert.equal(sent, 3)
assert.ok(tick)
active = false
tick!()
assert.equal(tick, undefined)
console.log('PASS 728 seconds, split, pause, quota, cancellation, notice failure, one-shot arm and disconnect')
