import encoded from './dex.js'

let loaded = false
let fa = false
try {
  const language = inu.jvm.cls('org.telegram.messenger.LocaleController').callStatic('getInstance')
    .call('getCurrentLocaleInfo').getField('shortName')
  fa = String(language).startsWith('fa')
} catch {}

function open(mode: string) {
  try {
    const sdk = Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT'))
    if (!Number.isInteger(sdk) || sdk < 26) {
      inu.ui.toast(fa ? 'نیاز به اندروید ۸ یا جدیدتر' : 'Android 8 or later required')
      return
    }
    if (!loaded) {
      const raw = atob(encoded)
      const bytes = new Uint8Array(raw.length)
      for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i)
      inu.jvm.loadDex(bytes)
      loaded = true
    }
    const Screen = inu.jvm.cls('eg.backup.BackupScreen')
    inu.ui.openPage(new Screen(mode, fa))
  } catch {
    inu.ui.toast(fa ? 'امکان باز کردن بکاپ در این نسخه وجود ندارد' : 'Cannot open backups on this build')
  }
}

inu.registerSettings(inu.ui.settingsPage({
  title: fa ? 'بکاپ چت‌ها' : 'Chat backups',
  items: () => [
    inu.ui.button({ id: 'create', text: fa ? 'بکاپ از چت‌های انتخابی' : 'Back up selected chats', onClick: () => open('create') }),
    inu.ui.button({ id: 'import', text: fa ? 'وارد کردن بکاپ' : 'Import backup', value: '.egchats', onClick: () => open('import') }),
    inu.ui.button({ id: 'archive', text: fa ? 'آرشیو محلی' : 'Local archive', onClick: () => open('archive') }),
    inu.ui.separator(fa ? 'آرشیو بازیابی‌شده بدون رمز در فضای خصوصی برنامه ذخیره می‌شود.' : 'Restored copies are stored unencrypted in private app storage.'),
  ],
}))
