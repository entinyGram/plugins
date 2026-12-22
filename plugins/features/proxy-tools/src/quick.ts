import { extract, share } from './links.js'
import { format, parse } from './list.js'

interface Host {
  beginAction: () => boolean
  endAction: () => void
  load: () => void
  selected: () => string
  connect: (line: string) => void
  stop: () => void
  check: (line: string) => Promise<string>
  refresh: () => void
}

const cls = inu.jvm.cls
const ui = inu.ui
const config = () => cls('org.telegram.messenger.SharedConfig')
const prefs = () => cls('org.telegram.messenger.MessagesController').callStatic('getGlobalMainSettings')
const flag = (name: string, fallback = true) => (localStorage.getItem('quick.' + name) ?? (fallback ? '1' : '0')) === '1'

function read(item: JavaObject): string {
  let s = item
  try { s = item.getField('settings') || item } catch {}
  const secret = String(s.call('getSecret') || '')
  const host = String(s.call('getAddress') || '').toLowerCase().replace(/^\[|\]$/g, '')
  const line = format({
    type: secret ? 'mtproto' : 'socks5', host, port: Number(s.call('getPort')),
    user: String(s.call('getUser') || ''), pass: String(s.call('getPassword') || ''), secret,
  })
  return format(parse(line))
}

function list(): JavaObject {
  const c = config()
  try { c.callStatic('loadProxyList') } catch {}
  return c.getStaticField('proxyList')
}

function find(line: string): JavaObject | undefined {
  const items = list()
  const n = Number(items.call('size'))
  for (let i = 0; i < n; i++) {
    const item = items.call('get', i)
    try { if (read(item) === line) return item } catch {}
  }
}

function current() {
  try {
    if (prefs().call('getBoolean', 'proxy_enabled', false))
      return read(config().getStaticField('currentProxy'))
  } catch {}
  return ''
}

function notify() {
  try {
    const n = cls('org.telegram.messenger.NotificationCenter')
    n.callStatic('getGlobalInstance').call('postNotificationName', n.getStaticField('proxySettingsChanged'), [])
  } catch {}
}

function store(line: string, remove: boolean) {
  const item = find(line)
  if (remove) {
    if (!item) return
    config().callStatic('deleteProxy', item)
  } else {
    if (item) return
    const uri = cls('android.net.Uri').callStatic('parse', share(line, false))
    const settings = cls('org.telegram.utils.proxy.ProxySettings').callStatic('fromUri', uri)
    if (!settings || read(settings) !== line) throw Error()
    const Info = cls('org.telegram.messenger.SharedConfig$ProxyInfo')
    config().callStatic('addProxy', new Info(settings))
  }
  if (Boolean(find(line)) === remove) throw Error()
  notify()
}

export function copy(line: string) {
  inu.clipboard.write(share(line))
  ui.toast('Proxy link copied')
}

function message(context: inu.MessageActionContext | null) {
  if (!context) return
  for (const m of context.messages) {
    const line = extract(m.text || '')
    if (line) return line
  }
}

export function quick(host: Host) {
  const disposers: Array<() => void> = []
  let hooked = false
  let panel: JavaObject | undefined
  let shown = ''
  let stopped = false
  let busy = false
  let buttons = flag('buttons')
  let hide = flag('sponsor', false)
  const active = (line: string) => (host.selected() || current()) === line
  const fail = () => ui.toast('Proxy action unavailable on this build')

  function redraw() {
    if (panel) panel.call('state', active(shown), !!find(shown))
    host.refresh()
  }

  function disconnect(line: string) {
    if (host.selected() === line) {
      host.stop()
      return
    }
    if (!host.selected() && current() === line) {
      cls('org.telegram.tgnet.ConnectionsManager').callStatic('setProxySettings', false, null)
      prefs().call('edit').call('putBoolean', 'proxy_enabled', false).call('apply')
      notify()
    }
  }

  function action(line: string, op: string) {
    if (stopped) return
    let acquired = false
    try {
      if (op === 'Copy') return copy(line)
      acquired = host.beginAction()
      if (!acquired) return ui.toast('Another plugin controls the proxy. Stop it first.')
      if (op === 'Connect') {
        store(line, false)
        host.connect(line)
      } else if (op === 'Disconnect') disconnect(line)
      else {
        const remove = op === 'Delete'
        if (remove && active(line)) disconnect(line)
        store(line, remove)
        ui.toast(remove ? 'Removed from Telegram' : 'Saved in Telegram')
      }
      redraw()
    } catch { fail() }
    finally { if (acquired) host.endAction() }
  }

  async function offer(line?: string) {
    if (!line) return ui.toast('No Telegram proxy link found')
    try {
      const p = parse(line)
      const items = [find(line) ? 'Delete' : 'Save', 'Copy', active(line) ? 'Disconnect' : 'Connect']
      const choice = await ui.chooser({ title: p.host + ':' + p.port, items })
      if (choice !== null) action(line, items[choice])
    } catch { fail() }
  }

  async function ping(view: JavaObject) {
    if (busy || panel !== view || stopped) return
    busy = true
    try {
      view.call('result', 'Checking…')
      const result = await host.check(shown)
      if (!stopped && panel === view) view.call('result', result)
    } catch {
      if (!stopped && panel === view) view.call('result', 'Unavailable')
    } finally { if (panel === view) busy = false }
  }

  // Restrict setCustomView to the dynamic extent of showProxyAlert on the same thread.
  const thread = () => String(cls('java.lang.Thread').callStatic('currentThread').call('getId'))
  const stack = new Map<string, Array<{ line: string, time: number, root?: JavaObject }>>()
  function attach(root: JavaObject, line: string) {
    if (!buttons && !hide) return
    const Panel = cls('eg.proxy.QuickPanel')
    const run = (fn: () => void) => inu.jvm.runnable(() => {
      void Promise.resolve().then(() => {
        if (!stopped && panel === view) fn()
      }).catch(fail)
    })
    const view: JavaObject = Panel.callStatic('attach', root, buttons, hide,
      run(() => action(line, 'Copy')),
      run(() => action(line, active(line) ? 'Disconnect' : 'Connect')),
      run(() => { try { action(line, find(line) ? 'Delete' : 'Save') } catch { fail() } }),
      run(() => { void ping(view) }),
      run(() => { panel = undefined; shown = ''; busy = false }))
    if (!view) return
    panel = view
    shown = line
    busy = false
    if (buttons) void Promise.resolve().then(() => {
      if (stopped || panel !== view) return
      try { redraw() } catch {}
      void ping(view)
    })
  }

  try {
    host.load()
    disposers.push(inu.xposed.hookAllOverloads(cls('org.telegram.messenger.AndroidUtilities'), 'showProxyAlert', {
      before(ctx) {
        const id = thread()
        const entries = (stack.get(id) || []).filter(e => Date.now() - e.time <= 1000)
        let line = ''
        for (const arg of ctx.args) {
          try { line = read(arg); break } catch {}
        }
        entries.push({ line, time: Date.now() })
        stack.set(id, entries)
      },
      after() {
        const id = thread()
        const entries = stack.get(id)
        const scope = entries?.pop()
        if (!entries?.length) stack.delete(id)
        // Telegram sets the custom view before populating its table and buttons.
        if (!stopped && scope?.root) {
          try { attach(scope.root, scope.line) } catch { hooked = false }
        }
      },
    }))
    disposers.push(inu.xposed.hookAllOverloads(cls('org.telegram.ui.ActionBar.BottomSheet$Builder'), 'setCustomView', {
      before(ctx) {
        const entries = stack.get(thread())
        const scope = entries?.at(-1)
        if (!scope?.line || Date.now() - scope.time > 1000) return
        scope.root = ctx.args[0]
      },
    }))
    hooked = true
  } catch {
    for (const dispose of disposers.splice(0)) dispose()
  }

  disposers.push(inu.registerMessageAction({
    id: 'proxy-tools-message', text: () => 'Proxy actions', placements: ['bubble', 'selection'],
    icon: inu.icons.common('link'),
    visible: ctx => flag('messages') && !!message(ctx),
    callback: ctx => { void offer(message(ctx)) },
  }))
  disposers.push(inu.registerGlobalAction({
    id: 'proxy-tools-clipboard', text: () => 'Proxy from clipboard', icon: inu.icons.common('link'),
    callback: () => { void offer(extract(inu.clipboard.read() || '')) },
  }))

  function toggle(id: string, text: string, fallback = true) {
    return ui.check({ id: 'quick-' + id, text, checked: flag(id, fallback), onChange: enabled => {
      localStorage.setItem('quick.' + id, enabled ? '1' : '0')
      if (id === 'buttons') buttons = enabled
      if (id === 'sponsor') hide = enabled
      host.refresh()
    } })
  }

  return {
    items() {
      let count = 'Unavailable'
      let selected = ''
      try {
        count = String(list().call('size'))
        const line = host.selected() || current()
        if (line) {
          const p = parse(line)
          selected = 'Active · ' + p.host + ':' + p.port
        }
      } catch {}
      return [
        ui.header('Telegram proxy actions'),
        toggle('buttons', 'Show sheet buttons and latency'),
        toggle('sponsor', 'Hide sponsor text in proxy sheets', false),
        toggle('messages', 'Proxy shortcut in message menus'),
        ...hooked ? [] : [ui.separator('Proxy sheet hooks unavailable. Use the shortcuts below.')],
        ui.button({ text: 'Open Telegram proxy link', onClick: async () => {
          const v = await ui.prompt({ title: 'Telegram proxy link' })
          if (v) await offer(extract(v))
        } }),
        ui.button({ text: 'Saved in Telegram', subtitle: selected, value: count, onClick: host.refresh }),
      ]
    },
    close() {
      stopped = true
      for (const dispose of disposers) { try { dispose() } catch {} }
      stack.clear()
      if (panel) cls('eg.proxy.QuickPanel').callStatic('clear')
      panel = undefined
    },
  }
}
