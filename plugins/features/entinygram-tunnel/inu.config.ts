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
        version: '0.1.1',
        description: 'Verified TLS CONNECT tunnel for Telegram with optional LAN sharing',
        grants: ['unsafe.jvm', 'fs', 'clipboard.read'],
        extra: { 'entiny-tags': 'privacy' },
      },
    },
  },
})
