import { execFileSync } from 'node:child_process'
import { defineConfig } from '@inugram/cli'

execFileSync('bash', ['build-native.sh'], { stdio: 'inherit' })

export default defineConfig({
  plugins: {
    'chat-backups': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.chat-backups',
        name: 'Chat backups',
        author: 'Graveyard9988',
        version: '1.0.0',
        description: {
          en: 'Back up selected chats and import .egchats into a local archive',
          fa: 'پشتیبان‌گیری از چت‌های انتخابی و وارد کردن بکاپ به آرشیو محلی',
          ru: 'Резервные копии выбранных чатов и импорт .egchats в локальный архив',
          uk: 'Резервні копії вибраних чатів та імпорт .egchats до локального архіву',
        },
        grants: ['unsafe.jvm'],
        extra: { 'entiny-tags': 'chat privacy' },
      },
    },
  },
})
