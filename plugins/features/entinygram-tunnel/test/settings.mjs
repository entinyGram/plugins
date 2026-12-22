import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'
const calls = [], answers = []
let settings, unload, saved, state = 'Off'
let preview
let clipboard = '', reads = 0, blocked = false, tick, reason = ''
class Manager {
  call(name, ...args) {
    if (name === 'validate') return args[0].includes('TLS_UNKNOWN') ? 'Unsupported suite' : ''
    if (name === 'choices') return 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256:TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384'
    if (name === 'testing') return state === 'Checking'
    calls.push([name,...args])
    if (name === 'enableUdp') return 'session-secret'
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
  clipboard: { write(v) { clipboard = v }, read() { reads++; return clipboard } },
  ui: { chooser: () => answers.shift(), check: b => b, button: b => b, settingsPage: p => ({...p, invalidate() {}}), prompt: options => { preview = options.value; return answers.shift() }, toast() {} },
  registerSettings: p => settings = p, onUnload: fn => unload = fn,
}
const source = readFileSync('src/index.ts','utf8').replace(/^import .*$/m, "const encoded = ''")
new Function('inu','localStorage','setInterval',stripTypeScriptTypes(source))(inu,{
  getItem() { return '{"host":"","port":443,"sni":"","profile":1,"auto":false}' }, setItem(k,v) { saved = v },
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
  assert.deepEqual(calls[0], ['start','gateway.test',443,'','','',1,0,'auto||',false])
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
  assert.deepEqual(calls[0],['start','127.0.0.1',8443,'gateway.test','alice','test-secret',2,0,'auto||',false])
  assert(!saved.includes('test-secret'))
  assert.match(settings.items()[0].text,/Checking/)
  await tap('Reconnect')
  await tap('Stop')
  assert.match(settings.items()[0].text,/Off/)
} finally { unload() }
assert.deepEqual(calls.at(-1),['close'])
console.log('Settings tests passed')

// A fresh install starts without a prompt. Stop survives reload and a
// subsequent explicit start re-enables startup. Never migrate a manual user.
const load = async stored => {
  calls.length = 0
  preview = 'no prompt'
  new Function('inu','localStorage','setInterval',stripTypeScriptTypes(source))(inu,{
    getItem() { return stored }, setItem(k,v) { saved = v },
  }, fn => { tick = fn })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(preview, 'no prompt')
}
await load(null)
assert.deepEqual(calls[0], ['start','',443,'','','',1,0,'auto||',false])
assert.equal(settings.items()[0].checked, true)
assert.equal(JSON.parse(saved).enabled, true)
await tap('Stop')
assert.equal(JSON.parse(saved).enabled, false)
unload()
await load(saved)
assert.equal(calls.length, 0)
await settings.items()[0].onChange(true)
assert.deepEqual(calls[0], ['start','',443,'','','',1,0,'auto||',false])
unload()
await load(saved)
assert.equal(calls[0][0], 'start')
await tap('Stop')
await tap('Address order')
await settings.items().find(x => x.id === 'splitHello').onChange(true)
assert.equal(JSON.parse(saved).splitHello, true)
assert.equal(JSON.parse(saved).family, 1)
await settings.items().find(x => x.id === 'auto').onChange(false)
answers.push('trusted.test', '')
await tap('Connect')
assert.deepEqual(calls.filter(x => x[0] === 'start').at(-1), ['start','trusted.test',443,'','','',1,4,'auto||tlshello:6,98,1:0:4',false])
unload()
await load('{"host":"old.test","port":443,"profile":1,"sni":""}')
assert.equal(calls.length, 0)
assert.equal(settings.items().find(x => x.id === 'auto').checked, false)
unload()
console.log('Automatic startup, stop persistence and migration passed')
await load('{"host":"private.test","port":8443,"sni":"custom.test","profile":1,"auto":true,"enabled":false,"splitHello":true}')
await tap('Advanced')
await tap('Export TLS')
assert(!clipboard.includes('private.test') && !clipboard.includes('custom.test'))
assert.deepEqual(JSON.parse(clipboard).finalMask.tcp[0].settings.lengths,['6','98','1'])
await tap('Fingerprint')
assert.equal(JSON.parse(saved).tls.fingerprint,'unsafe')
answers.push(3)
await tap('TLS presets')
assert.match(JSON.parse(saved).tls.cipherSuites,/AES_256.*AES_128/)
answers.push(4)
await tap('TLS presets')
assert.match(JSON.parse(saved).tls.cipherSuites,/AES_128.*AES_256/)
answers.push(2)
await tap('TLS version')
assert.equal(JSON.parse(saved).tls.cipherSuites,'')
assert.equal(JSON.parse(saved).tls.version,'1.3')
answers.push(2)
await tap('TLS presets')
const previous = saved
for (const value of ['bad json','{"udp":[]}','{"tcp":[]}', '{"tcp":[{"type":"fragment","settings":{"packets":"tlshello","lengths":[0]}}]}']) {
  answers.push(value)
  await tap('Custom finalMask')
  assert.equal(saved,previous)
}
answers.push('TLS_UNKNOWN')
await tap('Custom cipher')
assert.equal(saved,previous)
answers.push([0])
await tap('Device cipher')
await tap('Export TLS')
const exported = clipboard
await tap('Reset TLS')
assert.equal(JSON.parse(saved).tls.finalMask,null)
assert.equal(JSON.parse(saved).host,'private.test')
answers.push(exported)
await tap('Import TLS')
assert.deepEqual(JSON.parse(saved).tls,JSON.parse(exported))
await tap('Test profile')
assert.equal(calls.filter(c => c[0] === 'start').at(-1).at(-1),true)
assert.match(calls.filter(c => c[0] === 'start').at(-1).at(-2),/tlshello:6,98,1:0:0;1-1:114,1:1:11/)
assert.equal(JSON.parse(saved).enabled,false)
state='Test passed 1210 ms'
tick()
assert.match(settings.items()[0].text,/Test passed/)
assert.equal(settings.items()[0].checked,false)
await tap('Test profile')
await tap('Testing TLS')
assert.equal(calls.at(-1)[0],'stop')
answers.push('Profile A')
await tap('Save named')
await tap('Reset TLS')
const baseline = JSON.parse(saved).tls
answers.push(0,1)
await tap('Saved profiles')
assert.deepEqual(JSON.parse(saved).tls,baseline)
assert.equal(calls.filter(c => c[0] === 'start').at(-1).at(-1),true)
assert.match(calls.filter(c => c[0] === 'start').at(-1).at(-2), /tlshello/)
state = 'Test failed'
reason = 'TLS handshake or certificate'
tick()
assert.match(settings.items()[0].subtitle,/certificate/)
answers.push(0,0)
await tap('Saved profiles')
assert.deepEqual(JSON.parse(saved).tls,JSON.parse(exported))
answers.push(0,2)
await tap('Saved profiles')
assert.equal(JSON.parse(saved).tlsProfiles.length,0)
unload()
console.log('TLS migration, presets, validation, clipboard, one-shot checks and cancellation passed')

await load('{"auto":true,"enabled":false,"splitHello":true,"profile":1,"host":"","port":443,"sni":""}')
await tap('Advanced')
const change = (id,value) => settings.items().find(x => x.id === id).onChange(value)
await change('merge',true)
await change('noise',true)
await change('splitHello',false)
const combined = JSON.parse(saved).tls.finalMask
assert.deepEqual(combined.tcp.map(r => r.type),['merge'])
assert.equal(combined.udp[0].settings.noise.length,10)
await tap('Export TLS')
await tap('Reset TLS')
answers.push(clipboard)
await tap('Import TLS')
assert.deepEqual(JSON.parse(saved).tls.finalMask,combined)
for (const mask of [{tcp:[...combined.tcp,...combined.tcp]},
  {udp:[{type:'noise',settings:{noise:[{rand:1401}]}}]},
  {udp:[{type:'noise',settings:{noise:Array(16).fill({rand:1400})}}]}]) {
  answers.push(JSON.stringify(mask))
  await tap('Custom finalMask')
  assert.deepEqual(JSON.parse(saved).tls.finalMask,combined)
}
await settings.items()[0].onChange(true)
assert.match(calls.find(c => c[0] === 'start').at(-2),/^auto\|\|\|100:30:16384\|28:1200-1230/)
answers.push('127.0.0.1:7777',0)
await tap('Enable direct UDP')
assert.ok(!calls.some(c => c[0] === 'enableUdp'))
answers.push('127.0.0.1:7777',1,null)
await tap('Enable direct UDP')
assert.deepEqual(calls.find(c => c[0] === 'enableUdp'),['enableUdp','127.0.0.1',7777])
assert.equal(preview,'session-secret')
assert.doesNotMatch(saved + clipboard,/session-secret|7777/)
await tap('Disable direct UDP')
assert.ok(calls.some(c => c[0] === 'disableUdp'))
unload()
console.log('Merge, UDP Noise profile round trip and direct UDP consent passed')
