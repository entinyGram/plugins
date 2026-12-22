import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'download-queue': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.download-queue',
        name: 'Download queue',
        version: '1.0.0',
        author: 'Graveyard9988',
        description: {
          en: 'Queue selected files and music with Wi-Fi and local time controls.',
          fa: 'صف دانلود فایل‌ها و موسیقی انتخابی با تنظیم وای‌فای و ساعت محلی',
          ru: 'Очередь загрузки файлов и музыки по Wi-Fi и местному времени.',
          uk: 'Черга завантаження файлів і музики за Wi-Fi та місцевим часом.',
        },
        grants: ['account.read(messages)', 'unsafe.jvm', 'unsafe.notificationCenter'],
        extra: { 'entiny-tags': 'media tools' },
      },
    },
  },
})
