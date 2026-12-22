import { format, parse } from './list.js'

// Only explicit Telegram proxy links are actionable in ordinary messages.
export function extract(text: string): string | undefined {
  const pattern = /(?:^|[^\w./@-])(?:tg:\/\/|https?:\/\/(?:www\.)?(?:telegram|t)\.me\/)(socks|proxy)\?([^\s<>"'\u200b]+)/gi
  let m
  while ((m = pattern.exec(text))) {
    try {
      const query = m[2].replace(/[.,،؛!?;)}\]]+$/, '').replace(/&amp;/gi, '&')
        .replace(/(^|&)(server|port|user|pass|secret)=/gi, key => key.toLowerCase())
      return format(parse('tg://' + m[1].toLowerCase() + '?' + query))
    } catch {}
  }
}

export function share(line: string, web = true) {
  const p = parse(line)
  if (p.type === 'http' || p.type === 'https') return format(p)
  const kind = p.secret ? 'proxy' : 'socks'
  let url = (web ? 'https://t.me/' : 'tg://') + kind + '?server=' + encodeURIComponent(p.host) + '&port=' + p.port
  if (p.secret) url += '&secret=' + encodeURIComponent(p.secret)
  if (p.user) url += '&user=' + encodeURIComponent(p.user)
  if (p.pass) url += '&pass=' + encodeURIComponent(p.pass)
  return url
}
