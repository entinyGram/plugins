import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'blocked-avatars': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.blocked-avatars',
        name: 'Blocked avatars',
        author: 'entinyGram',
        version: '1.2.0',
        description: 'Mark blocked users and review optional, account-specific block signals.',
        icon: 'tg://addstickers?set=entinyGramPlugins&idx=11',
        grants: ['unsafe.jvm', 'unsafe.xposed', 'interceptRpc(users.getFullUser)', 'interceptRpc(messages.sendMessage)', 'interceptUpdate(updateReadHistoryOutbox)', 'clipboard.write', 'fetch', 'fs(10mb)'],
        extra: { 'entiny-tags': 'chat ui' },
      },
    },
  },
})
