import { execFileSync } from 'node:child_process'
import { defineConfig } from '@inugram/cli'

execFileSync('bash', ['build-native.sh'], { stdio: 'inherit' })

export default defineConfig({
  plugins: {
    'tunnel': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.tunnel',
        name: 'entinyGram Tunnel',
        author: 'Graveyard9988',
        version: '0.4.0',
        description: 'Automatic Telegram WebSocket or manual HTTPS CONNECT tunnel',
        grants: ['unsafe.jvm', 'fs', 'clipboard.read', 'clipboard.write'],
        extra: { 'entiny-tags': 'privacy' },
      },
    },
  },
})
