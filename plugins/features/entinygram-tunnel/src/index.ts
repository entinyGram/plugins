import encoded from './dex.js'

const ui = inu.ui
const profiles = ['Economy', 'Balanced', 'Responsive']
const config = JSON.parse(localStorage.getItem('gateway') || '{"host":"","port":443,"sni":"","profile":1}')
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

function button(text: string, action: () => unknown, subtitle = '') {
  return ui.button({ text, subtitle, onClick: async () => {
    if (busy || closed) return
    busy = true
    try {
      await action()
      if (!closed) {
        localStorage.setItem('gateway', JSON.stringify(config))
        refresh()
      }
    } catch { if (!closed) ui.toast('Check gateway, network address and Android compatibility') }
    finally { busy = false; if (!closed) page.invalidate() }
  } })
}

function hostname(value: string) {
  return value.length <= 253 && value.split('.').every(part =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
}

async function configure() {
  const value = await ui.prompt({ title: 'Trusted HTTPS CONNECT gateway', hint: 'gateway.example.org:443',
    value: config.host ? config.host + ':' + config.port : '' })
  if (value == null) return
  const match = /^([^:]+)(?::([0-9]{1,5}))?$/.exec(value.trim())
  if (!match || !hostname(match[1])) throw Error()
  const port = Number(match[2] || 443)
  if (port < 1 || port > 65535) throw Error()
  if (config.host !== match[1]) config.sni = ''
  config.host = match[1]
  config.port = port
}

async function connect() {
  if (!config.host) return ui.toast('Set a gateway first')
  const user = await ui.prompt({ title: 'Gateway user (blank for none)', hint: 'Session only' })
  if (user == null || closed) return
  if (user.includes(':')) throw Error()
  const pass = user ? await ui.prompt({ title: 'Password (visible during entry)', hint: 'Session only' }) : ''
  if (pass == null || closed) return
  if (engine().call('start', config.host, config.port, config.sni, user, pass, config.profile) === false) {
    ui.toast('Another plugin controls the proxy. Stop it first.')
    return
  }
  running = true
}

function stop() {
  lan = ''
  manager?.call('stop')
  running = false
}

const page = ui.settingsPage({
  title: 'entinyGram Tunnel',
  items: () => [
    button('Tunnel · ' + status, refresh, 'Last Telegram probe only. Last error: ' + (error || 'none')),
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
      button('HTTPS gateway', configure, config.host ? config.host + ':' + config.port : 'Required · hostname or IPv4'),
      button('Custom SNI and certificate name', async () => {
        const name = await ui.prompt({ title: 'TLS name · blank uses gateway', value: config.sni })
        if (name == null) return
        if (name && (!hostname(name) || /^[0-9.]+$/.test(name))) throw Error()
        config.sni = name
      }, config.sni || 'Gateway host'),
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
