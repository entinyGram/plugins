import encoded from './dex.js'

let loaded = false
let locale = 'en'
try {
  const language = inu.jvm.cls('org.telegram.messenger.LocaleController').callStatic('getInstance')
    .call('getCurrentLocaleInfo').getField('shortName')
  locale = String(language).toLowerCase().split(/[-_]/)[0] || 'en'
} catch {}

function tr(en: string, fa: string, ru: string, uk: string) {
  return locale === 'fa' ? fa : locale === 'ru' ? ru : locale === 'uk' ? uk : en
}

function open(mode: string) {
  try {
    const sdk = Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT'))
    if (!Number.isInteger(sdk) || sdk < 26) {
      inu.ui.toast(tr('Android 8 or later required', 'نیاز به اندروید ۸ یا جدیدتر', 'Требуется Android 8 или новее', 'Потрібен Android 8 або новіший'))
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
    inu.ui.openPage(new Screen(mode, locale))
  } catch {
    inu.ui.toast(tr('Cannot open backups on this build', 'امکان باز کردن بکاپ در این نسخه وجود ندارد', 'Не удалось открыть копии в этой сборке', 'Не вдалося відкрити копії в цій збірці'))
  }
}

inu.registerSettings(inu.ui.settingsPage({
  title: tr('Chat backups', 'بکاپ چت‌ها', 'Резервные копии чатов', 'Резервні копії чатів'),
  items: () => [
    inu.ui.button({ id: 'create', text: tr('Back up selected chats', 'بکاپ از چت‌های انتخابی', 'Создать копию выбранных чатов', 'Створити копію вибраних чатів'), onClick: () => open('create') }),
    inu.ui.button({ id: 'import', text: tr('Import backup', 'وارد کردن بکاپ', 'Импортировать копию', 'Імпортувати копію'), value: '.egchats', onClick: () => open('import') }),
    inu.ui.button({ id: 'archive', text: tr('Local archive', 'آرشیو محلی', 'Локальный архив', 'Локальний архів'), onClick: () => open('archive') }),
    inu.ui.separator(tr('Restored copies are stored unencrypted in private app storage.', 'آرشیو بازیابی‌شده بدون رمز در فضای خصوصی برنامه ذخیره می‌شود.', 'Восстановленные копии хранятся без шифрования в закрытом хранилище приложения.', 'Відновлені копії зберігаються без шифрування в приватному сховищі застосунку.')),
  ],
}))
