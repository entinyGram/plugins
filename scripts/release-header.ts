export function parseHeader(source: string): Record<string, string[]> {
  const fields: Record<string, string[]> = Object.create(null)
  const lines = source.split(/\r?\n/)
  if (lines.shift()?.trim() !== '// ==InuPlugin==') throw new Error('Missing plugin header')
  for (const line of lines) {
    if (!line.trim()) continue
    if (line.trim() === '// ==/InuPlugin==') return fields
    if (!line.startsWith('//') || line.trim() === '// ==InuPlugin==') throw new Error('Invalid plugin header')
    const match = line.match(/^\/\/\s*@(\S+)\s*(.*)$/)
    if (match) (fields[match[1]] ??= []).push(match[2].trim())
  }
  throw new Error('Unclosed plugin header')
}

export function identity(source: string, file: string) {
  const header = parseHeader(source)
  for (const key of ['id', 'name', 'version']) {
    if (header[key]?.length !== 1 || !header[key][0])
      throw new Error(`${file}: expected exactly one non-empty @${key}`)
  }
  const version = header.version[0]
  if (!/^[\w.+-]+$/.test(version)) throw new Error(`${file}: invalid version ${version}`)
  return { header, id: header.id[0], name: header.name[0], version }
}

export function claim(seen: Map<string, string>, key: string, file: string) {
  const previous = seen.get(key)
  if (previous !== undefined) throw new Error(`Duplicate ${key}: ${previous} and ${file}`)
  seen.set(key, file)
}
