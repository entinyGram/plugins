// Display behavior inspired by No Via Bot 1.0.1 by @Adss34d.
const strings = {
  en: ['Hide “via @bot”', 'Only on this device. Reopen the chat to refresh.', 'Chat hooks unavailable on this build.'],
  fa: ['پنهان کردن «via @bot»', 'فقط در این دستگاه. برای مشاهدهٔ تغییر، گفتگو را دوباره باز کنید.', 'دسترسی به نمایش پیام‌ها در این نسخه ممکن نیست.'],
  ru: ['Скрыть «via @bot»', 'Только на этом устройстве. Откройте чат заново.', 'Перехват отображения сообщений недоступен.'],
  uk: ['Приховати «via @bot»', 'Лише на цьому пристрої. Відкрийте чат знову.', 'Перехоплення відображення повідомлень недоступне.'],
}

function labels() {
  try {
    const locale = inu.jvm.cls('org.telegram.messenger.LocaleController').callStatic('getInstance')
      .call('getCurrentLocaleInfo').getField('shortName')
    const code = String(locale).toLowerCase().split(/[-_]/)[0]
    if (code === 'fa' || code === 'ru' || code === 'uk') return strings[code]
  } catch {}
  return strings.en
}

const [title, hint, unsupported] = labels()
let enabled = localStorage.getItem('enabled') !== '0'
let unhook: (() => void) | undefined
type Frame = { started: number, owner: JavaObject, id: unknown, name: unknown, restoreId: boolean, restoreName: boolean }
const pending = new Set<Frame>()

// A frame belongs to the individual invocation, including nested and overlapping binds.
// Avoid replacing a fresh bot attribution if the host updated it during layout.
function restore(f: Frame) {
  if (!pending.has(f)) return
  if (f.restoreName) {
    try {
      if (f.owner.getField('via_bot_name') === null) f.owner.setField('via_bot_name', f.name)
      f.restoreName = false
    } catch {}
  }
  if (f.restoreId) {
    try {
      if (Number(f.owner.getField('via_bot_id')) === 0) f.owner.setField('via_bot_id', f.id)
      f.restoreId = false
    } catch {}
  }
  if (!f.restoreId && !f.restoreName) pending.delete(f)
}

function before(ctx: inu.xposed.MethodHookContext) {
  if (!enabled || pending.size >= 64) return
  let frame: Frame | undefined
  try {
    const owner = ctx.args[0]?.getField('messageOwner')
    if (!owner) return
    const id = owner.getField('via_bot_id')
    const name = owner.getField('via_bot_name')
    const hasId = id != null && Number(id) !== 0
    const hasName = name != null && String(name).length > 0
    if (!hasId && !hasName) return
    frame = { started: Date.now(), owner, id, name, restoreId: hasId, restoreName: hasName }
    ctx.extra = frame
    pending.add(frame)
    if (hasId) owner.setField('via_bot_id', 0)
    if (hasName) owner.setField('via_bot_name', null)
  } catch {
    if (frame) restore(frame)
  }
}

try {
  const cell = inu.jvm.cls('org.telegram.ui.Cells.ChatMessageCell')
  unhook = inu.xposed.hookAllOverloads(cell, 'setMessageContent', {
    before,
    after(ctx) {
      if (ctx.extra) restore(ctx.extra)
    },
  })
} catch {
  console.warn('No Via Bot: chat layout hook unavailable')
}

// A busy engine can skip an after callback. Retry a stale frame without
// touching ordinary chat cells or running a timer when hooks are unavailable.
const recovery = unhook ? setInterval(() => {
  for (const f of pending) {
    if (Date.now() - f.started > 2000) restore(f)
  }
}, 2000) : undefined

const page = inu.ui.settingsPage({
  title: 'No Via Bot',
  items: () => [
    ...(unhook ? [inu.ui.check({
      id: 'enabled', text: title, subtitle: hint, checked: enabled,
      onChange(value: boolean) {
        localStorage.setItem('enabled', value ? '1' : '0')
        enabled = value
        if (!enabled) for (const frame of pending) restore(frame)
        page.invalidate()
      },
    })] : [inu.ui.separator(unsupported)]),
    inu.ui.separator('Inspired by No Via Bot · @Adss34d'),
  ],
})
inu.registerSettings(page)
inu.onUnload(() => {
  enabled = false
  if (recovery !== undefined) clearInterval(recovery)
  try { unhook?.() } finally {
    for (const frame of pending) restore(frame)
    pending.clear()
  }
})
