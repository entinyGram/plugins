export interface DotRule {
  seconds: number
  style: string
}

export function presenceRule(online: boolean, offline: boolean, expires: number, now: number, rules: DotRule[]) {
  if (online && expires > now) return 'online'
  if (!offline || expires <= 0 || expires > now) return null
  const elapsed = now - expires
  return rules.find(rule => elapsed <= rule.seconds) ?? 'older'
}

export function parseDuration(input: string): number | null {
  const parts = /^(\d+)\s*([mhd]?)$/i.exec(input.trim())
  if (!parts) return null
  const unit = parts[2].toLowerCase()
  const seconds = Number(parts[1]) * (unit === 'd' ? 86400 : unit === 'h' ? 3600 : 60)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null
}

export function formatDuration(seconds: number): string {
  if (seconds % 86400 === 0) return `${seconds / 86400}d`
  if (seconds % 3600 === 0) return `${seconds / 3600}h`
  return `${seconds / 60}m`
}

export function parseColor(input: string | null): number | null {
  const hex = input?.trim().replace(/^#/, '')
  return hex && /^[0-9a-f]{6}$/i.test(hex) ? (0xFF000000 | Number.parseInt(hex, 16)) : null
}
