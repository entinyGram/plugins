const labels = {
  title: ['Download queue', 'صف دانلود', 'Очередь загрузки', 'Черга завантаження'],
  enable: ['Enable download queue', 'فعال‌سازی صف دانلود', 'Включить очередь', 'Увімкнути чергу'],
  wifi: ['Only start on Wi-Fi or Ethernet', 'شروع فقط با وای‌فای یا اترنت', 'Начинать только по Wi-Fi или Ethernet', 'Починати лише через Wi-Fi або Ethernet'],
  pause: ['Pause new starts', 'توقف موقت دانلودهای بعدی', 'Не начинать новые загрузки', 'Не починати нові завантаження'],
  hours: ['Local start window', 'بازهٔ شروع به وقت محلی', 'Время запуска', 'Час початку'],
  any: ['Any time', 'هر ساعت', 'В любое время', 'Будь-коли'],
  format: ['Use 23:00-06:00 or leave blank', 'مانند 23:00-06:00 یا خالی بگذارید', 'Пример 23:00-06:00 или пусто', 'Приклад 23:00-06:00 або порожньо'],
  clear: ['Clear pending files', 'پاک کردن فایل‌های در انتظار', 'Очистить ожидающие', 'Очистити очікування'],
  add: ['Add to queue', 'افزودن به صف', 'Добавить в очередь', 'Додати до черги'],
  pending: ['Pending', 'در انتظار', 'Ожидают', 'Очікують'],
  failed: ['Failed', 'ناموفق', 'Ошибки', 'Помилки'],
  active: ['Downloading', 'در حال دانلود', 'Загрузка', 'Завантаження'],
  storageError: ['Queue could not be saved', 'ذخیرهٔ صف ممکن نشد', 'Не удалось сохранить очередь', 'Не вдалося зберегти чергу'],
  help: [
    'Files go to the app cache. The queue resumes when the plugin runs again. Active transfers may continue on mobile data even after clearing.',
    'فایل‌ها در حافظهٔ موقت برنامه ذخیره می‌شوند. صف با اجرای دوبارهٔ افزونه ادامه پیدا می‌کند. دانلود جاری حتی پس از پاک کردن صف ممکن است با اینترنت همراه ادامه یابد.',
    'Файлы попадают в кеш. Очередь восстановится при запуске плагина. Текущая загрузка может продолжиться по мобильной сети даже после очистки.',
    'Файли потрапляють у кеш. Черга відновиться після запуску плагіна. Поточне завантаження може тривати через мобільну мережу навіть після очищення.',
  ],
}

function language() {
  try {
    const locale = inu.jvm.cls('org.telegram.messenger.LocaleController').callStatic('getInstance')
    const code = String(locale.call('getCurrentLocaleInfo').getField('shortName')).toLowerCase().slice(0, 2)
    return Math.max(0, ['en', 'fa', 'ru', 'uk'].indexOf(code))
  } catch { return 0 }
}

const index = language()
export const t = (id: keyof typeof labels) => labels[id][index]
