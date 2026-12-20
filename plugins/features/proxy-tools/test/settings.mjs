import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

let page, unload, config, answer, response, tick
const calls = []
class Manager {
  call(name, ...args) {
    calls.push([name, ...args])
    if (name === 'poll') return response
    if (name === 'state') return 'Active'
  }
}
const inu = {
  onUnload: fn => { unload = fn },
  registerSettings: p => { page = p },
  ui: {
    button: x => x, check: x => x, settingsPage: p => ({ ...p, invalidate() {} }),
    prompt: async () => answer, toast: msg => { throw Error(msg) },
  },
  jvm: {
    cls: name => name === 'eg.proxy.Manager' ? Manager : { getStaticField: () => 35 },
    loadDex: bytes => assert.equal(String.fromCharCode(...bytes.slice(0, 3)), 'dex'),
  },
}
runInNewContext(readFileSync('dist/proxy-tools.inu.js', 'utf8'), {
  inu, atob, URL, TextEncoder, TextDecoder, clearInterval,
  localStorage: { getItem: () => null, setItem: (_, value) => { config = JSON.parse(value) } },
  setTimeout: fn => queueMicrotask(fn),
  setInterval: (fn, ms) => { if (ms === 60000) tick = fn },
})
const find = text => page.items().find(b => b.text.startsWith(text))
answer = 'https://example.org/private-token'
response = 'https://proxy.example:8443'
await find('Add HTTPS').onClick()
assert.equal(config.feeds[0].entries[0], response)
assert(!JSON.stringify(page.items()).includes('private-token'))
const before = config.feeds[0].updated
response = 'bad data'
find('Refresh').onClick()
await new Promise(resolve => setImmediate(resolve))
assert.equal(config.feeds[0].updated, before)
assert.equal(config.feeds[0].entries.length, 1)
answer = '1'
await find('Automatic').onClick()
tick()
assert.equal(calls.filter(([op]) => op === 'download').length, 2)
find('1. HTTPS').onClick()
assert.deepEqual(calls.find(([op]) => op === 'select').slice(1, 4), ['https', 'proxy.example', 8443])
find('Pause').onChange(true)
assert.equal(config.pause, true)
response = 'Failed'
await find('Check all').onClick()
assert.equal(find('1. HTTPS').value, 'Failed')
await find('Stop').onClick()
unload()
assert.deepEqual(calls.slice(-3).map(c => c[0]), ['stop', 'state', 'close'])
console.log('Bundle settings and mock engine lifecycle passed')
