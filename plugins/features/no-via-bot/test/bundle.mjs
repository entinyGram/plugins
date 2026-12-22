import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const src = readFileSync(new URL('../dist/no-via-bot.inu.js', import.meta.url), 'utf8')
let hook, unload, page, sweep, clock = 0, detached = 0
const storage = new Map()
function load(available = true) {
  runInNewContext(src, {
    Date: { now: () => clock },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    setInterval: fn => { sweep = fn; return 1 },
    clearInterval: () => { sweep = null },
    inu: {
      jvm: { cls: name => name },
      xposed: { hookAllOverloads(cell, method, callbacks) {
        assert.equal(cell, 'org.telegram.ui.Cells.ChatMessageCell')
        assert.equal(method, 'setMessageContent')
        if (!available) throw Error()
        hook = callbacks
        return () => { detached++ }
      } },
      registerSettings: p => { page = p },
      onUnload: fn => { unload = fn },
      ui: { settingsPage: p => ({ ...p, invalidate() {} }), check: x => x, separator: text => ({ text }) },
    },
  })
}
function bind(id, name, fail = false) {
  const values = { via_bot_id: id, via_bot_name: name }
  const owner = {
    getField: key => values[key],
    setField(key, v) {
      if (fail && key === 'via_bot_name') throw Error()
      values[key] = v
    },
  }
  return { args: [{ getField: () => owner }], values }
}
load()
assert.equal(page.items()[0].checked, true)
for (const [id, name] of [[0, null], [0, 'test'], [123, ''], [9007199254740993n, 'bot']]) {
  const ctx = bind(id, name)
  hook.before(ctx)
  assert.equal(ctx.values.via_bot_id, 0)
  assert.equal(ctx.values.via_bot_name, name === '' ? '' : null)
  ctx.throwable = Error()
  hook.after(ctx)
  assert.deepEqual(ctx.values, { via_bot_id: id, via_bot_name: name })
}
hook.before({ args: [null] })
const a = bind(23, 'a'), b = bind(42, 'b')
hook.before(a)
const nested = { args: a.args }
hook.before(nested)
hook.after(nested)
assert.equal(a.values.via_bot_id, 0)
hook.before(b)
hook.after(a)
assert.equal(a.values.via_bot_id, 23)
assert.equal(b.values.via_bot_id, 0)
b.values.via_bot_name = 'new'
hook.after(b)
assert.equal(b.values.via_bot_name, 'new')
const failed = bind(37, 'bot', true)
hook.before(failed)
assert.equal(failed.values.via_bot_id, 37)
hook.before(a)
clock += 3000
sweep()
assert.equal(a.values.via_bot_id, 23)
hook.before(a)
page.items()[0].onChange(false)
assert.equal(a.values.via_bot_id, 23)
assert.equal(a.values.via_bot_name, 'a')
unload()
assert.equal(detached, 1)
assert.equal(a.values.via_bot_id, 23)
assert.equal(sweep, null)
load()
assert.equal(page.items()[0].checked, false)
hook.before(a)
assert.equal(a.values.via_bot_id, 23)
unload()
load(false)
assert.match(page.items()[0].text, /unavailable/)
unload()
console.log('Bundle tests passed')
