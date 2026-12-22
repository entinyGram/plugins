import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

let page, unload, answer, menu, stored, played, closed = false
let files = [], notice
const downloads = []
const results = new Map()
class TV {
  call(method, ...args) {
    if (method === 'request') results.set(args[0], args[2] ? (args[1].includes('three.example') ? 'Unknown' : 'Unavailable') : '#EXTM3U\nhttps://one.example/live\nhttps://two.example/live\nhttps://three.example/live')
    if (method === 'request' && !args[2]) {
      downloads.push(args[1])
      if (args[1].includes('bad.example')) results.set(args[0], '')
      if (args[1].includes('extra.example')) results.set(args[0], '#EXTM3U\nstream.m3u8')
    }
    if (method === 'poll') return results.get(args[0])
    if (method === 'play') played = args[1]
    if (method === 'close') closed = true
  }
}
const inu = {
  jvm: { cls: n => n === 'eg.tv.TV' ? TV : { getStaticField: () => 35 }, loadDex: bytes => assert.equal(String.fromCharCode(...bytes.slice(0,3)), 'dex') },
  registerSettings: p => { page = p }, onUnload: fn => { unload = fn },
  ui: { button: b => b, check: c => c, header: text => ({ text }), settingsPage: p => ({...p, invalidate() {}}),
    prompt: async () => answer, toast(text) { notice = text }, pickFile: async opts => { assert.equal(opts.multiple, true); return files } },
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
const before = stored
await row('Import M3U files').onClick()
assert.equal(stored, before)
files = [
  {size: 50, text: async () => 'https://one.example/live\nhttps://four.example/live'},
  {size: 262145, text: async () => { throw Error() }},
  {size: 5, text: async () => 'error'},
  {size: 30, text: async () => 'https://five.example/live'},
]
await row('Import M3U files').onClick()
assert.equal(notice, 'Added 2 channels · 2 sources skipped')
assert.equal(JSON.parse(stored)[0].favorite, true)
assert.equal(JSON.parse(stored).length, 4)
answer = 'https://bad.example/list  bad-url\nhttps://extra.example/a/list https://EXTRA.example/a/list#duplicate https://another.example/list'
await row('Import M3U URLs').onClick()
assert.equal(notice, 'Added 2 channels · 2 sources skipped')
assert.equal(downloads.length, 4)
assert(JSON.parse(stored).some(c => c.url === 'https://extra.example/a/stream.m3u8'))
assert.equal(JSON.parse(stored).length, 6)
answer = 'http://invalid.example'
await row('Import M3U URLs').onClick()
assert.equal(notice, 'Added 0 channels · 1 source skipped')
unload()
assert(closed)
console.log('Mock host import, favorites, cleanup, playback dispatch and unload passed')
