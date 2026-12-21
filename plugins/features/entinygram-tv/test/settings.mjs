import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

let page, unload, answer, menu, stored, played, closed = false
const results = new Map()
class TV {
  call(method, ...args) {
    if (method === 'request') results.set(args[0], args[2] ? (args[1].includes('three.example') ? 'Unknown' : 'Unavailable') : '#EXTM3U\nhttps://one.example/live\nhttps://two.example/live\nhttps://three.example/live')
    if (method === 'poll') return results.get(args[0])
    if (method === 'play') played = args[1]
    if (method === 'close') closed = true
  }
}
const inu = {
  jvm: { cls: n => n === 'eg.tv.TV' ? TV : { getStaticField: () => 35 }, loadDex: bytes => assert.equal(String.fromCharCode(...bytes.slice(0,3)), 'dex') },
  registerSettings: p => { page = p }, onUnload: fn => { unload = fn },
  ui: { button: b => b, check: c => c, header: text => ({ text }), settingsPage: p => ({...p, invalidate() {}}),
    prompt: async () => answer, toast() {} },
}
runInNewContext(readFileSync('dist/entinygram-tv.inu.js','utf8'), {
  inu, atob, URL, setTimeout: fn => queueMicrotask(fn),
  localStorage: { getItem: () => stored, setItem: (_, v) => { stored = v } },
})
const row = name => page.items().find(item => item.text.includes(name))
answer = 'https://tv.example/list'
await row('Import M3U URL').onClick()
assert.equal(JSON.parse(stored).length, 3)
row('one.example').onSecondaryClick({openMenu: m => {menu = m}})
menu[0].onClick()
await row('Check channels').onClick()
answer = 'NO'
await row('Remove unreachable').onClick()
assert.equal(JSON.parse(stored).length, 3)
answer = 'YES'
await row('Remove unreachable').onClick()
assert.equal(JSON.parse(stored).length, 2)
assert(row('three.example'), 'inconclusive probes must survive cleanup')
assert(!row('two.example'))
row('one.example').onClick()
assert.equal(played, 'https://one.example/live')
unload()
assert(closed)
console.log('Mock host import, favorites, cleanup, playback dispatch and unload passed')
