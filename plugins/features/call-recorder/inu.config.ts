import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'call-recorder': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.call-recorder',
        name: 'Call recorder',
        author: 'Graveyard9988',
        version: '0.1.0',
        description: 'Record call audio with consent, listen locally and export WAV files',
        grants: ['unsafe.jvm', 'unsafe.xposed', 'fs', 'account.write(send)'],
        extra: { 'entiny-tags': 'calls' },
      },
    },
  },
})
