import { expect, test } from 'bun:test'

test('opt-in, draft cancellation, per-account rules, logout and disable', async () => {
  let slot = 0
  const accounts = [0, 1].map(id => ({ id, userId: 100 + id, isCurrent: () => slot === id }))
  let action: any
  let settings: any
  let page: any
  let logout: any
  let changed: any
  let prompt = '۲۳:۰۰-۰۶:۰۰'
  const identity = (item: any) => item
  Object.assign(globalThis, {
    localStorage: { getItem() {}, setItem() {}, clear() {}, removeItem() {} },
    inu: {
      jvm: { cls: () => ({}) }, icons: { common: identity },
      android: { addNotificationCenterDelegate: (obj: any) => { logout = obj.appDidLogout } },
      account: (id: number) => accounts[id], accounts: () => accounts,
      ui: {
        settingsPage: (p: any) => ({ ...p, invalidate() {} }),
        check: identity, button: identity, header: identity, separator: identity,
        openPage: (p: any) => { page = p }, toast() {}, prompt: async () => prompt,
      },
      registerMessageAction: (a: any) => { action = a },
      registerSettings: (s: any) => { settings = s },
      onAccountsChanged: (fn: any) => { changed = fn }, onUnload() {},
    },
  })
  await import('../src/index')
  const message = { id: 2, mediaType: 'document', dialogId: 123, media: { _: 'messageMediaDocument' }, document: { _: 'document', id: '32' } }
  const ctx = { account: accounts[0], messages: [message, message] }
  const item = (id: string, p = settings) => p.items().find((i: any) => i.id === id)
  expect(action.visible(ctx)).toBe(false)
  item('enabled').onChange(true)
  expect(action.visible(ctx)).toBe(true)
  action.callback(ctx)
  item('wifi', page).onChange(false)
  await item('hours', page).onClick()
  expect(item('hours', page).value).toBe('23:00-06:00')
  prompt = 'invalid'
  await item('hours', page).onClick()
  expect(item('hours', page).value).toBe('23:00-06:00')
  page.onClose()
  expect(item('wifi').checked).toBe(true)
  expect(item('hours').value).toBe('Any time')
  action.callback(ctx)
  item('pause', page).onChange(true)
  expect(item('add', page).text).toBe('Add to queue (1)')
  item('add', page).onClick()
  expect(item('add', page)).toBeUndefined()
  expect(settings.items()).toContain('Pending 1')
  slot = 1
  changed()
  expect(item('pause').checked).toBe(false)
  expect(page.items()).toEqual([])
  slot = 0
  changed()
  expect(item('pause').checked).toBe(true)
  logout(0)
  expect(settings.items()).toContain('Pending 0')
  expect(page.items()).toEqual([])
  item('enabled').onChange(false)
  expect(action.visible(ctx)).toBe(false)
})
