import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'
const calls = [], answers = []
let settings, unload, saved, state = 'Off'
class Manager {
  call(name, ...args) {
    calls.push([name,...args])
    if (name === 'state') return state
    if (name === 'start') state = 'Checking'
    if (name === 'stop') state = 'Off'
    return ''
  }
}
const inu = {
  jvm: { cls: n => n.endsWith('.Manager') ? Manager : { getStaticField: () => 33 }, loadDex() {} },
  ui: { button: b => b, settingsPage: p => ({...p, invalidate() {}}), prompt: () => answers.shift(), toast() {} },
  registerSettings: p => settings = p, onUnload: fn => unload = fn,
}
const source = readFileSync('src/index.ts','utf8').replace(/^import .*$/m, "const encoded = ''")
new Function('inu','localStorage',stripTypeScriptTypes(source))(inu,{
  getItem() {}, setItem(k,v) { saved = v },
})
const tap = text => settings.items().find(item => item.text.startsWith(text)).onClick()
try {
  answers.push('bad:65536')
  await tap('HTTPS')
  assert.equal(JSON.parse(saved || '{}').host, undefined)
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
