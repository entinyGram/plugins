import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../../../../release/entinyGram-Chat-backups-1.0.0.inu.js', import.meta.url), 'utf8')
for (const sdk of [NaN, 25.5, 23, 25, 26, 28, 33, 37]) {
  test(`launcher API ${sdk}`, () => {
    const pages: string[] = []
    const errors: string[] = []
    const dex: string[] = []
    let actions: { onClick(): void }[] = []
    const inu = {
      registerSettings(page: any) { actions = page.items().slice(0, 3) },
      ui: {
        settingsPage: (x: unknown) => x, button: (x: unknown) => x, separator: () => null,
        toast: (s: string) => errors.push(s), openPage: (x: any) => pages.push(x.mode),
      },
      jvm: {
        cls(name: string) {
          if (name === 'eg.backup.BackupScreen') return class { constructor(public mode: string) {} }
          return { getStaticField: () => sdk }
        },
        loadDex(bytes: Uint8Array) { dex.push(Buffer.from(bytes).subarray(0, 4).toString()) },
      },
    }
    runInNewContext(source, { inu, atob })
    expect(actions.length).toBe(3)
    for (const action of actions) action.onClick()
    const unsupported = !Number.isInteger(sdk) || sdk < 26
    expect(dex).toEqual(unsupported ? [] : ['dex\n'])
    expect(pages).toEqual(unsupported ? [] : ['create', 'import', 'archive'])
    expect(errors.length).toBe(unsupported ? 3 : 0)
  })
}
