import { execFileSync } from 'node:child_process'
import { defineConfig } from '@inugram/cli'

execFileSync('bash', ['build-native.sh'], { stdio: 'inherit' })

export default defineConfig({
  plugins: {
    'proxy-tools': {
      entry: 'src/index.ts',
      manifest: {
        id: 'entinygram.proxy-tools',
        name: 'Proxy Tools',
        author: 'Graveyard9988',
        version: '1.0.0',
        description: 'Proxy subscriptions, HTTP(S) CONNECT, VPN pause and Telegram connectivity checks',
        grants: ['unsafe.jvm', 'clipboard.read', 'fs'],
        extra: { 'entiny-tags': 'privacy' },
      },
    },
  },
})
