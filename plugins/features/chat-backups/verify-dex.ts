import { readFileSync } from 'node:fs'

// Check DEX type IDs, not arbitrary strings such as source/debug metadata.
const dex = readFileSync(process.argv[2]!)
const u32 = (offset: number) => dex.readUInt32LE(offset)
const strings = u32(60)
const types = u32(68)
function descriptor(index: number) {
  let pos = u32(strings + 4 * u32(types + 4 * index))
  while (dex.readUInt8(pos++) & 0x80) {}
  return dex.toString('utf8', pos, dex.indexOf(0, pos))
}
for (let i = 0; i < u32(64); i++) {
  const name = descriptor(i)
  if (/^\[*Lkotlin\//.test(name)) throw new Error(`Host Kotlin dependency: ${name}`)
}
const classes = new Set<string>()
for (let i = 0; i < u32(96); i++) {
  const name = descriptor(u32(u32(100) + 32 * i))
  if (!name.startsWith('Leg/backup/')) throw new Error(`Unexpected bundled class: ${name}`)
  classes.add(name)
}
if (!classes.has('Leg/backup/BackupScreen;')) throw new Error('Missing backup screen')
