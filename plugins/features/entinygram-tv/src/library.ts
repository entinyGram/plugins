export interface Channel { name: string, url: string, favorite: boolean }

export function address(input: string, base?: string) {
  const value = input.trim()
  if (!value || value.length > 2048 || /[\s\\]/.test(value)) throw Error()
  const u = base ? new URL(value, base) : new URL(value)
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password || u.href.length > 2048) throw Error()
  u.hash = ''
  return u.href
}

export function playlist(input: string, base?: string): Channel[] {
  if (input.length > 262144) throw Error()
  const text = input.trim()
  const extended = /^#EXTM3U(?:\s|$)/i.test(text)
  if (!extended && !/^https:\/\//im.test(text)) throw Error()
  // A media/master playlist is one playable channel, not a catalog of segments.
  if (/^#EXT-X-/im.test(text)) {
    if (!base || !extended) throw Error()
    return [{ name: new URL(base).hostname, url: address(base), favorite: false }]
  }
  const channels = new Map<string, Channel>()
  let title = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (/^#EXTINF:/i.test(line)) {
      title = line.replace(/"[^"]*"/g, '').includes(',')
        ? line.replace(/^#EXTINF:(?:"[^"]*"|[^",])*,/i, '').trim().slice(0, 100) : ''
    } else if (line && !line.startsWith('#')) {
      try {
        const url = address(line, extended ? base : undefined)
        if (!channels.has(url)) channels.set(url, { name: title || new URL(url).hostname, url, favorite: false })
      } catch { /* Ignore unsupported entries without discarding valid neighbors. */ }
      title = ''
    }
  }
  if (!channels.size) throw Error()
  return [...channels.values()]
}

export function merge(old: Channel[], incoming: Channel[]) {
  const result = new Map(old.map(c => [c.url, c] as const))
  for (const c of incoming) if (!result.has(c.url)) result.set(c.url, c)
  if (result.size > 300) throw Error()
  return [...result.values()]
}
