export const modes = ['Remote only', 'Local only', 'Picture-in-picture', 'Split screen']
export const sizes = [
  [640, 480, 800000],
  [1280, 720, 2400000],
  [1920, 1080, 4500000],
]
export function layout(mode: number, w: number, h: number) {
  const full = [0, 0, w, h]
  if (mode === 1) return [null, full]
  if (mode === 2) return [full, [w - (w >> 2) - 16, 16, w >> 2, h >> 2]]
  if (mode === 3)
    return [
      [0, 0, w / 2, h],
      [w / 2, 0, w / 2, h],
    ]
  return [full]
}

export function fit(width: number, height: number, w: number, h: number) {
  const scale = Math.min(w / width, h / height)
  const x = Math.round(width * scale)
  const y = Math.round(height * scale)
  return [(w - x) >> 1, (h - y) >> 1, x, y]
}

type Source = { sinks: JavaObject; add: string; remove: string }
function safely(f: () => void) {
  try {
    f()
  } catch {}
}

// Each producer owns a separate SurfaceTexture. Only the compositor writes to the codec.
export function composite(surface: JavaObject, mode: number, quality: number, resolve: (local: boolean) => Source) {
  const cls = inu.jvm.cls
  const base = cls('org.webrtc.EglBase')
  const config = base.getStaticField('CONFIG_RECORDABLE')
  const shared = cls('org.telegram.messenger.voip.VideoCapturerDevice')
    .callStatic('getEglBase')
    .call('getEglBaseContext')
  const gl = cls('android.opengl.GLES20')
  const [w, h] = sizes[quality]
  const egl = base.callStatic('create', shared, config)
  const cleanup: (() => void)[] = []
  const feeds: { update: (ms: number) => boolean; paint: (single: boolean) => void; detach: () => void }[] = []
  function close() {
    safely(() => egl.call('makeCurrent'))
    for (const fn of cleanup.splice(0).reverse()) safely(fn)
    safely(() => egl.call('release'))
  }
  try {
    egl.call('createSurface(Landroid/view/Surface;)V', surface)
    egl.call('makeCurrent')
    const drawer = new (cls('org.webrtc.GlRectDrawer'))()
    cleanup.push(() => drawer.call('release'))
    layout(mode, w, h).forEach((rect, i) => {
      if (!rect) return
      const [, , width, height] = rect
      const id = cls('org.webrtc.GlUtil').callStatic('generateTexture', 36197)
      const texture = new (cls('android.graphics.SurfaceTexture'))(id)
      cleanup.push(() => texture.call('release'))
      texture.call('setDefaultBufferSize', width, height)
      const matrix = cls('java.lang.reflect.Array').callStatic(
        'newInstance(Ljava/lang/Class;I)Ljava/lang/Object;',
        cls('java.lang.Float').getStaticField('TYPE'),
        16,
      )
      const renderer = new (cls('org.webrtc.EglRenderer'))('Recorder-' + i)
      cleanup.push(() => renderer.call('release'))
      renderer.call('init', shared, config, new (cls('org.webrtc.GlRectDrawer'))())
      renderer.call('setFpsReduction', 10)
      renderer.call('setLayoutAspectRatio', Math.fround(width / height))
      renderer.call('createEglSurface(Landroid/graphics/SurfaceTexture;)V', texture)
      let bound: Source | undefined
      let stamp = 0,
        fresh = -Infinity,
        check = 0
      function detach() {
        const old = bound
        bound = undefined
        if (old) safely(() => old.sinks.call(old.remove, renderer))
        fresh = -Infinity
        check = 0
      }
      cleanup.push(detach)
      feeds.push({
        detach,
        update(ms) {
          if (ms >= check) {
            let next: Source | undefined
            try {
              next = resolve(i === 1)
            } catch {}
            if (!next || !bound || !bound.sinks.call('equals', next.sinks)) {
              detach()
              if (next) {
                safely(() => {
                  next!.sinks.call(next!.add, renderer)
                  bound = next
                })
              }
            }
            check = ms + 1000
          }
          texture.call('updateTexImage')
          const time = Number(texture.call('getTimestamp'))
          if (time !== stamp) {
            stamp = time
            fresh = ms
          }
          if (!bound || !stamp || ms - fresh > 1500) return false
          texture.call('getTransformMatrix', matrix)
          return true
        },
        paint(single) {
          const target = single ? fit(width, height, w, h) : rect
          drawer.call('drawOes', id, matrix, width, height, ...target)
        },
      })
    })
    egl.call('detachCurrent')
    return {
      close,
      pause() {
        for (const feed of feeds) feed.detach()
      },
      draw(ms: number) {
        egl.call('makeCurrent')
        try {
          gl.callStatic('glClearColor', 0, 0, 0, 1)
          gl.callStatic('glClear', 16384)
          const ready = feeds.filter(feed => feed.update(ms))
          const visible = ready.length > 0
          for (const feed of ready) feed.paint(ready.length === 1 && feeds.length > 1)
          egl.call('swapBuffers(J)V', ms * 1000000)
          return visible
        } finally {
          egl.call('detachCurrent')
        }
      },
    }
  } catch (e) {
    close()
    throw e
  }
}
