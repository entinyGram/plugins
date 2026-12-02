import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'blocked-avatars': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.blocked-avatars',
        name: 'Blocked avatars',
        author: 'entinyGram',
        version: '1.0.0',
        description: 'Replaces blocked users’ avatars with an emoji of your choice.',
        icon: 'tg://addstickers?set=entinyGramPlugins&idx=11',
        grants: ['unsafe.jvm', 'unsafe.xposed'],
        extra: { 'entiny-tags': 'chat ui' },
      },
    },
  },
})
