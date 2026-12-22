import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'no-via-bot': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.no-via-bot',
        name: 'No Via Bot',
        author: 'Graveyard9988',
        version: '1.0.0',
        description: {
          en: 'Hide inline bot attribution in chat bubbles locally',
          fa: 'پنهان کردن نام ربات اینلاین در پیام‌ها فقط در این دستگاه',
          ru: 'Скрывает подпись инлайн-бота в сообщениях на этом устройстве',
          uk: 'Приховує підпис інлайн-бота в повідомленнях на цьому пристрої',
        },
        icon: 'inu://bot',
        grants: ['unsafe.jvm', 'unsafe.xposed'],
        extra: { 'entiny-tags': 'chat ui' },
      },
    },
  },
})
