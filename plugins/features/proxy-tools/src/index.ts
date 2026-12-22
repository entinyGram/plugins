import { quick, copy } from './quick.js'
import { fastest } from './selection.js'
import encoded from './dex.js'
import { lines, parse } from './list.js'

interface Feed { url: string, updated: number, entries: string[] }
interface Data { manual: string[], feeds: Feed[], hours: number, minutes?: number, pause: boolean, automatic?: boolean, login?: boolean }
let data: Data = JSON.parse(localStorage.getItem('config') || '{"manual":[],"feeds":[],"hours":0,"pause":false}')
let manager: JavaObject | undefined
let active = ''
let status = 'Off'
let message = ''
let serial = 0
let checking = false
let closed = false
let generation = 0
let lastSwitch = 0
let nextScan = 0
let loginVisible = false
let loginReady = false
let suspended = false
const loginHooks: Array<() => void> = []
const interval = () => data.minutes ?? data.hours * 60
const pending = new Set<string>()
const retry = new Map<string, number>()
const latency = new Map<string, string>()
const ui = inu.ui

let loaded = false
function load() {
  if (!loaded) {
    if (Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT')) < 26) throw Error()
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
    inu.jvm.loadDex(bytes)
    loaded = true
  }
}

function engine() {
  if (!manager) {
    load()
    const Manager = inu.jvm.cls('eg.proxy.Manager')
    manager = new Manager(inu.jvm.cls('org.telegram.messenger.ApplicationLoader').getStaticField('applicationContext'))
    manager.call('pause', data.pause)
  }
  return manager
}

function all(d = data) {
  return [...new Set([...d.manual, ...d.feeds.flatMap(f => f.entries)])]
}

function save(next: Data) {
  if (all(next).length > 200 || next.feeds.length > 10) throw Error()
  localStorage.setItem('config', JSON.stringify(next))
  data = next
  generation++
  for (const key of latency.keys()) if (!all().includes(key)) latency.delete(key)
  page.invalidate()
}

function update() {
  const next = manager ? String(manager.call('state')) : 'Off'
  if (next !== status) {
    status = next
    page.invalidate()
  }
}

function button(text: string, action: () => unknown, subtitle = '', value = '') {
  return ui.button({ text, subtitle, value, onClick: async () => {
    try { await action() }
    catch { ui.toast('Action failed. Check input, limits and Android compatibility.') }
  } })
}

function params(line: string) {
  const p = parse(line)
  return [p.type, p.host, p.port, p.user, p.pass, p.secret]
}

function label(line: string) {
  const p = parse(line)
  return p.type.toUpperCase() + ' · ' + p.host + ':' + p.port
}

function stop() {
  generation++
  suspended = true
  manager?.call('stop')
  active = ''
  update()
  page.invalidate()
}

async function job(method: string, ...args: unknown[]) {
  const id = String(++serial)
  const m = engine()
  m.call(method, id, ...args)
  while (!closed) {
    await new Promise<void>(resolve => setTimeout(resolve, 300))
    if (closed) break
    const result = m.call('poll', id)
    if (result != null) return String(result)
  }
  throw Error()
}

async function refresh(url: string) {
  if (pending.has(url)) return
  pending.add(url)
  page.invalidate()
  const host = new URL(url).hostname
  try {
    const entries = lines(await job('download', url))
    const feeds = data.feeds.map(f => f.url === url ? { url, entries, updated: Date.now() } : f)
    if (closed) return
    save({ ...data, feeds })
    retry.delete(url)
    message = host + ' · ' + entries.length + ' proxies'
  } catch {
    retry.set(url, Date.now() + 900000)
    message = host + ' · refresh failed, previous list kept'
  } finally {
    pending.delete(url)
    if (!closed) page.invalidate()
  }
}

async function schedule() {
  // A slow scan can outlast the refresh interval. Do not invalidate it on every tick.
  if (closed || checking || pending.size) return
  const minutes = interval()
  if (minutes) {
    const due = data.feeds.filter(f => Date.now() - f.updated >= minutes * 60000
      && Date.now() >= (retry.get(f.url) || 0))
    await Promise.all(due.map(f => refresh(f.url)))
  }
  if (closed || !data.automatic || suspended || checking || pending.size || Date.now() < nextScan) return
  if (!all().length) return
  try { await check(all(), 'auto') }
  finally { nextScan = Date.now() + (interval() || 20) * 60000 }
}

function runSchedule() {
  void schedule().catch(() => { if (!closed) ui.toast('Automatic proxy check failed') })
}

async function check(list: string[], mode: 'check' | 'best' | 'auto' | 'login' = 'check') {
  if (checking || closed) return
  if (!list.length) {
    if (mode === 'best') ui.toast('Add a proxy or source first')
    return
  }
  const background = mode === 'auto' || mode === 'login'
  if (background && (suspended || (data.pause && engine().call('vpnActive')))) return
  const epoch = generation
  const results = new Map<string, number>()
  // A selected route may have disappeared from its source since the last refresh.
  if (mode === 'auto' && active && !list.includes(active)) list.push(active)
  checking = true
  page.invalidate()
  try {
    async function run() {
      while (list.length && !closed && epoch === generation) {
        const line = list.shift()!
        const result = await job('check', ...params(line))
        if (closed || epoch !== generation) return
        latency.set(line, result)
        if (/^\d+ ms$/.test(result)) results.set(line, Number.parseInt(result, 10))
        page.invalidate()
      }
    }
    const workers = await Promise.all([run(), run()].map(task => task.then(() => true, () => false)))
    if (workers.includes(false)) throw Error('Proxy check failed')
    if (closed || mode === 'check' || epoch !== generation) return
    if (mode === 'login' && (!loginVisible || !data.login || active)) return
    if (background && (suspended || (data.pause && engine().call('vpnActive')))) return
    const best = fastest(results, mode === 'auto' ? active : '', Date.now() - lastSwitch)
    if (!best) message = 'No reachable proxy. Current settings kept.'
    else if (best !== active && all().includes(best)) {
      connect(best)
      message = 'Selected ' + label(best) + ' · ' + results.get(best) + ' ms'
    } else message = 'Kept current proxy'
  } finally {
    checking = false
    if (!closed) page.invalidate()
  }
}

function installLoginHooks() {
  if (loginReady) return
  try {
    const login = inu.jvm.cls('org.telegram.ui.LoginActivity')
    loginHooks.push(inu.xposed.hookAllOverloads(login, 'onResume', {
      after() {
        loginVisible = true
        if (!closed && data.login && !active && !suspended)
          setTimeout(() => {
            if (loginVisible && data.login && !active && !closed)
              void check(all(), 'login').catch(() => {})
          }, 0)
      },
    }))
    loginHooks.push(inu.xposed.hookAllOverloads(login, 'onPause', {
      before() {
        loginVisible = false
        if (data.login && !active) generation++
      },
    }))
    loginReady = true
  } catch {
    for (const dispose of loginHooks.splice(0)) { try { dispose() } catch {} }
  }
}

function add(input: string) {
  const manual = [...new Set([...data.manual, ...lines(input)])]
  save({ ...data, manual })
  ui.toast('Saved to manual list')
}

async function confirmAction(title: string) {
  return await ui.prompt({ title, hint: 'Type YES to continue' }) === 'YES'
}

function connect(line: string) {
  if (engine().call('select', ...params(line)) === false) {
    ui.toast('Another plugin controls the proxy. Stop it first.')
    throw Error('Route in use')
  }
  generation++
  suspended = false
  lastSwitch = Date.now()
  active = line
  update()
  page.invalidate()
}

const shortcuts = quick({
  beginAction: () => engine().call('beginAction') !== false,
  endAction: () => { manager?.call('endAction') },
  load, selected: () => active, connect, stop, refresh: () => page.invalidate(),
  check: line => job('check', ...params(line)),
})

const page = ui.settingsPage({
  title: 'Proxy Tools',
  items: () => [
    button('Stop and restore app settings', stop, active ? label(active) : 'Tap a proxy to use it for all accounts', status),
    ui.check({
      text: 'Pause while VPN is active',
      subtitle: 'Use the default network during VPN. Detection may lag or miss split tunnels.',
      checked: data.pause,
      onChange: enabled => {
        save({ ...data, pause: enabled })
        manager?.call('pause', enabled)
        update()
      },
    }),
    ...shortcuts.items(),
    button('Add proxy', async () => {
      const line = await ui.prompt({ title: 'Proxy URL', hint: 'https://host:port or tg://proxy?…' })
      if (line) add(line)
    }, 'HTTP sends Basic credentials without encryption. Prefer HTTPS.'),
    button('Import clipboard', () => add(inu.clipboard.read())),
    button('Import TXT', async () => {
      const file = await ui.pickFile({ accept: ['text/plain'] })
      if (!file) return
      if (file.size > 60000) throw Error()
      add(await file.text())
    }),
    button('Export TXT', async () => {
      if (!all().length || !await confirmAction('Export plaintext credentials?')) return
      await ui.saveFile(new TextEncoder().encode(all().join('\n')), { fileName: 'proxies.txt', type: 'text/plain' })
    }),
    button('Add HTTPS subscription', async () => {
      const value = await ui.prompt({ title: 'Trusted subscription URL', hint: 'https://…' })
      if (!value) return
      const u = new URL(value.trim())
      if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.href.length > 2048) throw Error()
      if (!data.feeds.some(f => f.url === u.href))
        save({ ...data, feeds: [...data.feeds, { url: u.href, entries: [], updated: 0 }] })
      await refresh(u.href)
    }, 'Fetched directly outside Telegram proxy settings. URLs and credentials are stored locally in plaintext.'),
    button('Update all sources', async () => {
      await Promise.all(data.feeds.map(feed => refresh(feed.url)))
      if (!closed && data.automatic && !suspended) await check(all(), 'auto')
    }, 'Failed updates keep the previous list. Hold a source below to remove it.', String(data.feeds.length)),
    button('Automatic refresh', async () => {
      const v = await ui.prompt({ title: 'Minutes (5–10080), 0 disables feed refresh', value: String(interval()) })
      if (v === null) return
      if (!/^\d+$/.test(v) || +v > 10080 || (+v > 0 && +v < 5)) throw Error()
      save({ ...data, hours: 0, minutes: +v })
      nextScan = 0
      runSchedule()
    }, 'While the plugin runs · 20 minutes recommended', interval() ? interval() + ' min' : 'Off'),
    button('Connect fastest', () => check(all(), 'best'), 'Test the saved list and connect all accounts to the fastest reachable proxy'),
    ui.check({
      id: 'automatic-proxy',
      text: 'Auto-select fastest proxy',
      subtitle: 'Checks all saved entries at the refresh interval (20 min if off). Stop suspends automation for this session.',
      checked: !!data.automatic,
      onChange: enabled => {
        save({ ...data, automatic: enabled })
        if (enabled) {
          suspended = false
          nextScan = 0
          runSchedule()
        }
      },
    }),
    ui.check({
      id: 'login-proxy',
      text: 'Connect on login screen',
      subtitle: 'Use saved entries when LoginActivity resumes. Requires the plugin to be running. Affects all accounts.',
      checked: !!data.login && loginReady,
      onChange: enabled => {
        if (enabled) installLoginHooks()
        if (enabled && !loginReady) { ui.toast('Login hooks unavailable'); return }
        save({ ...data, login: enabled })
        if (enabled) suspended = false
      },
    }),
    ...data.feeds.map((f, i) => ui.button({
      text: 'Refresh ' + (i + 1) + ' · ' + new URL(f.url).hostname,
      subtitle: 'Hold to remove · ' + (f.updated ? new Date(f.updated).toLocaleString() : 'Never updated'),
      value: pending.has(f.url) ? 'Updating…' : String(f.entries.length),
      onClick: () => { void refresh(f.url) },
      onSecondaryClick: async () => {
        if (pending.has(f.url) || !await confirmAction('Remove subscription and its entries?')) return
        const next = { ...data, feeds: data.feeds.filter(x => x.url !== f.url) }
        if (f.entries.includes(active) && !all(next).includes(active)) stop()
        retry.delete(f.url)
        save(next)
      },
    })),
    button(checking ? 'Checking…' : 'Check all (' + all().length + ')', () => check(all()), message || 'Checks contact each proxy, even when paused.'),
    ...all().map((line, i) => ui.button({
      text: (i + 1) + '. ' + label(line),
      value: latency.get(line) || '',
      subtitle: (line === active ? 'Selected · ' : '') + 'Tap to use · hold for options',
      onClick: () => {
        try {
          connect(line)
        } catch { ui.toast('Cannot apply proxy on this Android build') }
      },
      onSecondaryClick: anchor => anchor.openMenu([
        { text: 'Copy link', onClick: () => copy(line) },
        { text: 'Check', onClick: () => { void check([line]).catch(() => ui.toast('Check failed')) } },
        ...(data.manual.includes(line) ? [{ text: 'Remove manual entry', onClick: () => {
          if (active === line) stop()
          save({ ...data, manual: data.manual.filter(x => x !== line) })
        } }] : []),
      ]),
    })),
  ],
})

inu.registerSettings(page)
const clock = setInterval(runSchedule, 60000)
const watch = setInterval(update, 2000)
inu.onUnload(() => {
  closed = true
  for (const dispose of loginHooks.splice(0)) { try { dispose() } catch {} }
  clearInterval(clock)
  clearInterval(watch)
  try { shortcuts.close() } finally { manager?.call('close') }
})
if (data.login) installLoginHooks()
runSchedule()
