import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'
const calls = [], answers = []
let settings, unload, saved, state = 'Off'
let preview
let clipboard = '', reads = 0, blocked = false, tick, reason = ''
class Manager {
  call(name, ...args) {
    calls.push([name,...args])
    if (name === 'state') return state
    if (name === 'error') return reason
    if (name === 'start' && blocked) return false
    if (name === 'start') state = 'Checking'
    if (name === 'stop') state = 'Off'
    return ''
  }
}
const inu = {
  jvm: { cls: n => n.endsWith('.Manager') ? Manager : { getStaticField: () => 33 }, loadDex() {} },
  clipboard: { read() { reads++; return clipboard } },
  ui: { check: b => b, button: b => b, settingsPage: p => ({...p, invalidate() {}}), prompt: options => { preview = options.value; return answers.shift() }, toast() {} },
  registerSettings: p => settings = p, onUnload: fn => unload = fn,
}
const source = readFileSync('src/index.ts','utf8').replace(/^import .*$/m, "const encoded = ''")
new Function('inu','localStorage','setInterval',stripTypeScriptTypes(source))(inu,{
  getItem() {}, setItem(k,v) { saved = v },
}, fn => { tick = fn })
const tap = text => settings.items().find(item => item.text.startsWith(text)).onClick()
try {
  answers.push('bad:65536')
  await tap('HTTPS')
  assert.equal(JSON.parse(saved || '{}').host, '')
  const toggle = enabled => settings.items()[0].onChange(enabled)
  answers.push(null)
  await toggle(true)
  assert.equal(settings.items()[0].checked, false)
  assert.equal(calls.length, 0)
  assert.equal(reads, 0)
  clipboard = 'https://user:password@example.org'
  await tap('Import')
  assert.equal(JSON.parse(saved).host, '')
  answers.push('gateway.test:443', '')
  await toggle(true)
  assert.equal(settings.items()[0].checked, true)
  assert.deepEqual(calls[0], ['start','gateway.test',443,'','','',1])
  state = 'Retry in 5s'
  reason = 'Gateway refused CONNECT'
  tick()
  assert.match(settings.items()[0].subtitle, /refused/)
  state = 'Verified 1200 ms'
  reason = ''
  tick()
  assert.match(settings.items()[0].text, /Verified 1200/)
  assert.doesNotMatch(settings.items()[0].subtitle, /refused/)
  await toggle(false)
  assert.equal(settings.items()[0].checked, false)
  assert.deepEqual(calls.at(-1), ['stop'])
  clipboard = 'https://proxy.test:444/'
  answers.push(null)
  await tap('Import')
  assert.equal(JSON.parse(saved).host, 'gateway.test')
  answers.push('proxy.test:444')
  await tap('Import')
  assert.equal(JSON.parse(saved).host, 'proxy.test')
  assert.equal(reads, 3)
  assert.equal(preview, 'proxy.test:444')
  blocked = true
  answers.push('')
  await toggle(true)
  assert.match(settings.items()[0].subtitle, /Another plugin/)
  assert.equal(settings.items()[0].checked, false)
  blocked = false
  calls.length = 0
  answers.push('127.0.0.1:8443','gateway.test','alice','test-secret')
  for (const key of ['HTTPS','Custom','Performance','Connect']) await tap(key)
  assert.deepEqual(calls[0],['start','127.0.0.1',8443,'gateway.test','alice','test-secret',2])
  assert(!saved.includes('test-secret'))
  assert.match(settings.items()[0].text,/Checking/)
  await tap('Reconnect')
  await tap('Stop')
  assert.match(settings.items()[0].text,/Off/)
} finally { unload() }
assert.deepEqual(calls.at(-1),['close'])
console.log('Settings tests passed')
