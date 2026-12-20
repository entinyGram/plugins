import type { Evidence } from './evidence'
import { assess } from './evidence'

const now = () => Math.floor(Date.now() / 1000)
const records = new Map<string, Evidence>()
const key = (owner: number, id: number) => owner + ':' + id
const file = 'observations.json'
const logs: string[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let logging = localStorage.getItem('diagnostics') === 'true'
let threshold = Number(localStorage.getItem('threshold')) || 45
let active = false
let generation = 0

function log(event: string) {
  if (!logging) return
  logs.push(new Date().toISOString() + ' ' + event)
  if (logs.length > 300) logs.shift()
}

try {
  if (inu.fs.exists(file)) {
    const rows = JSON.parse(new TextDecoder().decode(inu.fs.read(file)))
    for (const [k, r] of rows.slice(-800)) {
      if (/^\d+:\d+$/.test(k) && Array.isArray(r?.history)) records.set(k, r)
    }
  }
} catch { log('Could not restore history') }

function flush() {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  try {
    if (!records.size) {
      if (inu.fs.exists(file)) inu.fs.rm(file)
    } else {
      inu.fs.write(file, new TextEncoder().encode(JSON.stringify([...records])))
    }
  } catch { log('Could not save history') }
}
inu.onUnload(flush)

// Dot rendering calls flagged() on every frame. Recompute only on change or age.
const flags = new Map<string, { minute: number, value: boolean }>()

function save() {
  flags.clear()
  if (timer === undefined) timer = setTimeout(flush, 5000)
}

export function track(enabled: boolean) {
  active = enabled
  flags.clear()
  generation++
}

function valid(owner: number, id: number) {
  return Number.isSafeInteger(owner) && owner > 0 && Number.isSafeInteger(id) && id > 0 && id !== owner
}

function touch(owner: number, id: number): Evidence | undefined {
  if (!valid(owner, id)) return
  const k = key(owner, id)
  const existing = records.get(k)
  if (existing?.excluded) return
  const r = existing ?? { name: '', history: [], pending: 0, sent: 0, read: 0, excluded: false, touched: 0 }
  records.delete(k)
  if (records.size >= 800) {
    const oldest = [...records].find(([, v]) => !v.excluded)
    if (!oldest) return
    records.delete(oldest[0])
  }
  r.touched = now()
  records.set(k, r)
  save()
  return r
}

export function flagged(owner: number, id: number) {
  if (!active || !valid(owner, id)) return false
  const k = key(owner, id)
  const r = records.get(k)
  if (!r || r.excluded) return false
  const time = now()
  const minute = Math.floor(time / 60)
  const cached = flags.get(k)
  if (cached?.minute === minute) return cached.value
  const value = assess(r, threshold, time).flagged
  flags.set(k, { minute, value })
  return value
}

function observe(fn: () => void) {
  try { fn() } catch { log('Observation skipped') }
}

inu.interceptRpc('users.getFullUser', async ({ account }, next) => {
  if (!active) return next()
  const token = generation
  const response = await next()
  const full = response?.full_user
  if (active && token === generation && full?.id) observe(() => {
    const id = Number(full.id)
    const user = response?.users?.find(u => Number(u.id) === id)
    if (!user || user._ !== 'user' || user.self || user.deleted || user.bot || user.min || user.support) return
    if (full.blocked) {
      const k = key(account.userId, id)
      if (!records.get(k)?.excluded) records.delete(k)
      save()
      return
    }
    const r = touch(account.userId, id)
    if (!r) return
    r.name = [user.first_name, user.last_name].filter(Boolean).join(' ').slice(0, 64)
    const snapshot = {
      at: now(), status: user.status?._ ?? 'userStatusEmpty',
      online: user.status?._ === 'userStatusOffline' ? Number(user.status.expires ?? 0) : 0,
      photo: user.photo && 'photo_id' in user.photo ? String(user.photo.photo_id || '') : '',
      bio: !!full.about?.trim(), common: full.common_chats_count !== 0,
    }
    const previous = r.history.at(-1)
    if (previous && snapshot.at - previous.at < 60) {
      snapshot.at = previous.at
      r.history.pop()
    }
    r.history.push(snapshot)
    if (r.history.length > 20) r.history.shift()
    log('Profile observed')
  })
  return response
})

inu.interceptRpc('messages.sendMessage', async ({ account, request }, next) => {
  const peer = request.peer
  if (!active || !peer || !('user_id' in peer) || request.schedule_date) return next()
  const token = generation
  const sent = now()
  const response = await next()
  if (response && active && token === generation) observe(() => {
    const r = touch(account.userId, Number(peer.user_id))
    if (r && r.read < sent) {
      r.pending++
      r.sent = Math.max(sent, r.sent)
      log('Outgoing message')
    }
  })
  return response
})

inu.interceptUpdate('updateReadHistoryOutbox', ({ account, update }) => {
  if (active) observe(() => {
    if (update.peer?._ !== 'peerUser') return
    const r = records.get(key(account.userId, Number(update.peer.user_id)))
    if (!r || r.excluded) return
    r.pending = 0
    r.read = now()
    save()
    log('Outbox read update')
  })
  return 'deliver'
})

let limit = 20
let badge = localStorage.getItem('badge') ?? '⚠️'
let showName = localStorage.getItem('name-badge') === 'true'
let showBio = localStorage.getItem('bio-badge') === 'true'

function title(r: Evidence, id: string) {
  return (showName && assess(r, threshold, now()).flagged ? badge + ' ' : '') + (r.name || id)
}

async function detail(k: string, refresh: () => void) {
  const r = records.get(k)
  if (!r) return
  const result = assess(r, threshold, now())
  const id = k.split(':')[1]!
  const last = r.history.at(-1)
  const answer = await inu.ui.dialog({
    title: title(r, id),
    message: [
      'ID ' + id,
      r.excluded ? 'Excluded' : 'Heuristic score: ' + result.score + '/100',
      'Privacy settings or inactivity can look identical to a block.',
      'Observations: ' + r.history.length,
      last ? 'Bio: ' + (last.bio ? 'visible' : 'empty') + (showBio && result.flagged ? ' · ' + badge + ' Possible block' : '') : '',
      'Signals: ' + (result.reasons.join(', ') || 'none'),
      ...r.history.slice(-5).reverse().map(s => new Date(s.at * 1000).toLocaleString() + ' · ' + s.status),
    ].filter(Boolean).join('\n'),
    positive: 'Reset', neutral: r.excluded ? 'Include again' : 'Exclude', negative: 'Close',
  })
  if (records.get(k) !== r || (answer !== 'positive' && answer !== 'neutral')) return
  flags.clear()
  generation++
  if (answer === 'positive' || r.excluded) records.delete(k)
  else records.set(k, { name: '', history: [], pending: 0, sent: 0, read: 0, excluded: true, touched: now() })
  flush()
  refresh()
}

// Keep labels out of Telegram's user cache, contacts and forwarded names.
inu.registerProfileAction({
  id: 'block-signals',
  visible: ctx => active && records.has(key(ctx.account.userId, ctx.dialogId)),
  text: ctx => {
    const r = records.get(key(ctx.account.userId, ctx.dialogId))
    return r && assess(r, threshold, now()).flagged ? badge + ' Possible block' : 'Block signals'
  },
  callback: ctx => { void detail(key(ctx.account.userId, ctx.dialogId), () => {}) },
})

export function controls(refresh: () => void) {
  const owner = inu.account().userId
  const rows = [...records].filter(([k]) => k.startsWith(owner + ':')).reverse()
    .map(([k, r]) => ({ k, r, ...assess(r, threshold, now()) }))
    .sort((a, b) => b.score - a.score)
  const flaggedCount = rows.filter(v => v.flagged).length
  const suspicious = rows.filter(v => !v.flagged && v.score > 0).length
  return [
    inu.ui.header('Block signals'),
    inu.ui.separator('Current account · ' + flaggedCount + ' flagged · ' + suspicious + ' possible · ' + rows.length + ' records. Scores are not probabilities.'),
    inu.ui.button({
      text: 'Threshold', value: String(threshold),
      onClick: anchor => anchor.openMenu([30, 45, 60, 75, 90].map(value => ({
        text: String(value), onClick() {
          threshold = value
          flags.clear()
          localStorage.setItem('threshold', String(value))
          refresh()
        },
      }))),
    }),
    inu.ui.button({
      text: 'Profile menu and detail marker', value: badge,
      onClick: anchor => anchor.openMenu(['⚠️', 'ⓘ', '❗', '⛔', '🚫', '🔴', '🟡', '🛇'].map(value => ({
        text: value, onClick() {
          badge = value
          localStorage.setItem('badge', value)
          refresh()
        },
      }))),
    }),
    inu.ui.check({
      text: 'Mark names in the list', checked: showName,
      onChange(value) {
        showName = value
        localStorage.setItem('name-badge', String(value))
        refresh()
      },
    }),
    inu.ui.check({
      text: 'Mark bio status in details', checked: showBio,
      onChange(value) {
        showBio = value
        localStorage.setItem('bio-badge', String(value))
      },
    }),
    ...rows.slice(0, limit).map(({ k, r, score, flagged }) => inu.ui.button({
      id: 'record-' + k, text: title(r, k.split(':')[1]!),
      subtitle: r.excluded ? 'Excluded' : (flagged ? 'Flagged' : score ? 'Possible' : 'Observed') + ' · ' + score + '/100',
      onClick: () => { void detail(k, refresh) },
    })),
    ...rows.length > limit ? [inu.ui.button({
      text: 'Show more', onClick() { limit += 20; refresh() },
    })] : [],
    inu.ui.check({
      text: 'Session diagnostics', subtitle: 'Event types and times only, across accounts', checked: logging,
      onChange(value) {
        logging = value
        localStorage.setItem('diagnostics', String(value))
        if (!value) logs.length = 0
        refresh()
      },
    }),
    ...logging ? [
      inu.ui.button({ text: 'Copy log', onClick() { inu.clipboard.write(logs.join('\n')) } }),
      inu.ui.button({ text: 'Clear log', onClick() { logs.length = 0; refresh() } }),
    ] : [],
    inu.ui.button({
      text: 'Erase observations and exclusions', danger: true,
      async onClick() {
        if (await inu.ui.dialog({ title: 'Erase history for all accounts?', positive: 'Erase', negative: 'Cancel' }) !== 'positive') return
        flags.clear()
        generation++
        records.clear()
        logs.length = 0
        limit = 20
        flush()
        refresh()
      },
    }),
  ]
}
