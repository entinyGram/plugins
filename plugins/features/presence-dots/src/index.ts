import { formatDuration, parseColor, parseDuration, presenceRule } from './presence'
import type { DotRule } from './presence'

const hidden = 'Hidden'

function readStyle(key: string, fallback: string): string {
  const value = localStorage.getItem(key)
  return value && (value === hidden || parseColor(value) !== null) ? value : fallback
}

function loadRules(): DotRule[] {
  const stored = localStorage.getItem('offline-rules')
  if (stored !== null) {
    try {
      const saved: unknown = JSON.parse(stored)
      if (Array.isArray(saved)) {
        return saved.filter(rule => rule && Number.isSafeInteger(rule.seconds) && rule.seconds > 0 && rule.seconds % 60 === 0
          && typeof rule.style === 'string' && (rule.style === hidden || parseColor(rule.style) !== null))
          .sort((a, b) => a.seconds - b.seconds)
      }
    } catch {}
  }
  return [
    { seconds: 20 * 60, style: readStyle('recent', '#FFC107') },
    { seconds: 60 * 60, style: readStyle('hour', '#F44336') },
  ]
}

let onlineStyle = readStyle('online', '#2196F3')
let olderStyle = readStyle('older', hidden)
let rules = loadRules()
let showListDots = localStorage.getItem('list-dots') !== 'false'
let showGroupDots = localStorage.getItem('group-dots') === 'true'

const cls = inu.jvm.cls
const Theme = cls('org.telegram.ui.ActionBar.Theme')
const Connections = cls('org.telegram.tgnet.ConnectionsManager')
const Messages = cls('org.telegram.messenger.MessagesController')
const SharedConfig = cls('org.telegram.messenger.SharedConfig')
const Locale = cls('org.telegram.messenger.LocaleController')
const Online = cls('org.telegram.tgnet.TLRPC$TL_userStatusOnline')
const Offline = cls('org.telegram.tgnet.TLRPC$TL_userStatusOffline')
const Paint = cls('android.graphics.Paint')
const paint = Paint.getDeclaredConstructor('(I)V').newInstance(1)
const AndroidUtilities = cls('org.telegram.messenger.AndroidUtilities')
const dp = (n: number): number => AndroidUtilities.callStatic('dp(F)I', n)
const refreshTimes = new (cls('java.util.WeakHashMap'))()
const Clock = cls('android.os.SystemClock')

function refresh(view: JavaObject) {
  if (!view.call('isShown')) return
  const now = Clock.callStatic('uptimeMillis()J') as number
  const scheduled = refreshTimes.call('get', view)
  if (scheduled !== null && Number(scheduled) > now) return
  const delay = 5000
  refreshTimes.call('put', view, String(now + delay))
  view.call('postInvalidateDelayed(J)V', delay)
}

let onlineSetting: JavaObject | undefined
try {
  onlineSetting = cls('desu.inugram.InuConfig').getStaticField('SHOW_ONLINE_INDICATOR')
}
catch {
}

function color(view: JavaObject, user: JavaObject | null, account: number): number {
  if (!user || user.getField('self') || user.getField('bot') || user.getField('deleted')) return 0
  if (onlineSetting?.call('getValue') === false) return 0
  const status = user.getField('status')
  if (!status) return 0
  const now = Connections.callStatic('getInstance', account).call('getCurrentTime')
  const match = presenceRule(Online.isInstance(status), Offline.isInstance(status), status.getField('expires'), now, rules)
  if (match === null) return 0
  if (match !== 'older') refresh(view)
  return parseColor(match === 'online' ? onlineStyle : match === 'older' ? olderStyle : match.style) ?? 0
}

function draw(canvas: JavaObject, x: number, y: number, outer: number, inner: number,
  color: number, backgroundKey = Theme.getStaticField('key_windowBackgroundWhite'), provider: JavaObject | null = null, alpha = 255) {
  paint.call('setColor', Theme.callStatic('getColor(ILorg/telegram/ui/ActionBar/Theme$ResourcesProvider;)I', backgroundKey, provider))
  paint.call('setAlpha', alpha)
  canvas.call('drawCircle(FFFLandroid/graphics/Paint;)V', x, y, dp(outer), paint)
  paint.call('setColor', color)
  paint.call('setAlpha', alpha)
  canvas.call('drawCircle(FFFLandroid/graphics/Paint;)V', x, y, dp(inner), paint)
}

function afterCell(name: string, method: string, callback: (cell: JavaObject, canvas: JavaObject, child: JavaObject | null) => void) {
  inu.xposed.hookMethod(cls('org.telegram.ui.Cells.' + name).getDeclaredMethod(method), {
    after(ctx) {
      if (showListDots && ctx.thisObject && !ctx.throwable) {
        callback(ctx.thisObject, ctx.args[0], ctx.args.length > 1 ? ctx.args[1] : null)
      }
    },
  })
}

afterCell('DialogCell', 'onDraw(Landroid/graphics/Canvas;)V', (cell, canvas) => {
  const user = cell.getField('user')
  const story = cell.getField('storyParams')
  if (!user || !cell.getField('isDialogCell') || cell.getField('currentDialogFolderId') !== 0
    || !cell.getField('visibleOnScreen') || cell.getField('showTtl') || cell.getField('ttlProgress') > 0
    || cell.getField('premiumBlocked') || story.getField('drawnLive') || Messages.callStatic('isSupportUser', user)) return
  const avatar = cell.getField('avatarImage')
  if (!avatar.call('getVisible')) return
  const dot = color(cell, user, cell.getField('currentAccount'))
  if (!dot) return
  const rect = story.getField('originalAvatarRect')
  const threeLines = cell.getField('useForceThreeLines') || SharedConfig.getStaticField('useThreeLinesLayout')
  const inset = dp(threeLines ? 10 : 6)
  const x = Locale.getStaticField('isRTL') ? rect.getField('left') + inset : rect.getField('right') - inset
  draw(canvas, Math.trunc(x), Math.trunc(rect.getField('bottom') - dp(threeLines ? 6 : 8)), 7, 5,
    dot, undefined, cell.getField('resourcesProvider'))
})

const drawChild = 'drawChild(Landroid/graphics/Canvas;Landroid/view/View;J)Z'
afterCell('HintDialogCell', drawChild, (cell, canvas, child) => {
  if (!child?.call('equals', cell.getField('imageView')) || cell.getField('premiumBlocked')) return
  const dot = color(cell, cell.getField('currentUser'), cell.getField('currentAccount'))
  if (dot) draw(canvas, dp(59), dp(53), 7, 5, dot, cell.getField('backgroundColorKey'))
})

afterCell('ShareDialogCell', drawChild, (cell, canvas, child) => {
  if (!child?.call('equals', cell.getField('imageView')) || cell.getField('premiumBlocked') || cell.getField('starsPriceBlocked') > 0) return
  const dot = color(cell, cell.getField('user'), cell.getField('currentAccount'))
  if (dot) draw(canvas, child.call('getRight') - dp(10), child.call('getBottom') - dp(6), 7, 5,
    dot, undefined, cell.getField('resourcesProvider'))
})

const ChatActivity = cls('org.telegram.ui.ChatActivity')
const ChatMessageCell = cls('org.telegram.ui.Cells.ChatMessageCell')
const ChatActionCell = cls('org.telegram.ui.Cells.ChatActionCell')
let listHookInstalled = false
let active: { avatar: JavaObject, color: number, background: number } | undefined

inu.xposed.hookMethod(ChatActivity.getDeclaredMethod('createView(Landroid/content/Context;)Landroid/view/View;'), {
  after(ctx) {
    if (listHookInstalled || ctx.throwable) return
    const list = ctx.thisObject?.call('getChatListView')
    const listClass: JavaClass | undefined = list?.call('getClass')
    if (!listClass) return
    inu.xposed.hookMethod(listClass.getDeclaredMethod(drawChild), {
      before(childCtx) {
        active = undefined
        if (!showGroupDots || !childCtx.thisObject) return
        const child = childCtx.args[1]
        const messageCell = ChatMessageCell.isInstance(child)
        if (!messageCell && !ChatActionCell.isInstance(child)) return
        const avatar = child.call('getAvatarImage')
        const message = child.call('getMessageObject')
        const sender = message?.call('getFromChatId')
        if (!avatar || sender == null || sender <= 0 || message.call('getDialogId()J') >= 0) return
        const account = message.getField('currentAccount')
        const user = Messages.callStatic('getInstance', account).call('getUser(Ljava/lang/Long;)Lorg/telegram/tgnet/TLRPC$User;', sender)
        const dot = color(childCtx.thisObject, user, account)
        if (dot) active = {
          avatar,
          color: dot,
          background: Theme.getStaticField(messageCell ? 'key_chat_inBubble' : 'key_windowBackgroundWhite'),
        }
      },
      after() {
        active = undefined
      },
    })
    listHookInstalled = true
  },
})

inu.xposed.hookMethod(cls('org.telegram.messenger.ImageReceiver').getDeclaredMethod('draw(Landroid/graphics/Canvas;)Z'), {
  after(ctx) {
    if (ctx.throwable || !active || !ctx.thisObject?.call('equals', active.avatar) || !active.avatar.call('getVisible')) return
    const { avatar, color, background } = active
    const alpha = Math.floor(avatar.call('getAlpha') * 255)
    draw(ctx.args[0], avatar.call('getImageX2') - dp(3), avatar.call('getImageY2') - dp(3), 6, 4.5,
      color, background, null, alpha)
  },
})

function saveRules(next: DotRule[]) {
  rules = next.sort((a, b) => a.seconds - b.seconds)
  localStorage.setItem('offline-rules', JSON.stringify(rules))
}

async function chooseStyle(title: string, value: string): Promise<string | null> {
  const input = await inu.ui.prompt({ title, value, hint: '#RRGGBB or hide', selectAll: true })
  if (input === null) return null
  const style = input.trim()
  if (style.toLowerCase() === 'hide' || style === hidden) return hidden
  const color = parseColor(style)
  if (color !== null) return `#${(color & 0xFFFFFF).toString(16).padStart(6, '0').toUpperCase()}`
  inu.ui.toast('Enter a color like #2196F3, or type hide.')
  return null
}

async function chooseDuration(current?: number): Promise<number | null> {
  const input = await inu.ui.prompt({
    title: 'Last seen within',
    hint: 'For example, 30m, 2h or 7d',
    value: current === undefined ? '' : formatDuration(current),
    selectAll: true,
  })
  if (input === null) return null
  const seconds = parseDuration(input)
  if (seconds === null) {
    inu.ui.toast('Enter a positive duration in minutes, hours or days.')
    return null
  }
  if (seconds !== current && rules.some(rule => rule.seconds === seconds)) {
    inu.ui.toast('A rule already uses that duration.')
    return null
  }
  return seconds
}

const settings = inu.ui.settingsPage({
  title: 'Colored online dots',
  items: () => [
    inu.ui.header('Placement'),
    inu.ui.check({
      id: 'list-dots',
      text: 'Show in chat lists',
      subtitle: 'Includes suggested chats and the share sheet.',
      checked: showListDots,
      onChange(value) {
        showListDots = value
        localStorage.setItem('list-dots', String(value))
      },
    }),
    inu.ui.check({
      id: 'group-dots',
      text: 'Show in group chats',
      subtitle: 'Add dots to sender avatars.',
      checked: showGroupDots,
      onChange(value) {
        showGroupDots = value
        localStorage.setItem('group-dots', String(value))
      },
    }),
    inu.ui.header('When to show a dot'),
    inu.ui.button({
      id: 'online',
      text: 'Online',
      value: onlineStyle,
      async onClick() {
        const style = await chooseStyle('Online', onlineStyle)
        if (style === null) return
        onlineStyle = style
        localStorage.setItem('online', style)
        settings.invalidate()
      },
    }),
    ...rules.map((rule, index) => {
      const end = formatDuration(rule.seconds)
      const title = index === 0 ? `Within ${end}` : `${formatDuration(rules[index - 1].seconds)}–${end}`
      return inu.ui.button({
        id: `rule-${rule.seconds}`,
        text: title,
        value: rule.style,
        onClick(anchor) {
          anchor.openMenu([
            { text: 'Change color', async onClick() {
              const style = await chooseStyle(title, rule.style)
              if (style === null) return
              saveRules(rules.map(item => item === rule ? { ...item, style } : item))
              settings.invalidate()
            } },
            { text: 'Change time', async onClick() {
              const seconds = await chooseDuration(rule.seconds)
              if (seconds === null) return
              saveRules(rules.map(item => item === rule ? { ...item, seconds } : item))
              settings.invalidate()
            } },
            { text: 'Remove rule', onClick() {
              saveRules(rules.filter(item => item !== rule))
              settings.invalidate()
            } },
          ])
        },
      })
    }),
    inu.ui.button({
      id: 'older',
      text: rules.length ? `Older than ${formatDuration(rules[rules.length - 1].seconds)}` : 'Any last seen time',
      value: olderStyle,
      async onClick() {
        const style = await chooseStyle('Older last seen', olderStyle)
        if (style === null) return
        olderStyle = style
        localStorage.setItem('older', style)
        settings.invalidate()
      },
    }),
    inu.ui.button({
      id: 'add-rule',
      text: 'Add time rule',
      async onClick() {
        const seconds = await chooseDuration()
        if (seconds === null) return
        const style = await chooseStyle('Dot color', '#38A169')
        if (style === null) return
        saveRules([...rules, { seconds, style }])
        settings.invalidate()
      },
    }),
  ],
})
inu.registerSettings(settings)
