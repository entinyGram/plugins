import { quick, copy } from './quick.js'
import encoded from './dex.js'
import { lines, parse } from './list.js'

interface Feed { url: string, updated: number, entries: string[] }
interface Data { manual: string[], feeds: Feed[], hours: number, pause: boolean }
let data: Data = JSON.parse(localStorage.getItem('config') || '{"manual":[],"feeds":[],"hours":0,"pause":false}')
let manager: JavaObject | undefined
let active = ''
let status = 'Off'
let message = ''
let serial = 0
let checking = false
let closed = false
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

function schedule() {
  if (!data.hours) return
  for (const f of data.feeds) {
    if (Date.now() - f.updated >= data.hours * 3600000 && Date.now() >= (retry.get(f.url) || 0))
      void refresh(f.url)
  }
}

async function check(list: string[]) {
  if (checking) return
  checking = true
  page.invalidate()
  try {
    async function run() {
      while (list.length && !closed) {
        const line = list.shift()!
        latency.set(line, await job('check', ...params(line)))
        page.invalidate()
      }
    }
    await Promise.all([run(), run()])
  } finally {
    checking = false
    if (!closed) page.invalidate()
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
  engine().call('select', ...params(line))
  active = line
  update()
  page.invalidate()
}

const shortcuts = quick({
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
    button('Automatic refresh', async () => {
      const v = await ui.prompt({ title: 'Hours (1–168), 0 disables', value: String(data.hours) })
      if (v === null) return
      if (!/^\d+$/.test(v) || +v > 168) throw Error()
      save({ ...data, hours: +v })
      schedule()
    }, 'While the plugin is running', data.hours ? data.hours + ' h' : 'Off'),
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
const clock = setInterval(schedule, 60000)
const watch = setInterval(update, 2000)
inu.onUnload(() => {
  closed = true
  clearInterval(clock)
  clearInterval(watch)
  try { shortcuts.close() } finally { manager?.call('close') }
})
schedule()
