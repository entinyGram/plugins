import { t } from './i18n.js'
import { DSP, profiles, state } from './dsp.js'
import { little, preview, stopPreview } from './preview.js'

const routes = ['voice', 'round', 'calls'] as const
const AudioRecord = inu.jvm.cls('android.media.AudioRecord')
const JThread: any = inu.jvm.cls('java.lang.Thread')
const SystemClass: any = inu.jvm.cls('java.lang.System')
const slots: any = new (inu.jvm.cls('java.util.concurrent.atomic.AtomicReferenceArray'))(3)
const epoch: any = new (inu.jvm.cls('java.util.concurrent.atomic.AtomicInteger'))(0)
const started = inu.xposed.routine(() => { epoch.incrementAndGet() })

const process = inu.xposed.routine((ctx: any) => {
  const bytes = ctx.returnValue
  if (bytes === null || bytes <= 0 || bytes % 2 !== 0) return
  const name = JThread.currentThread().getName()
  let route = 0
  if (name.startsWith('AudioRecordJavaThread')) route = 2
  else if (name.startsWith('RoundVideoAudioEncoder')) route = 1
  else if (!name.startsWith('AudioRecorderCapture') && !name.startsWith('recordQueue')) return
  const s = slots.get(route)
  if (s === null) return
  const recorder = ctx.thisObject
  const rate = recorder.getSampleRate()
  if (rate < 8000 || rate > 96000 || recorder.getAudioFormat() !== 2 || recorder.getChannelCount() !== 1) return
  const buf = ctx.args[0]
  if (buf === null || bytes > buf.capacity() || !buf.isDirect() || buf.isReadOnly()) return
  const session = SystemClass.identityHashCode(recorder)
  const generation = epoch.get()
  if (session !== s[12] || generation !== s[13] || rate !== s[14]) {
    for (let i = 5; i < 12; i++) s[i] = 0
    s[12] = session
    s[13] = generation
    s[14] = rate
  }
  // AudioRecord writes from offset zero regardless of the caller's position.
  const pcm = buf.duplicate()
  pcm.clear()
  pcm.order(little)
  DSP.render(pcm, 0, bytes, rate, s)
})

const controls = [
  ['intensity', 0, 100, 100, 1],
  ['pitch', -45, 90, 15, 1],
  ['resonance', 0, 3000, 1200, 100],
  ['echo', 0, 60, 15, 1],
] as const

const draft = new Map<string, string>()
function get(key: string) { return draft.get(key) ?? localStorage.getItem(key) }

function chosen(route: string) {
  const scope = localStorage.getItem('scope')
  const excluded = route === 'calls' ? scope === 'messages' : scope === 'calls'
  const id = get(route + '.preset') ?? (excluded ? 'off' : localStorage.getItem('preset'))
  return Math.max(0, profiles.findIndex(p => p[0] === id))
}

function read(route: string, index: number) {
  const [key, min, max, fallback] = controls[index]
  const n = Number(get(route + '.' + key) ?? fallback)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}

function settings(route: string) {
  return state(chosen(route), read(route, 0), read(route, 1), read(route, 2), read(route, 3))
}

const hooks: Array<() => void> = []
function uninstall() {
  while (hooks.length) hooks.pop()?.()
}

function apply(index: number) {
  const route = routes[index]
  slots.call('set', index, chosen(route) && read(route, 0) ? settings(route) : null)
  if (!routes.some((_, j) => slots.call('get', j) != null)) uninstall()
  else if (!hooks.length) {
    try {
      // The three capture paths use this overload even on API 23+, where
      // hooking the delegated three-argument overload too can double the effect.
      hooks.push(inu.xposed.hookMethod(AudioRecord.getDeclaredMethod('startRecording()V'), { after: started }))
      hooks.push(inu.xposed.hookMethod(AudioRecord.getDeclaredMethod('read(Ljava/nio/ByteBuffer;I)I'), { after: process }))
    } catch (e) {
      uninstall()
      console.warn('voice-changer hook', e)
      inu.ui.toast(t('hookError'))
    }
  }
}

routes.forEach((_, i) => apply(i))
inu.onUnload(() => { stopPreview(); uninstall() })

const page = inu.ui.settingsPage({
  title: t('title'),
  onClose: () => { stopPreview(); draft.clear() },
  items: () => routes.flatMap((route, i) => {
    const selected = chosen(route)
    const custom = profiles[selected][0] === 'custom'
    return [
      inu.ui.separator(t(route)),
      inu.ui.select({
        id: route + '.preset', text: t(route), items: profiles.map(p => t(p[0])), selected,
        onChange: index => {
          stopPreview()
          draft.set(route + '.preset', profiles[index]?.[0] ?? 'off')
          page.invalidate()
        },
      }),
      ...controls.slice(0, custom ? 4 : 1).map(([key, min, max, fallback, step], j) =>
        inu.ui.slider({
          id: route + '.' + key, text: t(key), min, max, step, default: fallback,
          value: read(route, j), label: n => n + (key === 'resonance' ? ' Hz' : '%'),
          onChange: n => {
            stopPreview()
            draft.set(route + '.' + key, String(n))
          },
        })),
      inu.ui.button({ text: t('preview'), onClick: () => preview(settings(route)) }),
      inu.ui.button({ text: t('apply'), onClick: () => {
        stopPreview()
        for (const [key, value] of draft) {
          if (key.startsWith(route + '.')) {
            localStorage.setItem(key, value)
            draft.delete(key)
          }
        }
        apply(i)
        if (hooks.length || !chosen(route) || !read(route, 0)) inu.ui.toast(t('saved'))
      } }),
    ]
  }),
})
inu.registerSettings(page)
