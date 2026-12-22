import assert from 'node:assert/strict'
import { format, lines, parse } from '../src/list.ts'

for (const port of ['0x50', '1e3', '80.0', '80&port=81', '80&server=b'])
  assert.throws(() => parse('tg://socks?server=a&port=' + port))

const inputs = [
  'https://u:p%40ss@proxy.example:443',
  'http://[::1]:8080',
  'tg://socks?server=example.org&port=1080&user=u&pass=p',
  'https://t.me/proxy?server=example.org&port=443&secret=' + 'ab'.repeat(16),
]
for (const s of inputs) assert.deepEqual(parse(format(parse(s))), parse(s))
assert.equal(lines(inputs.concat(inputs).join('\r\n')).length, 4)
assert.deepEqual(lines(btoa(inputs.join('\n'))), lines(inputs.join('\n')))
for (const s of ['', 'file:///tmp/1', 'https://host/path', 'tg://proxy?server=a&port=443',
  'http://a:0', 'http://x\nbad', 'http://u%00:p@x', 'tg://socks?server=a&port=65536',
  Array.from({ length: 201 }, (_, i) => 'https://h' + i).join('\n')]) assert.throws(() => lines(s))
console.log('Proxy parsing, round trips, deduplication and rejection tests passed')

import { extract, share } from '../src/links.ts'
const socks = 'socks5://u:p%40ss@proxy.example:1080'
assert.equal(extract('متن (http://www.telegram.me/socks?server=proxy.example&port=1080&user=u&pass=p%40ss).'), socks)
assert.equal(extract(share(socks)), socks)
assert.equal(extract(share(format(parse(inputs[3])))), format(parse(inputs[3])))
assert.equal(extract('https://bad.example/t.me/socks?server=a&port=80'), undefined)
assert.equal(extract('https://t.me/socks?server=a&port=0'), undefined)
assert.equal(extract('tg://proxy?server=a&port=443 ' + share(socks)), socks)

import { fastest } from '../src/selection.ts'
const times = new Map([['current', 400], ['other', 330]])
assert.equal(fastest(times, 'current', 600000), 'current')
times.set('other', 320)
assert.equal(fastest(times, 'current', 599999), 'current')
assert.equal(fastest(times, 'current', 600000), 'other')
assert.equal(fastest(new Map(), 'current', 0), '')
assert.equal(fastest(new Map([['new', 0]]), 'current', 0), 'new')
assert.equal(fastest(new Map([['current', 51], ['new', 2]]), 'current', 600000), 'current')
