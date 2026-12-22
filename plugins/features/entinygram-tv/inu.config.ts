import { execFileSync } from 'node:child_process'
import { defineConfig } from '@inugram/cli'

execFileSync('bash', ['build-native.sh'], { stdio: 'inherit' })

export default defineConfig({
  plugins: {
    'entinygram-tv': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.tv',
        name: 'entinyGram TV',
        author: 'Graveyard9988',
        version: '1.0.0',
        description: 'Watch your own HLS channels with quality controls, captions, favorites and picture-in-picture',
        grants: ['unsafe.jvm', 'fs'],
        extra: { 'entiny-tags': 'media' },
      },
    },
  },
})
