const cls = inu.jvm.cls
const Avatar = cls('org.telegram.ui.Components.AvatarDrawable')
const Receiver = cls('org.telegram.messenger.ImageReceiver')
const User = cls('org.telegram.tgnet.TLRPC$User')
const Users = cls('org.telegram.messenger.UserObject')
const Accounts = cls('org.telegram.messenger.UserConfig')
const Messages = cls('org.telegram.messenger.MessagesController')
const Emoji = cls('org.telegram.messenger.Emoji')
const matches = new (cls('java.util.WeakHashMap'))()

const userType = 'Lorg/telegram/tgnet/TLRPC$User;'
const drawableType = 'Landroid/graphics/drawable/Drawable;'
const emojiDrawable = (value: string): JavaObject | null => Emoji.callStatic('getEmojiDrawable', value)

let showBlocked = localStorage.getItem('blocked') === 'true'
let showBlockedMe = localStorage.getItem('blocked-me') === 'true'
let emoji = localStorage.getItem('emoji') ?? '🤡'
if (!emojiDrawable(emoji)) emoji = '🤡'

function isBlocked(account: number, id: number): boolean {
  return id > 0 && Messages.callStatic('getInstance', account)
    .getField('blockePeers').call('indexOfKey(J)I', id) >= 0
}

function likelyBlockedMe(user: JavaObject): boolean {
  return !user.getField('self') && !user.getField('bot') && !user.getField('support')
    && !user.getField('min') && user.getField('status') === null && user.getField('photo') === null
    && !user.getField('apply_min_photo') && !user.getField('stories_unavailable')
}

function mark(avatar: JavaObject, account: number, id: number, user?: JavaObject) {
  matches.call('remove', avatar)
  if (id <= 0 || (user && Users.callStatic('isDeleted', user))) return
  if (showBlocked && isBlocked(account, id)) matches.call('put', avatar, 'blocked')
  else if (showBlockedMe && user && likelyBlockedMe(user)) matches.call('put', avatar, 'blocked-me')
}

const draw = Avatar.getDeclaredMethod('draw(Landroid/graphics/Canvas;)V')
inu.xposed.hookMethod(draw, {
  before(ctx) {
    const avatar = ctx.thisObject
    if (!avatar || (!showBlocked && !showBlockedMe)) return
    const match = matches.call('get', avatar)
    if (!(match === 'blocked' ? showBlocked : match === 'blocked-me' && showBlockedMe)) return
    if (avatar.getField('avatarType') !== 0 || avatar.getField('customIconDrawable') || avatar.getField('drawDeleted')) return
    const icon = emojiDrawable(emoji)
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
    if (matches.call('get', avatar) !== 'blocked') return
    receiver.call(`setImage(Lorg/telegram/messenger/ImageLocation;Ljava/lang/String;${drawableType}Ljava/lang/String;Ljava/lang/Object;I)V`,
      null, null, avatar, null, ctx.args[2], 0)
    ctx.setReturnValue(null)
  },
})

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
      },
    }),
    inu.ui.check({
      id: 'blocked-me',
      text: 'Users who may have blocked me',
      subtitle: 'A missing photo and last seen can also be caused by privacy settings.',
      checked: showBlockedMe,
      onChange(value) {
        showBlockedMe = value
        localStorage.setItem('blocked-me', String(value))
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
    inu.ui.separator('Reopen chats or profiles to refresh avatars after changing either switch.'),
  ],
})

inu.registerSettings(page)
