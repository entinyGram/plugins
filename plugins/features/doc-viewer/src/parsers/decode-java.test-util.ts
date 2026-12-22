// Bun 1.3.13 lacks some legacy encodings supported by java.lang.String.
// Delegate only unsupported labels to Node's ICU decoder in JVM mocks.
export function decodeJava(bytes: Uint8Array, charset: string) {
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    const result = Bun.spawnSync(['node', '-e',
      "process.stdout.write(new TextDecoder(process.argv[1]).decode(require('node:fs').readFileSync(0)))",
      '--', charset], { stdin: bytes })
    if (result.exitCode !== 0) throw error
    return result.stdout.toString()
  }
}
