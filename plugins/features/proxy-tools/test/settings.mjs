import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

let blocked = false
let vpn = false
let page, unload, config, answer, response, tick
const calls = []
class Manager {
  call(name, ...args) {
    calls.push([name, ...args])
    if (name === 'beginAction') return !blocked
    if (name === 'poll') return typeof response === 'function' ? response(args[0]) : response
    if (name === 'vpnActive') return vpn
    if (name === 'state') return 'Active'
  }
}
let msg, globalAction, choice, copied, reads = 0, panelArgs, disposed = 0
const hooks = {}
const saved = []
const flags = new Map()
const dispose = () => { disposed++ }
const settings = { call: method => ({
  getAddress: 'p.test', getPort: 1080, getSecret: '', getUser: 'name', getPassword: 'a@b',
})[method] }
const classes = {
  'java.lang.Thread': { callStatic: () => ({ call: () => 1 }) },
  'android.net.Uri': { callStatic: (_, uri) => uri },
  'org.telegram.utils.proxy.ProxySettings': { callStatic: () => settings },
  'org.telegram.messenger.SharedConfig$ProxyInfo': class {
    constructor(s) { this.getField = () => s }
  },
  'org.telegram.messenger.SharedConfig': {
    callStatic(name, item) {
      if (name === 'addProxy') saved.push(item)
      if (name === 'deleteProxy') saved.splice(saved.indexOf(item), 1)
    },
    getStaticField: () => ({ call: (name, i) => name === 'size' ? saved.length : saved[i] }),
  },
  'eg.proxy.QuickPanel': {
    callStatic(name, ...args) {
      if (name === 'attach') panelArgs = args
      return { call() {} }
    },
  },
}
const link = 'https://t.me/socks?server=p.test&port=1080&user=name&pass=a%40b'
const inu = {
  xposed: { hookAllOverloads(c, name, hook) { hooks[name] = hook; return dispose } },
  icons: { common: x => x },
  clipboard: { read() { reads++; return link }, write(s) { copied = s } },
  registerMessageAction(a) { msg = a; return dispose },
  registerGlobalAction(a) { globalAction = a; return dispose },
  onUnload: fn => { unload = fn },
  registerSettings: p => { page = p },
  ui: {
    chooser: async () => choice, header: text => ({ text }), separator: text => ({ text }),
    button: x => x, check: x => x, settingsPage: p => ({ ...p, invalidate() {} }),
    prompt: async () => answer, toast: msg => { if (msg.includes("unavailable")) throw Error(msg) },
  },
  jvm: {
    runnable: fn => fn, cls: name => classes[name] || (name === 'eg.proxy.Manager' ? Manager : { getStaticField: () => 35 }),
    loadDex: bytes => assert.equal(String.fromCharCode(...bytes.slice(0, 3)), 'dex'),
  },
}
runInNewContext(readFileSync('dist/proxy-tools.inu.js', 'utf8'), {
  inu, atob, URL, TextEncoder, TextDecoder, clearInterval,
  localStorage: { getItem: key => flags.get(key), setItem: (key, value) => { if (key === 'config') config = JSON.parse(value); else flags.set(key, value) } },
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
answer = '20'
await find('Automatic').onClick()
assert.equal(config.minutes, 20)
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
assert.deepEqual(calls.slice(-2).map(c => c[0]), ['stop', 'state'])
const context = { messages: [{text: 'first'}, {text: 'See (' + link + ').'}] }
assert.equal(msg.visible(null), false)
assert.equal(msg.visible(context), true)
assert.equal(msg.visible({messages: [{text: 'https://example.org'}]}), false)
find('Proxy shortcut').onChange(false)
assert.equal(msg.visible(context), false)
find('Proxy shortcut').onChange(true)
assert.equal(reads, 0)
choice = 1
globalAction.callback()
const flush = () => new Promise(resolve => setImmediate(resolve))
await flush()
assert.equal(reads, 1)
assert.equal(copied, link)
choice = 0
msg.callback(context)
await flush()
assert.equal(saved.length, 1)
const sheet = (root = {}) => hooks.setCustomView.before({args: [root]})
sheet()
assert.equal(panelArgs, undefined)
hooks.showProxyAlert.before({args: [settings]})
const root = { children: [] }
sheet(root)
assert.equal(panelArgs, undefined)
root.children.push('TableView')
hooks.showProxyAlert.before({args: []})
sheet()
hooks.showProxyAlert.after()
assert.equal(panelArgs, undefined)
hooks.showProxyAlert.after()
assert.equal(panelArgs[0], root)
await flush()
assert.deepEqual(panelArgs.slice(1,3), [true, false])
panelArgs[5]()
await flush()
assert.equal(saved.length, 0)
blocked = true
panelArgs[4]()
await flush()
assert.equal(saved.length, 0)
assert.equal(calls.at(-1)[0], "beginAction")
blocked = false
panelArgs[4]()
await flush()
assert.equal(saved.length, 1)
assert.deepEqual(calls.slice(-3).map(c => c[0]), ['select', 'state', 'endAction'])
panelArgs[4]()
await flush()
panelArgs[7]()
await flush()
const count = calls.length
panelArgs[4]()
await flush()
assert.equal(calls.length, count)
panelArgs = undefined
sheet()
assert.equal(panelArgs, undefined)
answer = 'https://mirror.example/source'
response = 'https://PROXY.example:8443'
await find('Add HTTPS').onClick()
assert.equal(config.feeds.length, 2)
assert.equal(find('Check all').text, 'Check all (1)')
assert(config.feeds.every(f => f.updated > 0))
const timestamps = config.feeds.map(f => f.updated)
response = ''
await find('Update all').onClick()
assert.deepEqual(config.feeds.map(f => f.updated), timestamps)
answer = 'socks5://other.test:1080'
await find('Add proxy').onClick()
const selected = () => calls.filter(c => c[0] === 'select')
const byHost = (first, second) => id => {
  const request = calls.find(c => c[0] === 'check' && c[1] === id)
  return request[3] === 'proxy.example' ? first : second
}
response = byHost('105 ms', '20 ms')
await find('Connect fastest').onClick()
assert.equal(selected().at(-1)[2], 'other.test')
const selections = selected().length
response = byHost('5 ms', '250 ms')
find('Auto-select').onChange(true)
await flush()
assert.equal(selected().length, selections, 'cooldown protects a healthy route')
response = byHost('Timeout', 'Failed')
await find('Connect fastest').onClick()
assert.equal(selected().length, selections)
find('Auto-select').onChange(false)
response = byHost('70 ms', 'Failed')
find('Auto-select').onChange(true)
await flush()
assert.equal(selected().at(-1)[2], 'proxy.example', 'replace an unreachable route')
find('Auto-select').onChange(false)
await find('Stop').onClick()
find('Connect on login').onChange(true)
const beforeLogin = selected().length
hooks.onResume.after()
await Promise.resolve()
hooks.onPause.before()
await flush()
assert.equal(selected().length, beforeLogin, 'leaving login cancels stale scans')
vpn = true
hooks.onResume.after()
await flush()
assert.equal(selected().length, beforeLogin)
vpn = false
hooks.onResume.after()
await flush()
assert.equal(selected().length, beforeLogin + 1)
await find('Stop').onClick()
hooks.onResume.after()
await flush()
assert.equal(selected().length, beforeLogin + 1, 'stop suspends automation')
const scan = find('Connect fastest').onClick()
find('2. HTTPS').onClick()
await scan
assert.equal(selected().length, beforeLogin + 2, 'manual selection wins')
await find('Stop').onClick()
unload()
assert.equal(disposed, 6)
assert.deepEqual(calls.slice(-3).map(c => c[0]), ['stop', 'state', 'close'])
console.log('Bundle settings and mock engine lifecycle passed')
