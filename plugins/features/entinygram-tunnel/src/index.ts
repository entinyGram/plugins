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
type TlsSettings = { fingerprint: string, version: string, cipherSuites: string, finalMask: any }
const defaults = (): TlsSettings => ({ fingerprint: 'native', version: 'auto', cipherSuites: '', finalMask: null })
const fragment = (packets: string, lengths: string[], delays: string[], maxSplit: string) =>
  ({ type: 'fragment', settings: { packets, lengths, delays, maxSplit } })
const legacy = { tcp: [fragment('tlshello', ['6','98','1'], ['0'], '4')] }
const pattMask = { tcp: [fragment('tlshello', ['6','98','1'], ['0'], '0'), fragment('1-1', ['114','1'], ['1'], '11')] }
let advanced = false
let testing = false
let tls: TlsSettings = config.tls ?? { ...defaults(), finalMask: config.splitHello ? legacy : null }

function keys(obj: any, allowed: string[]) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !allowed.includes(k)))
    throw Error('Unknown or invalid field. Allowed: ' + allowed.join(', '))
}
function range(v: unknown, min: number, max: number) {
  if ((typeof v !== 'string' && typeof v !== 'number') || !/^\d{1,5}(-\d{1,5})?$/.test(String(v)))
    throw Error('Expected an integer or min-max range')
  const [a,b=a] = String(v).split('-').map(Number)
  if (a < min || a > b || b > max) throw Error('Expected values from ' + min + ' to ' + max)
  return a === b ? String(a) : a + '-' + b
}
function values(v: unknown, min: number, max: number) {
  if (!Array.isArray(v) || !v.length || v.length > 32) throw Error('Expected 1–32 entries')
  return v.map(x => range(x,min,max)).join(',')
}
const mergeRule = {type:'merge', settings:{times:100, delayMs:30, maxBytes:16384}}
const noiseRule = {type:'noise', settings:{reset:'28',noise:Array.from({length:10}, () => ({rand:'1200-1230',delay:'10'}))}}
function integer(value: unknown, min: number, max: number) {
  const text = range(value,min,max)
  if (text.includes('-')) throw Error('Expected a fixed integer')
  return Number(text)
}
function noiseSpec(udp: any) {
  if (!Array.isArray(udp) || udp.length !== 1) throw Error('Expected one UDP Noise rule')
  keys(udp[0],['type','settings'])
  if (udp[0].type !== 'noise') throw Error('Only UDP Noise is supported')
  const s = udp[0].settings
  keys(s,['reset','noise'])
  if (!Array.isArray(s.noise) || !s.noise.length || s.noise.length > 16) throw Error('Expected 1–16 noise entries')
  const sizes: string[] = [], delays: string[] = []
  let totalBytes = 0, totalDelay = 0
  for (const item of s.noise) {
    keys(item,['rand','delay'])
    const n = range(item.rand,1,1400), d = range(item.delay ?? 0,0,200)
    sizes.push(n)
    delays.push(d)
    totalBytes += Number(n.split('-').pop())
    totalDelay += Number(d.split('-').pop())
  }
  if (totalBytes > 20480 || totalDelay > 1500) throw Error('UDP noise exceeds 20 KiB or 1500 ms')
  return [range(s.reset ?? 0,0,86400), sizes.join(','), delays.join(',')].join(':')
}
function hasRule(type: string) {
  return !!tls.finalMask?.tcp?.some((r: any) => r.type === type)
}
function toggleMask(type: string, enabled: boolean) {
  const mask = {...tls.finalMask}
  if (type === 'noise') {
    if (enabled) mask.udp = [noiseRule]
    else delete mask.udp
  } else {
    const tcp = (mask.tcp ?? []).filter((r: any) => r.type !== type)
    if (enabled && type === 'merge') tcp.push(mergeRule)
    if (enabled && type === 'fragment') tcp.unshift(...legacy.tcp)
    if (tcp.length) mask.tcp = tcp
    else delete mask.tcp
  }
  saveTls({...tls,finalMask:Object.keys(mask).length ? mask : null})
}
let udpSession = ''
async function enableUdp() {
  const text = await ui.prompt({title:'Your UDP server · direct IPv4:port',hint:'Enter only a server you control'})
  if (!text || closed) return
  const peer = endpoint(text)
  if (!peer || !/^\d+\.\d+\.\d+\.\d+:\d+$/.test(text.trim())) return fail('Enter a numeric IPv4:port')
  const choice = await ui.chooser({title:'Direct UDP exposes your IP to ' + peer.host + ':' + peer.port,
    items:['Cancel','Enable direct UDP for this session'],selected:0})
  if (choice !== 1 || closed) return
  try {
    udpSession = String(engine().call('enableUdp',peer.host,peer.port))
  } catch { return fail('Cannot enable this UDP peer') }
  await ui.prompt({title:'Local SOCKS5 UDP only · session credentials',value:udpSession})
}
function encode(profile: TlsSettings) {
  keys(profile, ['fingerprint','version','cipherSuites','finalMask'])
  if (!['native','unsafe'].includes(profile.fingerprint)) throw Error('Use native or unsafe')
  if (!['auto','1.2','1.3'].includes(profile.version)) throw Error('Unsupported TLS version')
  if (typeof profile.cipherSuites !== 'string' || profile.cipherSuites.length > 2048 ||
      (profile.cipherSuites && !/^TLS_[A-Z0-9_]+(:TLS_[A-Z0-9_]+)*$/.test(profile.cipherSuites)))
    throw Error('Use colon-separated TLS suite names')
  if (profile.version === '1.3' && profile.cipherSuites) throw Error('TLS 1.3 suites are managed by Android')
  let rules = '', merge = '', noise = ''
  if (profile.finalMask !== null) {
    keys(profile.finalMask, ['tcp','udp'])
    if ('udp' in profile.finalMask) noise = noiseSpec(profile.finalMask.udp)
    const tcp = 'tcp' in profile.finalMask ? profile.finalMask.tcp : []
    if (!Array.isArray(tcp) || (!tcp.length && !noise) || tcp.length > 5) throw Error('Expected TCP or UDP rules')
    const fragments = tcp.map((rule,i) => {
      keys(rule,['type','settings'])
      if (rule.type === 'merge') {
        if (i !== tcp.length - 1) throw Error('Merge must be the last TCP rule')
        const s = rule.settings
        keys(s,['times','delayMs','maxBytes'])
        merge = [integer(s.times ?? 0,0,10000),integer(s.delayMs ?? 30,1,200),
          integer(s.maxBytes ?? 16384,1,65536)].join(':')
        return ''
      }
      if (rule.type !== 'fragment') throw Error('Expected TCP fragment or merge')
      const s = rule.settings
      keys(s,['packets','lengths','delays','maxSplit'])
      if (s.packets !== '1-1' && !(i === 0 && s.packets === 'tlshello'))
        throw Error('Use tlshello first or 1-1 for TCP writes')
      return [s.packets, values(s.lengths,1,16384), values(s.delays ?? [0],0,200),
        range(s.maxSplit ?? 0,0,512)].join(':')
    }).filter(Boolean)
    if (fragments.length > 4) throw Error('Maximum four fragment rules')
    rules = fragments.join(';')
  }
  const parts = [profile.version, profile.cipherSuites, rules]
  if (merge || noise) parts.push(merge, noise)
  return parts.join('|')
}
function saveTls(next: TlsSettings) {
  try {
    const encoded = encode(next)
    if (encoded !== 'auto||') {
      const reason = String(engine().call('validate', encoded))
      if (reason) return fail(reason)
    }
    if (JSON.stringify(next).length > 8192) return fail('TLS profile exceeds 8192 characters')
    config.tls = tls = next
    config.splitHello = hasRule('fragment')
    error = ''
    status = 'Off'
    return true
  } catch (e) { return fail(e instanceof Error ? e.message : 'Invalid TLS settings') }
}
function fromJson(text: string) {
  if (text.length > 8192) throw Error('Maximum JSON size is 8192 characters')
  try { return JSON.parse(text) } catch { throw Error('Invalid JSON') }
}
async function editJson(mask: boolean, clipboard = false) {
  const value = clipboard ? inu.clipboard.read() : JSON.stringify(mask ? tls.finalMask ?? legacy : tls)
  const text = await ui.prompt({ title: mask ? 'finalMask JSON · blank disables' : 'Review TLS profile JSON', value })
  if (text == null || closed) return
  try {
    if (mask) return saveTls({ ...tls, finalMask: text.trim() ? fromJson(text) : null })
    const parsed = fromJson(text)
    keys(parsed,['fingerprint','version','cipherSuites','finalMask','tcp','udp'])
    if ('tcp' in parsed || 'udp' in parsed) return saveTls({ ...tls, finalMask: parsed })
    if (!Object.keys(parsed).length) throw Error('Empty profile')
    return saveTls({ ...defaults(), ...parsed })
  } catch (e) { fail(e instanceof Error ? e.message : 'Invalid profile') }
}
function available() {
  return String(engine().call('choices')).split(':').filter(Boolean)
}
async function suites() {
  const names = available()
  if (!names.length) return fail('No compatible TLS 1.2 suites')
  const selected = names.map((s,i) => tls.cipherSuites.split(':').includes(s) ? i : -1).filter(i => i >= 0)
  const pick = await ui.chooser({title:'TLS 1.2 · clear for system defaults', items:names, multiple:true, selected})
  if (pick != null && !closed) saveTls({ ...tls, cipherSuites: pick.map(i => names[i]).join(':') })
}
async function preset() {
  const index = await ui.chooser({ title:'Replace TLS settings', items:[
    'Android defaults', 'Legacy split 6/98/1', 'PattNG tlshello + TCP',
    'PattNG semi-python · AEAD subset', 'PattNG real-firefox · AEAD subset'] })
  if (index == null || closed) return
  const next = defaults()
  if (index === 1) next.finalMask = legacy
  if (index === 2) next.finalMask = pattMask
  if (index >= 3) {
    const supported = available()
    const order = ['AES_256_GCM_SHA384','AES_128_GCM_SHA256','CHACHA20_POLY1305_SHA256']
    if (index === 4) order.push(order.shift()!)
    next.cipherSuites = order.flatMap(alg => ['ECDSA','RSA'].map(k => 'TLS_ECDHE_' + k + '_WITH_' + alg))
      .filter(name => supported.includes(name)).join(':')
    if (!next.cipherSuites) return fail('No supported suites for this preset')
    next.version = '1.2'
    next.fingerprint = 'unsafe'
  }
  saveTls(next)
}
async function saveNamed() {
  const name = (await ui.prompt({title:'Save a copy · unique name', hint:'Up to 40 characters'}))?.trim()
  if (!name || closed) return
  const list = config.tlsProfiles ?? []
  if (name.length > 40 || list.some((p: any) => p.name === name)) return fail('Choose a unique name up to 40 characters')
  if (list.length >= 12) return fail('Delete a profile first (12 maximum)')
  config.tlsProfiles = [...list, {name, settings:tls}]
  ui.toast('Profile saved')
}
async function manageNamed() {
  const list = config.tlsProfiles ?? []
  const index = await ui.chooser({title:'Saved TLS profiles',items:list.map((p: any) => p.name)})
  if (index == null || closed) return
  const selected = list[index]
  const action = await ui.chooser({title:selected.name,items:['Apply', 'Test without applying', {text:'Delete',danger:true}]})
  if (closed || action == null) return
  if (action === 0) return saveTls(selected.settings)
  if (action === 1) return connect(true,selected.settings)
  if (action === 2) list.splice(index,1)
}
function tlsItems() {
  return [
    button('TLS presets', preset, 'Replace TLS settings only'),
    button('Fingerprint · ' + tls.fingerprint, () => saveTls({ ...tls,
      fingerprint: tls.fingerprint === 'native' ? 'unsafe' : 'native' }),
      'Native and unsafe both use Android TLS with certificate checks'),
    button('TLS version · ' + tls.version, async () => {
      const items = ['auto','1.2','1.3']
      const i = await ui.chooser({title:'TLS version · 1.3 resets manual suites',items,selected:items.indexOf(tls.version)})
      if (i != null && !closed) saveTls({...tls, version:items[i], cipherSuites:i === 2 ? '' : tls.cipherSuites})
    }, 'Auto uses enabled TLS 1.2 and 1.3'),
    ...(tls.version === '1.3' ? [] : [
      button('Device cipher suites', suites, 'Enabled TLS 1.2 AEAD suites only'),
      button('Custom cipherSuites', async () => {
        const s = await ui.prompt({title:'Colon-separated TLS 1.2 names · blank resets',value:tls.cipherSuites})
        if (s != null && !closed) saveTls({...tls,cipherSuites:s.trim()})
      }, tls.cipherSuites || 'Android defaults'),
    ]),
    ui.check({id:'merge', text:'TCP Merge', checked:hasRule('merge'),
      subtitle:'Batch outbound writes · edit limits in finalMask',
      onChange: enabled => guarded(() => toggleMask('merge', enabled))()}),
    ui.check({id:'noise', text:'UDP Noise', checked:!!tls.finalMask?.udp,
      subtitle:'Local SOCKS5 UDP only · requires a separate direct peer after start',
      onChange: enabled => guarded(() => toggleMask('noise', enabled))()}),
    button('Custom finalMask', () => editJson(true), tls.finalMask ?
      [hasRule('fragment') && 'Fragment',hasRule('merge') && 'Merge',tls.finalMask.udp && 'UDP Noise'].filter(Boolean).join(' + ') : 'Off'),
    button('Save named profile', saveNamed, 'TLS settings only'),
    ...(config.tlsProfiles?.length ? [button('Saved profiles', manageNamed, 'Apply, test or delete')] : []),
    button('Import TLS profile', () => editJson(false,true), 'Review clipboard JSON before applying'),
    button('Export TLS profile', () => { inu.clipboard.write(JSON.stringify(tls)); ui.toast('TLS profile copied') },
      'Copies TLS settings only'),
    button('Test profile', () => connect(true), 'One Telegram TCP check · no UDP or account route changes'),
    button('Reset TLS settings', () => saveTls(defaults()), 'Keep gateway, address order and performance'),
  ]
}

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
  const finished = testing && !manager.call('testing')
  const next = String(manager.call('state'))
  const reason = String(manager.call('error'))
  if (finished) {
    testing = false
    ui.toast(reason || next)
  }
  if (finished || next !== status || error !== reason) {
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
        if (running || testing) refresh()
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

async function connect(testOnly = false, selected = tls) {
  if (config.auto) return start('', 443, '', '', '', testOnly, selected)
  if (!config.host && !(await configure())) return
  if (closed) return
  const user = await ui.prompt({ title: 'Gateway user (blank for none)', hint: 'Session only' })
  if (user == null || closed) return
  if (user.includes(':')) return fail('Gateway username cannot contain a colon.')
  const pass = user ? await ui.prompt({ title: 'Password (visible during entry)', hint: 'Session only' }) : ''
  if (pass == null || closed) return
  start(config.host, config.port, config.sni, user, pass, testOnly, selected)
}

function start(host: string, port: number, sni: string, user: string, pass: string, testOnly: boolean, selected: TlsSettings) {
  const encoded = encode(selected)
  if (encoded !== 'auto||') {
    const reason = String(engine().call('validate', encoded))
    if (reason) return fail(reason)
  }
  if (engine().call('start', host, port, sni, user, pass, config.profile, [0, 4, 6][config.family], encoded, testOnly) === false) {
    fail('Another plugin controls the proxy. Stop it first.')
    return
  }
  if (testOnly) { testing = true; return }
  config.enabled = config.auto
  running = true
}

function stop() {
  lan = ''
  udpSession = ''
  manager?.call('stop')
  config.enabled = false
  running = false
  status = 'Off'
  error = ''
}

const page = ui.settingsPage({
  title: 'entinyGram Tunnel',
  items: () => [
    ...(testing ? [button('Testing TLS profile · Cancel', () => {
      manager?.call('stop')
      testing = false
      status = 'Off'
      error = ''
    })] : [ui.check({
      id: 'tunnel',
      text: 'Tunnel · ' + status,
      checked: running,
      subtitle: error ? 'Last error: ' + error : running
        ? (config.auto ? 'Telegram WebSocket' : config.host) + ' · Switch off to restore proxy.'
        : config.auto ? 'Telegram WebSocket · no gateway required' : config.host ? 'Connect all accounts via ' + config.host : 'Set up a trusted HTTPS gateway to connect all accounts.',
      onChange: enabled => guarded(() => {
        if (enabled !== running) return enabled ? connect() : stop()
      })(),
    })]),
    ...(testing ? [] : running ? [
      button('Stop and restore app proxy', stop, 'Also stops LAN sharing'),
      ...(tls.finalMask?.udp ? (udpSession ? [
        button('Show local UDP credentials', () => ui.prompt({title:'Local SOCKS5 UDP only',value:udpSession})),
        button('Disable direct UDP', () => { manager?.call('disableUdp'); udpSession = '' }),
      ] : [button('Enable direct UDP', enableUdp, 'Separate from Telegram TCP · exposes your IP to your own UDP server')]) : []),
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
        checked: hasRule('fragment'),
        onChange: enabled => guarded(() => toggleMask('fragment', enabled))(),
      }),
      button('Advanced TLS Settings', () => { advanced = !advanced }, advanced ? 'Collapse' : 'Profiles, cipher suites and finalMask'),
      ...(advanced ? tlsItems() : []),
      button('Performance · ' + profiles[config.profile], () => {
        config.profile = (config.profile + 1) % profiles.length
      }, 'Check every ' + [90, 45, 20][config.profile] + ' seconds'),
      button('Connect all accounts', connect, 'Stop Proxy Tools first. Current routing continues until verification.'),
    ]),
  ],
})
inu.registerSettings(page)
const clock = setInterval(() => { if (running || testing) refresh() }, 2000)
inu.onUnload(() => {
  closed = true
  clearInterval(clock)
  manager?.call('close')
})

if (config.auto && config.enabled) void guarded(connect)()
