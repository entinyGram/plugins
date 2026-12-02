import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'presence-dots': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.presence-dots',
        name: 'Colored online dots',
        author: 'entinyGram',
        version: '1.0.0',
        description: 'Shows customizable avatar dots based on online status and last-seen time.',
        icon: 'tg://addstickers?set=entinyGramPlugins&idx=0',
        grants: ['unsafe.jvm', 'unsafe.xposed'],
        extra: { 'entiny-tags': 'chat ui' },
      },
    },
  },
})
