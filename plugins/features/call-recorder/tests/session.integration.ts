// Run separately with bun tests/session.integration.ts so module stubs cannot leak.
import assert from 'node:assert/strict'
import { mock } from 'bun:test'
let now = 1700000000000
Date.now = () => now
let tick: Function | undefined, page: any, closed = 0, pending = 0, active = true
const files = new Map<string, number>()
let quota = 1000000000, sent = 0, consent = 'positive'
let user = 123, peer = 789, deleted = 0
let duringDialog = () => {}
let rtmp = false, session = 0, activeSession = 0
const owner = {
  call(name: string) {
    if (name === 'getAccount') return 1
    if (name === 'getUser') return { getField: () => peer }
    return null
  },
  getField: (key: string) => key === 'isRtmpStream' ? rtmp : {
    getField: (k: string) => k === 'handler'
      ? { call: (_: string, fn: Function) => { fn(); return true } }
      : { call: () => session },
  },
}
mock.module('../src/capture.js', () => ({
  setupFailed:false, current: () => active ? owner : null, same: () => active,
  attach: (_: unknown, id: number) => ({
    id: activeSession = id,
    close: () => closed++, heard: () => true, active: () => active,
    read(max: number, final: boolean) {
      if (final) return new Uint8Array()
      const frames = Math.min(max, 13)
      pending += frames
      return new Uint8Array(frames * 320)
    },
  }),
}))
let failNotice = false, released = 0, choice = 3
class Playback {
  call(name: string) {
    if (name === 'release') released++
    return 0
  }
}
Object.assign(globalThis, {
  setInterval: (f: Function) => { tick = f; return 42 },
  clearInterval: (id: number) => { if (id === 42) tick = undefined },
  localStorage: { getItem: () => null },
  inu: { xposed:{hookMethod(){}},
    jvm: { cls: (name: string) => name === 'android.media.AudioTrack' ? Playback : ({ getStaticField: () => 26 }), runnable: (f: Function) => f },
    account: () => ({ userId: user, id: 1, isCurrent: () => true,
      sendMessage() { sent++; if (failNotice) throw Error() } }),
    registerSettings: (p: any) => { page = p }, onUnload() {},
    fs: {
      read: () => new Uint8Array(320), rm: () => deleted++, exists: (p: string) => files.has(p), usage: () => [...files.values()].reduce((a,b) => a+b, 0),
      quota: () => quota, write: (p: string, data: Uint8Array) => files.set(p, data.length),
      append: (p: string, data: Uint8Array) => files.set(p, files.get(p)! + data.length),
      readdir: () => [...files.keys()], stat: (p: string) => ({ size: files.get(p) }),
    },
    ui: { chooser: async () => choice, dialog: async () => { duringDialog(); return consent }, prompt: async () => '789', toast() {},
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
now += 2100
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

const entry = page.items().find((i: any) => i.text?.endsWith(' s'))
duringDialog = () => { user = 456 }
await entry.onClick()
assert.equal(deleted, 0)
user = 123
active = true
duringDialog = () => { peer = 999 }
await click('Record current')
assert.equal(sent, 3)
assert.equal(tick, undefined)
duringDialog = () => {}
now += 5000
await click('Record current')
const oldStop = page.items().find((i: any) => i.text === 'Stop and save')
peer = 789
tick!()
assert.equal(tick, undefined)
now += 5000
await click('Record current')
oldStop.onClick()
assert.ok(tick)
await click('Stop and save')
assert.equal(tick, undefined)
console.log('PASS account change during delete, private peer changes and stale controls')
rtmp = true
session = 27
now += 5000
await click('Record current')
assert.equal(activeSession, 27)
await click('Pause')
session = 53
await click('Resume')
assert.equal(activeSession, 53)
await click('Stop and save')
assert.equal(tick, undefined)
console.log('PASS resuming with new stream session')
now += 5000
await click('Record current')
await click('Pause')
const beforeResume = closed
session = 99
const resume = click('Resume')
await click('Stop and save')
await resume
assert.equal(tick, undefined)
assert.equal(closed, beforeResume)
assert.equal(activeSession, 53)
console.log('PASS stop while stream lookup is pending')
active = false
choice = 0
await entry.onClick()
const staleTick = tick!
await entry.onClick()
assert.equal(released, 1)
staleTick()
assert.equal(released, 1)
for (let i = 0; i < 51; i++) tick!()
assert.equal(tick, undefined)
assert.equal(released, 2)
console.log('PASS stalled playback cleanup and stale timer')
