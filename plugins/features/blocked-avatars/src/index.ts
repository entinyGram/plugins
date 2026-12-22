import { picture, pictureControls } from './picture'
import { controls, flagged, track } from './tracker'

let advanced = localStorage.getItem('advanced') === 'true'
const owners = new Map<number, number>()
function updateAccounts(accounts: inu.Account[]) {
  owners.clear()
  for (const account of accounts) owners.set(account.id, account.userId)
}
updateAccounts(inu.accounts())
inu.onAccountsChanged(updateAccounts)

const cls = inu.jvm.cls
const Avatar = cls('org.telegram.ui.Components.AvatarDrawable')
const Receiver = cls('org.telegram.messenger.ImageReceiver')
const User = cls('org.telegram.tgnet.TLRPC$User')
const Users = cls('org.telegram.messenger.UserObject')
const Accounts = cls('org.telegram.messenger.UserConfig')
const Messages = cls('org.telegram.messenger.MessagesController')
const Emoji = cls('org.telegram.messenger.Emoji')
const matches = new (cls('java.util.WeakHashMap'))()
const Color = cls('android.graphics.Color')
const AndroidUtilities = cls('org.telegram.messenger.AndroidUtilities')
const paint = cls('android.graphics.Paint').getDeclaredConstructor('(I)V').newInstance(1)
const dp = (n: number): number => AndroidUtilities.callStatic('dp(F)I', n)

const userType = 'Lorg/telegram/tgnet/TLRPC$User;'
const drawableType = 'Landroid/graphics/drawable/Drawable;'
const emojiDrawable = (value: string): JavaObject | null => Emoji.callStatic('getEmojiDrawable', value)

let showBlocked = localStorage.getItem('blocked') === 'true'
let showBlockedMe = localStorage.getItem('blocked-me') === 'true'
track(advanced && showBlockedMe)
let emoji = localStorage.getItem('emoji') ?? '🤡'
if (!emojiDrawable(emoji)) emoji = '🤡'
let style: 'emoji' | 'dot' = localStorage.getItem('style') === 'dot' ? 'dot' : 'emoji'

function isBlocked(account: number, id: number): boolean {
  return id > 0 && Messages.callStatic('getInstance', account)
    .getField('blockePeers').call('indexOfKey(J)I', id) >= 0
}

function likelyBlockedMe(user: JavaObject): boolean {
  return !user.getField('self') && !user.getField('bot') && !user.getField('support')
    && !user.getField('min') && user.getField('status') === null && user.getField('photo') === null
    && !user.getField('apply_min_photo') && !user.getField('stories_unavailable')
}

function matchUser(account: number, id: number, user?: JavaObject): 'blocked' | 'blocked-me' | null {
  if (id <= 0 || (user && Users.callStatic('isDeleted', user))) return null
  if ((showBlocked || (advanced && showBlockedMe)) && isBlocked(account, id)) return showBlocked ? 'blocked' : null
  if (advanced && showBlockedMe && user) {
    const owner = owners.get(account)
    return owner && flagged(owner, Number(id)) ? 'blocked-me' : null
  }
  if (showBlockedMe && user && likelyBlockedMe(user)) return 'blocked-me'
  return null
}

function mark(avatar: JavaObject, account: number, id: number, user?: JavaObject) {
  matches.call('remove', avatar)
  const match = matchUser(account, id, user)
  if (match) matches.call('put', avatar, match)
}

const draw = Avatar.getDeclaredMethod('draw(Landroid/graphics/Canvas;)V')
inu.xposed.hookMethod(draw, {
  before(ctx) {
    const avatar = ctx.thisObject
    if (!avatar || style !== 'emoji' || (!showBlocked && !showBlockedMe)) return
    const match = matches.call('get', avatar)
    if (!(match === 'blocked' ? showBlocked : match === 'blocked-me' && showBlockedMe)) return
    if (avatar.getField('avatarType') !== 0 || avatar.getField('customIconDrawable') || avatar.getField('drawDeleted')) return
    const icon = picture() ?? emojiDrawable(emoji)
    if (!icon) return

    const bounds = avatar.call('getBounds')
    const size = bounds.call('width')
    if (size <= 0) return
    const side = Math.trunc(size * 0.65 * (avatar.getField('isProfile') ? avatar.getField('scaleSize') : 1))
    const offset = Math.trunc((size - side) / 2)
    const left = bounds.getField('left') + offset
    const top = bounds.getField('top') + offset
    const canvas = ctx.args[0]
    const layout = avatar.getField('textLayout')
    const invalid = avatar.getField('invalidateTextLayout')
    avatar.setField('textLayout', null)
    try {
      avatar.setField('invalidateTextLayout', false)
      inu.xposed.callOriginalMethod(draw, avatar, [canvas])
    } finally {
      avatar.setField('textLayout', layout)
      avatar.setField('invalidateTextLayout', invalid)
    }

    ctx.setReturnValue(null)
    icon.call('setBounds(IIII)V', left, top, left + side, top + side)
    icon.call('setAlpha(I)V', avatar.getField('alpha'))
    icon.call('draw(Landroid/graphics/Canvas;)V', canvas)
  },
})

inu.xposed.hookMethod(Avatar.getDeclaredMethod('setInfo(JLjava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Integer;Lorg/telegram/messenger/MessagesController$PeerColor;Z)V'), {
  after(ctx) {
    if (ctx.thisObject && !ctx.throwable) mark(ctx.thisObject, Accounts.getStaticField('selectedAccount'), ctx.args[0])
  },
})

inu.xposed.hookMethod(Avatar.getDeclaredMethod(`setInfo(I${userType})V`), {
  after(ctx) {
    const user = ctx.args[1]
    if (ctx.thisObject && !ctx.throwable && user) mark(ctx.thisObject, ctx.args[0], user.getField('id'), user)
  },
})

inu.xposed.hookAllConstructors(Avatar, {
  after(ctx) {
    const user = ctx.args[0]
    if (ctx.thisObject && !ctx.throwable && ctx.args.length === 2 && User.isInstance(user)) {
      mark(ctx.thisObject, Accounts.getStaticField('selectedAccount'), user.getField('id'), user)
    }
  },
})

for (const method of ['setInfo(J)V', 'setText(Ljava/lang/String;)V']) {
  inu.xposed.hookMethod(Avatar.getDeclaredMethod(method), {
    after(ctx) {
      if (ctx.thisObject) matches.call('remove', ctx.thisObject)
    },
  })
}

inu.xposed.hookMethod(Receiver.getDeclaredMethod(`setForUserOrChat(Lorg/telegram/tgnet/TLObject;${drawableType}Ljava/lang/Object;ZIZ)V`), {
  before(ctx) {
    const receiver = ctx.thisObject
    const user = ctx.args[0]
    const avatar = ctx.args[1]
    if (!receiver || !User.isInstance(user) || !Avatar.isInstance(avatar)) return
    mark(avatar, receiver.getField('currentAccount'), user.getField('id'), user)
    if (style !== 'emoji' || !matches.call('get', avatar)) return
    receiver.call(`setImage(Lorg/telegram/messenger/ImageLocation;Ljava/lang/String;${drawableType}Ljava/lang/String;Ljava/lang/Object;I)V`,
      null, null, avatar, null, ctx.args[2], 0)
    ctx.setReturnValue(null)
  },
})

function drawDot(receiver: JavaObject, canvas: JavaObject) {
  const user = receiver.call('getParentObject')
  if (!matchUser(receiver.getField('currentAccount'), user.getField('id'), user)) return
  const size = receiver.call('getImageWidth') as number
  // a larger user image is a photo opened to full width, not an avatar
  if (!receiver.call('getVisible') || size <= 0 || size > dp(150)) return
  const alpha = Math.floor((receiver.call('getAlpha') as number) * 255)
  const x = (receiver.call('getImageX2') as number) - size * 0.15
  const y = (receiver.call('getImageY2') as number) - size * 0.15
  const radius = size * 0.13
  paint.call('setColor', Color.getStaticField('WHITE'))
  paint.call('setAlpha', alpha)
  canvas.call('drawCircle(FFFLandroid/graphics/Paint;)V', x, y, radius + dp(1.5), paint)
  paint.call('setColor', Color.getStaticField('BLACK'))
  paint.call('setAlpha', alpha)
  canvas.call('drawCircle(FFFLandroid/graphics/Paint;)V', x, y, radius, paint)
}

const UserType: any = User
let dotHook: Disposer | undefined

function syncDotHook() {
  const needed = style === 'dot' && (showBlocked || showBlockedMe)
  if (needed && !dotHook) {
    dotHook = inu.xposed.hookMethod(Receiver.getDeclaredMethod('draw(Landroid/graphics/Canvas;)Z'), {
      // runs in java, so stickers and media never reach js
      filter: inu.jvm.routine(function () {
        return (this as any).getParentObject() instanceof UserType
      }),
      after(ctx) {
        if (ctx.thisObject && !ctx.throwable) drawDot(ctx.thisObject, ctx.args[0])
      },
    })
  } else if (!needed && dotHook) {
    dotHook()
    dotHook = undefined
  }
}

syncDotHook()

const page = inu.ui.settingsPage({
  title: 'Blocked avatars',
  items: () => [
    inu.ui.check({
      id: 'blocked',
      text: 'Users I blocked',
      checked: showBlocked,
      onChange(value) {
        showBlocked = value
        localStorage.setItem('blocked', String(value))
        syncDotHook()
      },
    }),
    inu.ui.check({
      id: 'blocked-me',
      text: 'Users who may have blocked me',
      subtitle: 'A missing photo and last seen can also be caused by privacy settings.',
      checked: showBlockedMe,
      onChange(value) {
        showBlockedMe = value
        track(advanced && showBlockedMe)
        page.invalidate()
        localStorage.setItem('blocked-me', String(value))
        syncDotHook()
      },
    }),
    inu.ui.check({
      id: 'advanced',
      text: 'Use observation history',
      subtitle: 'When reverse marking is on, store profile signals and outgoing/read activity locally. No message text. Requires two profile observations.',
      checked: advanced,
      onChange(value) {
        advanced = value
        localStorage.setItem('advanced', String(value))
        track(advanced && showBlockedMe)
        page.invalidate()
      },
    }),
    inu.ui.button({
      id: 'style',
      text: 'Mark style',
      value: style === 'dot' ? 'Black dot' : 'Emoji',
      onClick(anchor) {
        const choose = (next: 'emoji' | 'dot') => {
          style = next
          localStorage.setItem('style', next)
          syncDotHook()
          page.invalidate()
        }
        anchor.openMenu([
          { text: 'Emoji instead of the avatar', onClick: () => choose('emoji') },
          { text: 'Black dot on the avatar', onClick: () => choose('dot') },
        ])
      },
    }),
    inu.ui.button({
      id: 'emoji',
      text: 'Avatar emoji',
      value: emoji,
      async onClick() {
        const input = await inu.ui.prompt({ title: 'Avatar emoji', hint: 'Enter or paste one emoji', value: emoji, selectAll: true })
        if (input === null) return
        const value = input.trim()
        if (!emojiDrawable(value)) {
          inu.ui.toast('Enter one standard emoji.')
          return
        }
        emoji = value
        localStorage.setItem('emoji', emoji)
        page.invalidate()
      },
    }),
    ...(style === 'emoji' ? pictureControls(() => page.invalidate()) : []),
    ...controls(() => page.invalidate()),
    inu.ui.separator('Reopen chats or profiles to refresh avatars after changing these settings.'),
  ],
})

inu.registerSettings(page)
