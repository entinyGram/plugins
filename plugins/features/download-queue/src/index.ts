import { decode, storageKey } from './storage.js'
import { t } from './i18n.js'
import { key, parseWindow, Queue } from './queue.js'

const queues = new Map<number, Queue>()
const app = inu.jvm.cls('org.telegram.messenger.ApplicationLoader')
const loader = inu.jvm.cls('org.telegram.messenger.FileLoader')
const calendar = inu.jvm.cls('java.util.Calendar')
let enabled = localStorage.getItem('enabled') === '1'

function remove(slot: number) {
  queues.get(slot)?.dispose()
  queues.delete(slot)
  localStorage.removeItem(storageKey(slot))
}

function reset() {
  for (const slot of queues.keys()) remove(slot)
}

function valid(q: Queue) {
  try {
    return enabled && queues.get(q.account.id) === q && inu.account(q.account.id).userId === q.account.userId
  } catch { return false }
}

function queue(account: inu.Account): Queue {
  const slot = account.id
  const previous = queues.get(slot)
  if (previous && valid(previous)) return previous
  if (previous) remove(slot)
  const name = storageKey(slot)
  const q: Queue = new Queue(account, {
    current: () => valid(q),
    minute: () => {
      const now = calendar.callStatic('getInstance')
      return now.call('get', 11) * 60 + now.call('get', 12)
    },
    wifi: () => app.callStatic('isConnectedToWiFi') === true,
    loading: name => loader.callStatic('getInstance', slot).call('isLoadingFile', name),
    save: snapshot => {
      try {
        localStorage.setItem(name, JSON.stringify(snapshot))
      } catch {
        // Never replay an older list after a clear or a quota failure.
        localStorage.removeItem(name)
        inu.ui.toast(t('storageError'))
      }
    },
    changed: () => { settings.invalidate(); selectionPage?.invalidate() },
  })
  queues.set(slot, q)
  const raw = localStorage.getItem(name)
  if (raw) {
    const saved = decode(raw, account.userId)
    if (saved) q.restore(saved)
    else localStorage.removeItem(name)
  }
  return q
}

type Rules = Pick<Queue, 'wifiOnly' | 'paused' | 'hours'>
interface Draft extends Rules {
  messages: readonly inu.Message[]
  closed: boolean
}

function controls(q: Queue, draft?: Draft) {
  const rules = draft ?? q
  const selection = draft?.messages ?? []
  const current = () => valid(q) && q.account.isCurrent() && !draft?.closed
  const update = () => draft ? selectionPage?.invalidate() : q.refresh()
  const ids = new Set(selection.map(key).filter(id => id && id !== q.active && !q.pending.has(id)))
  const status = [
    t('pending') + ' ' + q.pending.size,
    q.active && t('active'),
    q.failed && t('failed') + ' ' + q.failed,
  ].filter(Boolean).join(' · ')
  return [
    inu.ui.header(status),
    inu.ui.check({
      id: 'wifi', text: t('wifi'), checked: rules.wifiOnly,
      onChange: value => { if (current()) { rules.wifiOnly = value; update() } },
    }),
    inu.ui.check({
      id: 'pause', text: t('pause'), checked: rules.paused,
      onChange: value => { if (current()) { rules.paused = value; update() } },
    }),
    inu.ui.button({
      id: 'hours', text: t('hours'), value: rules.hours.text || t('any'), subtitle: t('format'),
      onClick: async () => {
        const input = await inu.ui.prompt({ title: t('hours'), hint: '23:00-06:00', value: rules.hours.text })
        if (input === null || !current()) return
        const window = parseWindow(input)
        if (!window) return inu.ui.toast(t('format'))
        rules.hours = window
        update()
      },
    }),
    ...(draft && selection.length ? [inu.ui.button({
      id: 'add', text: t('add') + ' (' + ids.size + ')',
      onClick: () => {
        if (!current() || !draft.messages.length) return
        q.hours = draft.hours
        q.wifiOnly = draft.wifiOnly
        q.paused = draft.paused
        draft.messages = []
        q.add(selection)
        inu.ui.toast(t('pending') + ' ' + q.pending.size)
      },
    })] : []),
    inu.ui.button({ id: 'clear', text: t('clear'), danger: true, onClick: () => {
      if (current()) q.clear()
    } }),
    inu.ui.separator(t('help')),
  ]
}

let selectionPage: inu.ui.UIPage | undefined
const settings = inu.ui.settingsPage({
  title: t('title'),
  items: () => {
    const current = inu.accounts().find(a => a.isCurrent())
    return [
      inu.ui.check({
        id: 'enabled', text: t('enable'), checked: enabled,
        onChange: value => {
          enabled = value
          localStorage.setItem('enabled', value ? '1' : '0')
          if (!enabled) {
            reset()
            for (const account of inu.accounts()) localStorage.removeItem(storageKey(account.id))
          }
          settings.invalidate()
        },
      }),
      ...(enabled && current ? controls(queue(current)) : []),
    ]
  },
})
inu.registerSettings(settings)

inu.registerMessageAction({
  id: 'download-queue',
  text: t('title'),
  icon: inu.icons.common('download'),
  placements: ['selection'],
  visible: ctx => enabled && ctx.messages.some(m => key(m) !== null),
  callback: ({ account, messages }) => {
    if (!enabled || !account.isCurrent()) return
    const q = queue(account)
    const draft: Draft = { messages, closed: false, hours: q.hours, wifiOnly: q.wifiOnly, paused: q.paused }
    const page = inu.ui.settingsPage({
      title: t('title'),
      transient: true,
      items: () => valid(q) && account.isCurrent() ? controls(q, draft.messages.length ? draft : undefined) : [],
      onClose: () => {
        draft.closed = true
        if (selectionPage === page) selectionPage = undefined
      },
    })
    selectionPage = page
    inu.ui.openPage(page)
  },
})

inu.android.addNotificationCenterDelegate({ appDidLogout: slot => {
  remove(slot)
  selectionPage?.invalidate()
  settings.invalidate()
} })
function restoreAccounts() {
  if (!enabled) return
  const accounts = inu.accounts()
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const name = localStorage.key(i)
    if (name?.startsWith('queue.v1.') && !accounts.some(a => storageKey(a.id) === name))
      localStorage.removeItem(name)
  }
  for (const account of accounts) queue(account)
}

inu.onAccountsChanged(() => {
  for (const [slot, q] of queues) if (!valid(q)) remove(slot)
  restoreAccounts()
  settings.invalidate()
  selectionPage?.invalidate()
})
inu.onUnload(() => {
  for (const q of queues.values()) q.dispose()
  queues.clear()
})
restoreAccounts()
