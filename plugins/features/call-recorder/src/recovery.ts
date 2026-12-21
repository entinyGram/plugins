// Only a stopped muxer supplies an expected final length. A crash between
// the last append and rename can leave a complete, otherwise invisible clip.
export function stagingName(path: string, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw Error('Invalid MP4 length')
  return path + '.' + bytes + '.part'
}

export function recoverCopies(user: number, entries: string[]) {
  for (const name of entries) {
    const match = /^(\d+-\d+\.mp4)\.(\d+)\.part$/.exec(name)
    if (!match || !name.startsWith(user + '-')) continue
    const target = match[1]
    const expected = Number(match[2])
    if (!Number.isSafeInteger(expected) || expected < 1) continue
    try {
      const actual = Number(inu.fs.stat(name).size)
      if (actual === expected && !inu.fs.exists(target)) inu.fs.move(name, target)
      // Only reclaim incomplete staging files. PCM recovery is independent.
      else if (actual >= 0 && actual < expected) inu.fs.rm(name)
    } catch {
      // Retry next time the idle recordings list opens.
    }
  }
}

// The cache entry is an Android File.createTempFile name, never an arbitrary path.
// Write the marker only *after* MediaMuxer.stop() and track validation succeed.
export function copyMarker(path: string, basename: string, bytes: number) {
  if (!/^inu-rec--?\d+\.mp4$/.test(basename) || !/^\d+-\d+\.mp4$/.test(path)) return
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return
  return path + '.' + basename + '.' + bytes + '.ready'
}

export function resumeCopies(user: number, entries: string[], resume: (path: string, basename: string, size: number) => boolean) {
  for (const name of entries) {
    const match = /^(\d+-\d+\.mp4)\.(inu-rec--?\d+\.mp4)\.(\d+)\.ready$/.exec(name)
    if (!match || !name.startsWith(user + '-')) continue
    const [, path, basename, size] = match
    if (copyMarker(path, basename, Number(size)) !== name) continue
    try {
      if (resume(path, basename, Number(size))) inu.fs.rm(name)
    } catch {
      // Storage may still be full or the cache volume may be unavailable.
    }
  }
}
