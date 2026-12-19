import { defineConfig } from '@inugram/cli'

export default defineConfig({
  plugins: {
    'call-recorder': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.call-recorder',
        name: 'Call recorder',
        author: 'Graveyard9988',
        version: '0.2.8',
        description: 'Record consented calls and streams, with WAV audio and optional MP4 video',
        grants: ['unsafe.jvm', 'unsafe.xposed', 'fs(1gb)', 'account.write(send)'],
        extra: { 'entiny-tags': 'calls' },
      },
    },
  },
})
