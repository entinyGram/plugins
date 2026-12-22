import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'voice-changer': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.voice-changer',
        name: 'Voice Changer',
        author: 'entinyGram',
        version: '1.3.0',
        description: {
          fa: 'تغییر صدا در پیام صوتی، ویدئوی گرد و تماس',
          en: 'Changes your voice in voice messages, video messages and calls',
          uk: 'Змінює ваш голос у голосових, відеоповідомленнях і дзвінках',
          ru: 'Меняет ваш голос в голосовых, видеосообщениях и звонках',
        },
        icon: 'tg://addstickers?set=entinyGramPlugins&idx=9',
        grants: ['unsafe.jvm', 'unsafe.xposed'],
        extra: { 'entiny-tags': 'media calls' },
      },
    },
  },
})
