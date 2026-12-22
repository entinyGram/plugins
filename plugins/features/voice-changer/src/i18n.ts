type Lang = 'fa' | 'uk' | 'ru' | 'en'

function appLang(): Lang {
  try {
    const LocaleController = inu.jvm.cls('org.telegram.messenger.LocaleController')
    const short = String(LocaleController.callStatic('getInstance').call('getCurrentLocaleInfo').getField('shortName')).toLowerCase()
    if (short.startsWith('fa')) return 'fa'
    if (short.startsWith('uk')) return 'uk'
    if (short.startsWith('ru')) return 'ru'
  } catch {}
  return 'en'
}

const STRINGS = {
  title: { en: 'Voice changer', uk: 'Зміна голосу', ru: 'Смена голоса', fa: 'تغییردهندهٔ صدا' },
  off: { en: 'Off', uk: 'Вимкнено', ru: 'Выключено', fa: 'خاموش' },
  deep: { en: 'Deep', uk: 'Низький', ru: 'Низкий', fa: 'بم' },
  high: { en: 'High', uk: 'Високий', ru: 'Высокий', fa: 'زیر' },
  girl: { en: 'Girl', uk: 'Дівчина', ru: 'Девушка', fa: 'دخترانه' },
  robot: { en: 'Robot', uk: 'Робот', ru: 'Робот', fa: 'ربات' },
  child: { en: 'Child', uk: 'Дитина', ru: 'Ребёнок', fa: 'بچگانه' },
  woman: { en: 'Elderly woman', uk: 'Літня жінка', ru: 'Пожилая женщина', fa: 'پیرزن' },
  man: { en: 'Elderly man', uk: 'Літній чоловік', ru: 'Пожилой мужчина', fa: 'پیرمرد' },
  male: { en: 'Male', uk: 'Чоловічий', ru: 'Мужской', fa: 'مردانه' },
  ghost: { en: 'Ghost', uk: 'Привид', ru: 'Призрак', fa: 'روح' },
  chipmunk: { en: 'Chipmunk', uk: 'Бурундук', ru: 'Бурундук', fa: 'سنجابی' },
  alien: { en: 'Alien', uk: 'Прибулець', ru: 'Пришелец', fa: 'فضایی' },
  monster: { en: 'Monster', uk: 'Монстр', ru: 'Монстр', fa: 'هیولایی' },
  custom: { en: 'Custom', uk: 'Власний', ru: 'Свой', fa: 'سفارشی' },
  voice: { en: 'Voice messages', uk: 'Голосові повідомлення', ru: 'Голосовые сообщения', fa: 'پیام صوتی' },
  round: { en: 'Round videos', uk: 'Відеоповідомлення', ru: 'Видеосообщения', fa: 'ویدئوی گرد' },
  calls: { en: 'Calls', uk: 'Дзвінки', ru: 'Звонки', fa: 'تماس' },
  intensity: { en: 'Intensity', uk: 'Інтенсивність', ru: 'Интенсивность', fa: 'شدت افکت' },
  pitch: { en: 'Pitch change', uk: 'Зміна висоти', ru: 'Изменение высоты', fa: 'تغییر زیر و بمی' },
  resonance: { en: 'Resonance', uk: 'Резонанс', ru: 'Резонанс', fa: 'فرکانس تشدید' },
  echo: { en: 'Echo', uk: 'Відлуння', ru: 'Эхо', fa: 'پژواک' },
  preview: { en: 'Play synthetic sample', uk: 'Відтворити синтезований зразок', ru: 'Воспроизвести синтезированный образец', fa: 'پخش نمونهٔ مصنوعی' },
  failed: { en: 'Preview unavailable', uk: 'Попереднє прослуховування недоступне', ru: 'Прослушивание недоступно', fa: 'پخش نمونه ممکن نیست' },
  hookError: { en: 'Cannot enable voice effects', uk: 'Не вдалося ввімкнути ефекти', ru: 'Не удалось включить эффекты', fa: 'فعال‌سازی افکت‌ها ممکن نیست' },
  apply: { en: 'Apply', uk: 'Застосувати', ru: 'Применить', fa: 'اعمال' },
  saved: { en: 'Saved', uk: 'Збережено', ru: 'Сохранено', fa: 'ذخیره شد' },
} as const

export type StringKey = keyof typeof STRINGS

export function t(key: StringKey): string {
  return STRINGS[key][appLang()]
}
