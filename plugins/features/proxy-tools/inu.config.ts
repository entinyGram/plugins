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
        version: '1.1.0',
        description: 'Proxy sheet and message actions, subscriptions, HTTP(S), VPN pause and checks',
        grants: ['unsafe.jvm', 'unsafe.xposed', 'account.read(messages)', 'clipboard.write', 'clipboard.read', 'fs'],
        extra: { 'entiny-tags': 'privacy' },
      },
    },
  },
})
