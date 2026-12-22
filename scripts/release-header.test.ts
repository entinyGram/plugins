import assert from 'node:assert/strict'
import { packedName } from './pack-name.ts'
import { claim, identity } from './release-header.ts'

const header = [
  '// ==InuPlugin==',
  '// @id example',
  '// @name Example',
  '// @version 1.0.0-beta+1',
  '// @requires a',
  '// @requires b',
  '// ==/InuPlugin==',
  '// @name body',
].join('\r\n')
const parsed = identity(header, 'one')
assert.equal(parsed.name, 'Example')
assert.deepEqual(parsed.header.requires, ['a', 'b'])
assert.throws(() => identity(header.replace('// @id example', ''), 'one'), /@id/)
assert.throws(() => identity(header.replace('@id example', '@id example\n// @id other'), 'one'), /@id/)
assert.throws(() => identity(header.replace('1.0.0-beta+1', '../bad'), 'one'), /version/)
const seen = new Map<string, string>()
claim(seen, packedName('A B', '1'), 'one')
assert.throws(() => claim(seen, packedName('A-B', '1'), 'two'), /one and two/)
assert.throws(() => identity(header.slice(header.indexOf('@id') - 3), 'one'), /header/)
assert.throws(() => identity(header.split('// ==/')[0], 'one'), /header/)
assert.throws(() => identity(header.replace('// ==/', 'run()\n// ==/'), 'one'), /header/)
