// Run with node --test tests/tracker.test.mjs after bundling src/tracker.ts
// as tests/tracker.cjs (esbuild --bundle --platform=node).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const rpc = {}
let update
let unload
let saved
let answer
globalThis.localStorage = { getItem: () => null, setItem() {} }
globalThis.inu = {
  fs: {
    exists: () => !!saved,
    write: (_, data) => { saved = JSON.parse(new TextDecoder().decode(data)) },
    rm: () => { saved = undefined },
  },
  account: () => ({ userId: 1 }),
  onUnload: fn => { unload = fn },
  interceptRpc: (name, fn) => { rpc[name] = fn },
  interceptUpdate: (_, fn) => { update = fn },
  registerProfileAction() {},
  ui: {
    header: String, separator: String, check: v => v, button: v => v,
    dialog: async () => answer,
  },
}
const { track, flagged, controls } = createRequire(import.meta.url)('./tracker.cjs')
const account = { userId: 1 }
const profile = rpc['users.getFullUser']
const send = rpc['messages.sendMessage']
const request = { peer: { _: 'inputPeerUser', user_id: 2 }, message: 'private' }
const result = {
  full_user: { id: 2, common_chats_count: 0 },
  users: [{ _: 'user', id: 3 }, { _: 'user', id: 2 }],
}
const open = () => profile({ account }, async () => result)
const check = () => controls(() => {})
const row = id => check().find(item => item.id === 'record-1:' + id)

test('opt-in, duplicate suppression, targeting, account isolation and block direction', async () => {
  const original = JSON.stringify(result)
  assert.equal(await open(), result)
  assert.equal(row(2), undefined)
  track(true)
  await open()
  await open()
  assert.equal(flagged(1, 2), false)
  const clock = Date.now
  Date.now = () => clock() + 120000
  try { await open() } finally { Date.now = clock }
  assert.equal(flagged(1, 2), true)
  track(false)
  assert.equal(flagged(1, 2), false)
  track(true)
  assert.equal(flagged(4, 2), false)
  assert.equal(row(3), undefined)
  assert.equal(JSON.stringify(result), original)
  await profile({ account }, () => ({ ...result, full_user: { id: 2, blocked: true } }))
  assert.equal(flagged(1, 2), false)
  unload()
})

test('failed sends are not counted, reads reset the pending window, text is never persisted', async () => {
  await assert.rejects(send({ account, request }, async () => { throw new Error('offline') }))
  assert.equal(row(2), undefined)
  const outgoing = () => send({ account, request }, () => ({}))
  await outgoing()
  await outgoing()
  unload()
  assert.equal(saved[0][1].pending, 2)
  assert.equal(JSON.stringify(saved).includes('private'), false)
  assert.equal(update({ account, update: { peer: { _: 'peerUser', user_id: 2 } } }), 'deliver')
  unload()
  assert.equal(saved[0][1].pending, 0)
})

test('exclusion forgets details and reset invalidates in-flight observations', async () => {
  await open()
  answer = 'neutral'
  row(2).onClick()
  await Promise.resolve()
  await open()
  unload()
  assert.equal(saved[0][1].history.length, 0)
  let finish
  const pending = profile({ account }, () => new Promise(resolve => { finish = resolve }))
  answer = 'positive'
  await check().find(item => item.danger).onClick()
  finish(result)
  await pending
  unload()
  assert.equal(saved, undefined)
})

test('threshold changes invalidate cached marks and a read clears delayed evidence', async () => {
  track(true)
  const realTime = Date.now
  let seconds = 0
  Date.now = () => realTime() + seconds * 1000
  try {
    await open()
    seconds += 61
    await open()
    assert.equal(flagged(1, 2), true)
    check().find(item => item.text === 'Threshold').onClick({
      openMenu: items => items.find(i => i.text === '90').onClick(),
    })
    assert.equal(flagged(1, 2), false)
    await send({ account, request }, () => ({}))
    await send({ account, request }, () => ({}))
    seconds += 86401
    assert.equal(flagged(1, 2), true)
    update({ account, update: { peer: { _: 'peerUser', user_id: 2 } } })
    assert.equal(flagged(1, 2), false)
  } finally {
    Date.now = realTime
    unload()
  }
})
