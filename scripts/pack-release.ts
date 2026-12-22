// Builds every plugin and writes the bundles to release/ as entinyGram-<Name>-<version>.inu.js, ready to post to the plugins channel.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { claim, identity } from './release-header.ts'
import { packedName } from './pack-name.ts'

const root = join(import.meta.dir, '..')
const cli = join(root, 'sdk/cli/src/cli.ts')
const out = join(root, 'release')
const only = new Set(process.argv.slice(2))
// deprecated plugins stay in the repo but are not packed, unless named on the command line
const skipped = new Set(['sdk'])

const pending = new Set(only)
const names = new Map<string, string>()
const ids = new Map<string, string>()
const tmp = mkdtempSync(join(root, '.pack-'))
const stage = join(tmp, 'next')
const backup = join(tmp, 'previous')
try {
  mkdirSync(stage)
  for (const group of ['core', 'features']) {
    const base = join(root, 'plugins', group)
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      const dir = join(base, entry.name)
      if (!entry.isDirectory() || !existsSync(join(dir, 'inu.config.ts'))) continue
      if (only.size > 0 ? !only.has(entry.name) : skipped.has(entry.name)) continue
      pending.delete(entry.name)
      const built = Bun.spawnSync(['bun', cli, 'build'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' })
      if (built.exitCode !== 0) throw new Error(`${entry.name}: build failed\n${built.stderr.toString()}`)
      const files = readdirSync(join(dir, 'dist')).filter(name => name.endsWith('.inu.js'))
      if (!files.length) throw new Error(`${entry.name}: no bundles built`)
      for (const file of files) {
        const path = join(dir, 'dist', file)
        const { id, name, version } = identity(readFileSync(path, 'utf8'), path)
        const target = packedName(name, version)
        claim(ids, id, path)
        claim(names, target.toLowerCase(), path)
        copyFileSync(path, join(stage, target))
        console.log(`${entry.name}: ${target}`)
      }
    }
  }
  if (pending.size) throw new Error(`Unknown plugins: ${[...pending].join(', ')}`)
  if (!names.size) throw new Error('No plugins built')
  if (existsSync(out)) renameSync(out, backup)
  try {
    renameSync(stage, out)
  } catch (error) {
    if (existsSync(backup)) renameSync(backup, out)
    throw error
  }
  rmSync(backup, { recursive: true, force: true })
} finally {
  // Leave the previous release recoverable if rollback itself failed.
  if (!existsSync(backup)) rmSync(tmp, { recursive: true, force: true })
}
