const path = 'marker-image'
const maxBytes = 2 * 1024 * 1024
let image: JavaObject | undefined
let enabled = localStorage.getItem('custom-image') === 'true'

function decode(bytes: Uint8Array): JavaObject {
  if (!bytes.length || bytes.length > maxBytes) throw new Error('Invalid size')
  const factory = inu.jvm.cls('android.graphics.BitmapFactory')
  const options = new (inu.jvm.cls('android.graphics.BitmapFactory$Options'))()
  options.setField('inJustDecodeBounds', true)
  factory.callStatic('decodeByteArray', bytes, 0, bytes.length, options)
  const width = Number(options.getField('outWidth'))
  const height = Number(options.getField('outHeight'))
  if (!(width > 0 && height > 0 && width <= 4096 && height <= 4096)) throw new Error('Invalid dimensions')
  let sample = 1
  while (Math.max(width, height) / sample > 512) sample *= 2
  options.setField('inJustDecodeBounds', false)
  options.setField('inSampleSize', sample)
  const bitmap = factory.callStatic('decodeByteArray', bytes, 0, bytes.length, options)
  if (!bitmap) throw new Error('Unsupported picture')
  return inu.jvm.cls('android.graphics.drawable.BitmapDrawable')
    .getDeclaredConstructor('(Landroid/content/res/Resources;Landroid/graphics/Bitmap;)V')
    .newInstance(inu.jvm.cls('android.content.res.Resources').callStatic('getSystem'), bitmap)
}

try {
  if (inu.fs.exists(path)) image = decode(inu.fs.read(path))
} catch { enabled = false }

export function picture() {
  return enabled ? image : undefined
}

async function download() {
  const input = await inu.ui.prompt({ title: 'Image URL', hint: 'https://…' })
  if (!input) return
  const url = new URL(input.trim())
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('HTTPS required')
  const response = await fetch(url.href, { timeout: 10000, redirect: 'error' })
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Invalid response')
  return response.blob()
}

export function pictureControls(refresh: () => void) {
  async function load(remote: boolean) {
    try {
      const file = remote ? await download() : await inu.ui.pickFile({ accept: ['image/*'] })
      if (!file) return
      if (file.size > maxBytes) throw new Error('Too large')
      const bytes = new Uint8Array(await file.arrayBuffer())
      const next = decode(bytes)
      inu.fs.write(path, bytes)
      image = next
      enabled = true
      localStorage.setItem('custom-image', 'true')
      refresh()
    } catch { inu.ui.toast('Use an image up to 2 MiB and 4096 × 4096. URLs must use HTTPS without redirects.') }
  }

  return [
    inu.ui.button({
      text: 'Custom marker image', value: image ? 'Saved' : 'None',
      subtitle: 'Replaces the emoji. URL import contacts the image host.',
      onClick: anchor => anchor.openMenu([
        { text: 'Choose file', onClick: () => { void load(false) } },
        { text: 'Import from HTTPS', onClick: () => { void load(true) } },
        { text: 'Clear image', onClick() {
          if (inu.fs.exists(path)) inu.fs.rm(path)
          image = undefined
          enabled = false
          localStorage.removeItem('custom-image')
          refresh()
        } },
      ]),
    }),
    ...image ? [inu.ui.check({
      text: 'Use saved image', checked: enabled,
      onChange(value) {
        enabled = value
        localStorage.setItem('custom-image', String(value))
      },
    })] : [],
  ]
}
