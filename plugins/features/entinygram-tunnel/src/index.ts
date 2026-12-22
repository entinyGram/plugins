import encoded from './dex.js'

const ui = inu.ui
const profiles = ['Economy', 'Balanced', 'Responsive']
const stored = localStorage.getItem('gateway')
const config = JSON.parse(stored || '{"host":"","port":443,"sni":"","profile":1}')
// Existing installations keep their selected gateway and manual start.
const fresh = stored == null
config.auto = config.auto ?? !config.host
config.enabled = config.enabled ?? fresh
const families = ['System order', 'Prefer IPv4', 'Prefer IPv6']
config.family = [0, 1, 2].includes(config.family) ? config.family : 0
config.splitHello = config.splitHello === true
let manager: JavaObject | undefined
let loaded = false
let running = false
let busy = false
let closed = false
let status = 'Off'
let error = ''
let lan = ''

function engine() {
  if (!loaded) {
    if (Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT')) < 26) throw Error()
    inu.jvm.loadDex(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
    loaded = true
  }
  if (!manager) {
    const Manager = inu.jvm.cls('eg.tunnel.Manager')
    manager = new Manager(inu.jvm.cls('org.telegram.messenger.ApplicationLoader').getStaticField('applicationContext'))
  }
  return manager
}

function refresh() {
  if (!manager || closed) return
  const next = String(manager.call('state'))
  const reason = String(manager.call('error'))
  if (next !== status || error !== reason) {
    status = next
    error = reason
    page.invalidate()
  }
}

function guarded(action: () => unknown) {
  return async () => {
    if (busy || closed) return
    busy = true
    try {
      await action()
      if (!closed) {
        if (running) refresh()
        localStorage.setItem('gateway', JSON.stringify(config))
      }
    } catch { if (!closed) fail(running ? 'Tunnel action failed. Check the current session.' : 'Check settings, JVM access and Android 8+ compatibility.') }
    finally { busy = false; if (!closed) page.invalidate() }
  }
}

function button(text: string, action: () => unknown, subtitle = '') {
  return ui.button({ text, subtitle, onClick: guarded(action) })
}

function fail(message: string) {
  error = message
  ui.toast(message)
  return false
}

function hostname(value: string) {
  return value.length <= 253 && value.split('.').every(part =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
}

function endpoint(input: string) {
  const match = /^(?:https:\/\/)?([^:/]+)(?::([0-9]{1,5}))?\/?$/i.exec(input.trim())
  if (!match || !hostname(match[1])) return
  const host = match[1]
  if (/^[0-9.]+$/.test(host) && (host.split('.').length !== 4 ||
    host.split('.').some(part => Number(part) > 255 || /^0[0-9]/.test(part)))) return
  const port = Number(match[2] || 443)
  if (port >= 1 && port <= 65535) return { host, port }
}

async function configure(importing = false) {
  const candidate = importing ? endpoint(inu.clipboard.read() || '') : undefined
  if (importing && !candidate) return fail('Copy a trusted HTTPS gateway as host:port first.')
  const value = await ui.prompt({ title: 'Trusted HTTPS CONNECT gateway', hint: 'gateway.example.org:443',
    value: candidate ? candidate.host + ':' + candidate.port : config.host ? config.host + ':' + config.port : '' })
  if (value == null || closed) return false
  const next = endpoint(value)
  if (!next) return fail('Enter a hostname or IPv4 address and port 1–65535.')
  if (config.host !== next.host || importing) config.sni = ''
  Object.assign(config, next)
  config.auto = false
  error = ''
  return true
}

async function connect() {
  if (config.auto) return start('', 443, '', '', '')
  if (!config.host && !(await configure())) return
  if (closed) return
  const user = await ui.prompt({ title: 'Gateway user (blank for none)', hint: 'Session only' })
  if (user == null || closed) return
  if (user.includes(':')) return fail('Gateway username cannot contain a colon.')
  const pass = user ? await ui.prompt({ title: 'Password (visible during entry)', hint: 'Session only' }) : ''
  if (pass == null || closed) return
  start(config.host, config.port, config.sni, user, pass)
}

function start(host: string, port: number, sni: string, user: string, pass: string) {
  if (engine().call('start', host, port, sni, user, pass, config.profile, [0, 4, 6][config.family], config.splitHello) === false) {
    fail('Another plugin controls the proxy. Stop it first.')
    return
  }
  config.enabled = config.auto
  running = true
}

function stop() {
  lan = ''
  manager?.call('stop')
  config.enabled = false
  running = false
  status = 'Off'
  error = ''
}

const page = ui.settingsPage({
  title: 'entinyGram Tunnel',
  items: () => [
    ui.check({
      id: 'tunnel',
      text: 'Tunnel · ' + status,
      checked: running,
      subtitle: error ? 'Last error: ' + error : running
        ? (config.auto ? 'Telegram WebSocket' : config.host) + ' · Switch off to restore proxy.'
        : config.auto ? 'Telegram WebSocket · no gateway required' : config.host ? 'Connect all accounts via ' + config.host : 'Set up a trusted HTTPS gateway to connect all accounts.',
      onChange: enabled => guarded(() => {
        if (enabled !== running) return enabled ? connect() : stop()
      })(),
    }),
    ...(running ? [
      button('Stop and restore app proxy', stop, 'Also stops LAN sharing'),
      button('Reconnect now', () => manager?.call('reconnect'), 'Interrupts existing tunnel connections'),
      button(lan ? 'Show LAN credentials' : 'Share on trusted LAN', async () => {
        if (!lan) {
          const ip = await ui.prompt({ title: 'This phone’s private IPv4 address', hint: '192.168.1.10' })
          if (!ip || closed) return
          lan = String(engine().call('share', ip.trim()))
        }
        await ui.prompt({ title: 'SOCKS5 · session only', value: lan })
      }, 'SOCKS5 credentials and traffic to this phone are not encrypted by the plugin. Stop to revoke.'),
    ] : [
      ui.check({
        id: 'auto',
        text: 'Automatic Telegram WebSocket',
        subtitle: 'Connect on plugin load when enabled. Stop to disable startup.',
        checked: config.auto,
        onChange: enabled => guarded(() => {
          config.auto = enabled
          config.enabled = false
          error = ''
        })(),
      }),
      button('HTTPS gateway', configure, config.host ? config.host + ':' + config.port : 'Optional · switches to manual mode'),
      button('Import HTTPS gateway', () => configure(true), 'Review clipboard address before saving'),
      ...(!config.auto ? [button('Custom SNI and certificate name', async () => {
        const name = await ui.prompt({ title: 'TLS name · blank uses gateway', value: config.sni })
        if (name == null) return
        if (name && (!hostname(name) || /^[0-9.]+$/.test(name))) return fail('SNI requires a DNS hostname.')
        config.sni = name
        error = ''
      }, config.sni || 'Gateway host')] : []),
      button('Address order · ' + families[config.family], () => {
        config.family = (config.family + 1) % families.length
      }, 'Try another address after 250 ms when available'),
      ui.check({
        id: 'splitHello',
        text: 'Split TLS ClientHello',
        subtitle: 'Experimental · more resources per connection. Disable if TLS fails.',
        checked: config.splitHello,
        onChange: enabled => guarded(() => { config.splitHello = enabled })(),
      }),
      button('Performance · ' + profiles[config.profile], () => {
        config.profile = (config.profile + 1) % profiles.length
      }, 'Check every ' + [90, 45, 20][config.profile] + ' seconds'),
      button('Connect all accounts', connect, 'Stop Proxy Tools first. Current routing continues until verification.'),
    ]),
  ],
})
inu.registerSettings(page)
const clock = setInterval(() => { if (running) refresh() }, 2000)
inu.onUnload(() => {
  closed = true
  clearInterval(clock)
  manager?.call('close')
})

if (config.auto && config.enabled) void guarded(connect)()
