import encoded from './dex.js'
import { address, merge, playlist, type Channel } from './library.js'

const ui = inu.ui
let channels: Channel[] = JSON.parse(localStorage.getItem('tv') || '[]')
const status = new Map<string, string>()
let loaded = false
let bridge: JavaObject | undefined
let closed = false
let checking = false
let progress = ''
let favorites = false
let filter = ''
let serial = 0

function host() {
  if (!bridge) {
    if (Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT')) < 26) throw Error()
    if (!loaded) {
      inu.jvm.loadDex(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
      loaded = true
    }
    const TV = inu.jvm.cls('eg.tv.TV')
    bridge = new TV()
  }
  return bridge
}

function save(next: Channel[]) {
  if (closed) return
  localStorage.setItem('tv', JSON.stringify(next))
  channels = next
  for (const url of status.keys()) if (!channels.some(c => c.url === url)) status.delete(url)
  page.invalidate()
}

async function request(url: string, probe: boolean) {
  const id = String(++serial)
  const tv = host()
  tv.call('request', id, url, probe)
  for (let poll = 0; !closed && poll < 180; poll++) {
    await new Promise<void>(resolve => setTimeout(resolve, 250))
    if (closed) break
    const result = tv.call('poll', id)
    if (result != null) return String(result)
  }
  throw Error()
}

function action(text: string, task: () => unknown, subtitle = '') {
  return ui.button({ text, subtitle, onClick: async () => {
    try { await task() }
    catch { if (!closed) ui.toast('Check the HTTPS source, Android version or 300-channel limit.') }
  } })
}

function add(items: Channel[]) {
  const next = merge(channels, items)
  const count = next.length - channels.length
  favorites = false
  filter = ''
  save(next)
  ui.toast('Added ' + count + ' channels')
}

// Read one source at a time so memory use does not scale with the number of files.
async function importSources(sources: Array<() => Promise<Channel[]>>, invalid = 0) {
  if (closed || progress || (!sources.length && !invalid)) return
  let added = 0
  let failed = invalid
  try {
    for (const [i, read] of sources.entries()) {
      if (closed) return
      progress = 'Importing ' + (i + 1) + '/' + sources.length
      page.invalidate()
      try {
        const items = await read()
        if (closed) return
        const next = merge(channels, items)
        const count = next.length - channels.length
        if (count) {
          save(next)
          added += count
        }
      } catch { failed++ }
    }
    if (added) {
      favorites = false
      filter = ''
    }
    ui.toast('Added ' + added + ' channels · ' + failed + (failed === 1 ? ' source skipped' : ' sources skipped'))
  } finally {
    progress = ''
    if (!closed) page.invalidate()
  }
}

async function scan() {
  if (checking) return
  checking = true
  const queue = channels.slice()
  status.clear()
  page.invalidate()
  async function worker() {
    while (!closed && queue.length) {
      const c = queue.shift()!
      const result = await request(c.url, true)
      if (!closed && channels.some(item => item.url === c.url)) {
        status.set(c.url, result)
        page.invalidate()
      }
    }
  }
  try {
    const results = await Promise.all([worker(), worker()].map(task => task.then(() => true, () => false)))
    if (results.includes(false)) throw Error()
  }
  finally { checking = false; if (!closed) page.invalidate() }
}

function play(c: Channel) {
  try {
    const activity = inu.jvm.cls('org.telegram.ui.LaunchActivity').getStaticField('instance')
    if (!activity) throw Error()
    host().call('play', activity, c.url, c.name)
  } catch { ui.toast('This build cannot open the TV player.') }
}

const page = ui.settingsPage({
  title: 'entinyGram TV',
  items: () => [
    ui.header('Your library · ' + channels.length + '/300'),
    action('Add HLS channel', async () => {
      const input = await ui.prompt({ title: 'Authorized HTTPS stream', hint: 'https://…/live.m3u8' })
      if (!input) return
      const url = address(input)
      const name = await ui.prompt({ title: 'Channel name', value: new URL(url).hostname })
      if (name?.trim()) add([{ url, name: name.trim().slice(0, 100), favorite: false }])
    }, 'Only use trusted streams. URLs are saved locally in plaintext.'),
    ...(progress ? [ui.header(progress)] : []),
    action('Import M3U files', async () => {
      if (progress) return
      const files = await ui.pickFile({ multiple: true })
      await importSources(files.map(file => async () => {
        if (file.size > 262144) throw Error()
        return playlist(await file.text())
      }))
    }, 'Select one or more UTF-8 files · absolute HTTPS links · 256 KiB each'),
    action('Import M3U URLs', async () => {
      if (progress) return
      const input = await ui.prompt({ title: 'Trusted HTTPS playlists', hint: 'Separate URLs with spaces or new lines' })
      if (!input?.trim()) return
      let invalid = 0
      const seen = new Set<string>()
      const sources: Array<() => Promise<Channel[]>> = []
      for (const raw of input.trim().split(/\s+/)) {
        let url: string
        try { url = address(raw) }
        catch { invalid++; continue }
        if (seen.has(url)) continue
        seen.add(url)
        sources.push(async () => playlist(await request(url, false), url))
      }
      await importSources(sources, invalid)
    }, 'Paste one or more links. Direct requests can bypass the Telegram proxy.'),
    action(checking ? 'Checking…' : 'Check channels', scan, 'Contacts all saved hosts. A reachable playlist does not guarantee playback.'),
    action('Remove unreachable channels', async () => {
      if (checking) return
      const failed = channels.filter(c => !c.favorite && status.get(c.url) === 'Unavailable')
      if (!failed.length) return ui.toast('No failed non-favorites')
      if (await ui.prompt({ title: 'Remove ' + failed.length + ' channels?', hint: 'Type YES' }) === 'YES' && !checking)
        save(channels.filter(c => !failed.includes(c) || status.get(c.url) !== 'Unavailable'))
    }, 'Only HTTP 404 and 410 are eligible. Favorites and temporary failures are kept.'),
    action('Search', async () => {
      const value = await ui.prompt({ title: 'Filter by name · clear to reset', value: filter })
      if (value !== null) { filter = value.trim(); page.invalidate() }
    }, filter),
    ui.check({ id: 'favorites', text: 'Favorites only', checked: favorites, onChange: v => { favorites = v; page.invalidate() } }),
    ...channels.filter(c => (!favorites || c.favorite) && c.name.toLowerCase().includes(filter.toLowerCase())).map(c => ui.button({
      text: (c.favorite ? '★ ' : '') + c.name,
      subtitle: 'Tap to play · hold for options',
      value: status.get(c.url) || '',
      onClick: () => play(c),
      onSecondaryClick: anchor => anchor.openMenu([
        { text: c.favorite ? 'Unfavorite' : 'Favorite', onClick: () => save(channels.map(x => x === c ? { ...c, favorite: !c.favorite } : x)) },
        { text: 'Remove', danger: true, onClick: () => save(channels.filter(x => x !== c)) },
      ]),
    })),
  ],
})
inu.registerSettings(page)
inu.onUnload(() => { closed = true; bridge?.call('close') })
