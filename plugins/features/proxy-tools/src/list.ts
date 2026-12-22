export interface Entry {
  type: string
  host: string
  port: number
  user: string
  pass: string
  secret: string
}

export function parse(line: string): Entry {
  if (line.length > 2048 || /[\s\\]/.test(line)) throw Error()
  const link = line.match(/^(?:tg:\/\/|https:\/\/t\.me\/)(socks|proxy)\?(.+)$/i)
  const url = new URL(link ? 'https://t.me/?' + link[2] : line)
  const q = url.searchParams
  if (link && (!/^\d+$/.test(q.get('port') ?? '')
    || ['server', 'port', 'user', 'pass', 'secret'].some(k => q.getAll(k).length > 1))) throw Error()
  const type = link ? (link[1].toLowerCase() === 'proxy' ? 'mtproto' : 'socks5') : url.protocol.slice(0, -1)
  if (!['http', 'https', 'socks5'].includes(type) && !(link && type === 'mtproto')) throw Error()
  if (!link && (url.search || (url.pathname && url.pathname !== '/'))) throw Error()
  const host = (link ? q.get('server') || '' : url.hostname).replace(/^\[|\]$/g, '').toLowerCase()
  const port = Number(link ? q.get('port') : url.port || (type === 'https' ? 443 : type === 'http' ? 80 : 1080))
  const user = link ? q.get('user') || '' : decodeURIComponent(url.username)
  const pass = link ? q.get('pass') || '' : decodeURIComponent(url.password)
  const secret = type === 'mtproto' ? q.get('secret') || '' : ''
  if (!/^[a-z0-9.:-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw Error()
  if (type === 'mtproto' && (!/^[\w+=/-]{22,1024}$/.test(secret) || user || pass)) throw Error()
  if ((!user && pass) || /[\x00-\x1f]/.test(user + pass) || (type !== 'socks5' && user.includes(':'))) throw Error()
  if ([user, pass].some(v => new TextEncoder().encode(v).length > 255)) throw Error()
  return { type, host, port, user, pass, secret }
}

export function format(p: Entry): string {
  const host = p.host.includes(':') ? '[' + p.host + ']' : p.host
  if (p.secret) return 'tg://proxy?server=' + host + '&port=' + p.port + '&secret=' + encodeURIComponent(p.secret)
  const auth = p.user ? encodeURIComponent(p.user) + ':' + encodeURIComponent(p.pass) + '@' : ''
  return p.type + '://' + auth + host + ':' + p.port
}

export function lines(input: string): string[] {
  if (input.length > 60000) throw Error()
  let text = input.trim()
  if (!text.includes('://')) text = new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), c => c.charCodeAt(0)))
  const out = new Set<string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    out.add(format(parse(line)))
    if (out.size > 200) throw Error()
  }
  if (!out.size) throw Error()
  return Array.from(out)
}
