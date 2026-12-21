import assert from 'node:assert/strict'
let failure = false,
  removed = 0,
  released = 0,
  saved = 0,
  deleted = 0,
  now = 0
const calls: number[] = []
class J {
  fields: Record<string, any> = {}
  call(name: string, ...args: any[]) {
    return (this as any)[name.split('(')[0]]?.(...args)
  }
  getField(k: string) {
    return this.fields[k]
  }
  setField(k: string, v: any) {
    this.fields[k] = v
  }
  release() {
    released++
  }
  equals(other: unknown) {
    return this === other
  }
}
class Format extends J {
  constructor(public mime: string) {
    super()
  }
  getString() {
    return this.mime
  }
}
let delayed = 0,
  busy = true,
  earlyRelease = 0,
  muxReady = false
class Encoder extends J {
  ending = 0
  signalEndOfInputStream() {
    this.ending = 1
  }
  seq = 0
  configure() {
    if (failure) throw Error('codec failed')
  }
  dequeueOutputBuffer(info: J) {
    if (this.ending === 1) {
      this.ending++
      return -1
    }
    if (this.ending === 2) {
      delayed++
      info.fields = { flags: 4, size: 12, presentationTimeUs: 300000 }
      return 0
    }
    this.seq++
    if (this.seq === 1) return -2
    if (this.seq % 2 !== 0) return -1
    info.fields = { flags: 1, size: 12, presentationTimeUs: this.seq * 10000 }
    return 0
  }
  createInputSurface() {
    return new J()
  }
  releaseOutputBuffer() {
    if (!muxReady) earlyRelease++
  }
  dequeueInputBuffer() {
    if (busy) {
      busy = false
      return -1
    }
    return 1
  }
  getInputBuffer() {
    return new (class extends J {
      remaining() {
        return 2048
      }
    })()
  }
}
class Mux extends J {
  started = false
  track = 0
  addTrack() {
    return this.track++
  }
  start() {
    assert.equal(this.track, 2)
    this.started = true
    muxReady = true
  }
  writeSampleData(i: number) {
    assert.ok(this.started)
    calls.push(i)
  }
}
class File extends J {
  length() {
    return 128
  }
  delete() {
    deleted++
  }
}
let draws = 0,
  timestamp = 0
const rectangles: number[][] = []
const swaps: number[] = []
const classes: Record<string, any> = {
  MediaCodec: { callStatic: () => new Encoder() },
  MediaFormat: { callStatic: (_: string, mime: string) => new Format(mime) },
  MediaMuxer: Mux,
  MediaCodec$BufferInfo: J,
  SystemClock: { callStatic: () => now },
  File: { callStatic: () => new File() },
  FileInputStream: class extends J {
    getChannel() {
      return new (class extends J {
        read() {
          return 128
        }
      })()
    }
  },
  ByteBuffer: {
    callStatic: () =>
      new (class extends J {
        array() {
          return new Uint8Array(128)
        }
      })(),
  },
  VideoCapturerDevice: { callStatic: () => new J() },
  EglRenderer: J,
  GlRectDrawer: class extends J {
    drawOes(...args: number[]) {
      rectangles.push(args.slice(-4))
      draws++
    }
  },
  EglBase: {
    getStaticField: () => [],
    callStatic: () =>
      new (class extends J {
        swapBuffers(n: number) {
          swaps.push(n)
        }
      })(),
  },
  GlUtil: { callStatic: () => 1 },
  GLES20: { callStatic() {} },
  Array: { callStatic: (name: string, a: any, i: number) =>
    name === 'getLength' ? a.length : name === 'get' ? a[i] : [] },
  Float: { getStaticField: () => 0 },
  SurfaceTexture: class extends J {
    getTimestamp() {
      return timestamp
    }
  },
}
const owner = new J()
owner.fields.rtmpStreamVideoSinks = new (class extends J {
  removeSink() {
    removed++
  }
})()
Object.assign(globalThis, {
  inu: {
    jvm: { cls: (name: string) => classes[name.split('.').pop()!] },
    fs: {
      stat: () => ({ size: 128 }),
      usage: () => 0,
      quota: () => 1000000000,
      write() {},
      append() {},
      exists: () => false,
      move() {
        saved++
      },
    },
  },
})
const { video } = await import('../src/video')
failure = true
assert.throws(() => video(owner as any, true, 'failed.mp4'))
assert.equal(deleted, 1)
assert.equal(released, 2)
failure = false
const movie = video(owner as any, true, 'call.mp4')
now += 200
timestamp = 1
movie.push(new Uint8Array(3200))
movie.pause()
now += 30000
timestamp++
movie.push(new Uint8Array(3200))
assert.deepEqual(swaps, [0, 100000000])
assert.equal(draws, 2)
assert.equal(earlyRelease, 0)
assert.equal(busy, false)
assert.ok(movie.close())
assert.equal(delayed, 1)
assert.ok(calls.includes(0) && calls.includes(1))
assert.equal(movie.close(), false)
assert.equal(removed, 2)
assert.equal(deleted, 2)
assert.equal(released, 10)
assert.equal(saved, 1)
console.log('PASS simulated encoder failure, two tracks, detach, file commit and idempotent cleanup')

const { layout } = await import('../src/composite')
assert.deepEqual(layout(3, 1280, 720), [
  [0, 0, 640, 720],
  [640, 0, 640, 720],
])
assert.deepEqual(layout(2, 1280, 720)[1], [944, 16, 320, 180])
assert.equal(layout(1, 640, 480)[0], null)
const bindings: string[] = []
class Sink extends J {
  constructor(public name: string) {
    super()
  }
  addExtra() {
    bindings.push(this.name)
  }
}
owner.fields.localSink = [new Sink('local')]
owner.fields.remoteSink = [new Sink('remote')]
for (const mode of [0, 1, 2, 3]) {
  const clip = video(owner as any, false, 'layout.mp4', mode)
  clip.push(new Uint8Array(3200))
  clip.close(false)
}
assert.deepEqual(bindings, ['remote', 'local', 'remote', 'local', 'remote', 'local'])
timestamp = 0
const missing = video(owner as any, true, 'no-camera.mp4')
missing.push(new Uint8Array(3200))
assert.equal(missing.close(), false)
assert.equal(saved, 1)
console.log('PASS four layouts, pause timeline and missing video fallback')

const late = video(owner as any, true, 'late.mp4')
late.push(new Uint8Array(3200))
assert.equal(late.visible(), false)
timestamp++
late.push(new Uint8Array(3200))
assert.equal(late.visible(), true)
assert.equal(late.close(), true)
console.log('PASS late stream picture')

const group = new J()
group.call = (method: string) => method === 'getGroupCall' ? {} : null
group.fields.localSink = [new Sink('group-local')]
const participants = [new Sink('group-remote')]
group.fields.remoteSinks = { call: () => ({ call: () => participants }) }
const dual = video(group as any, false, 'group.mp4', 2)
dual.push(new Uint8Array(3200))
assert.deepEqual(bindings.slice(-2), ['group-remote', 'group-local'])
assert.deepEqual(rectangles.at(-1), [464, 16, 160, 120])
participants.length = 0
for (let i = 0; i < 11; i++) {
  timestamp++
  dual.push(new Uint8Array(3200))
}
assert.deepEqual(rectangles.at(-1), [0, 0, 640, 480])
dual.close(false)
console.log('PASS group local and remote binding, automatic single-feed layout')

let alternate = 0
const info = new J()
info.call = (method: string) => ({
  isEncoder: true, getSupportedTypes: ['video/avc'], getName: 'software.avc',
} as any)[method]
classes.MediaCodecList = { callStatic: (method: string) => method === 'getCodecCount' ? 1 : info }
classes.MediaCodec = { callStatic(method: string, arg: string) {
  if (method === 'createByCodecName') {
    assert.equal(arg, 'software.avc')
    alternate++
  } else if (arg === 'video/avc') throw Error('default unavailable')
  return new Encoder()
} }
const fallback = video(owner as any, true, 'alternate.mp4')
assert.equal(alternate, 1)
assert.equal(fallback.lowSpace(), false)
;(globalThis as any).inu.fs.quota = () => 1000000
assert.equal(fallback.lowSpace(), true)
fallback.close(false)
console.log('PASS alternate encoder and storage reserve')

// Simulate the Android 11 software encoder's two AAC-LC priming packets.
// A 100 ms input needs two playable packets, with zero padding only at EOF.
const samplesWritten: number[] = []
const ends = new Map<number, number>()
let eos = -1
class SoftwareAudio extends Encoder {
  bytes = 0
  output = 0
  getName() { return 'c2.android.aac.encoder' }
  queueInputBuffer(_id: number, _offset: number, size: number, pts: number, flags: number) {
    if (flags === 4) eos = pts
    this.bytes += size
  }
  dequeueOutputBuffer(info: J) {
    if (!this.seq++) return -2
    if (this.bytes < (this.output + 1) * 2048) return -1
    info.fields = { flags: 0, size: 384, presentationTimeUs: this.output++ * 64000 }
    return 0
  }
}
classes.MediaCodec = { callStatic: (_: string, mime: string) =>
  mime.startsWith('audio/') ? new SoftwareAudio() : new (class extends Encoder {
    dequeueOutputBuffer(info: J) {
      const index = super.dequeueOutputBuffer(info)
      if (index >= 0 && this.ending) info.setField('presentationTimeUs', 80000)
      return index
    }
  })() }
classes.Build$VERSION = { getStaticField: () => 30 }
classes.MediaMuxer = class extends Mux {
  writeSampleData(i: number, _: unknown, info: J) {
    if (info.getField('size') === 0 && info.getField('flags') === 4)
      ends.set(i, info.getField('presentationTimeUs'))
    if (info.getField('size') === 384) samplesWritten.push(info.getField('presentationTimeUs'))
    super.writeSampleData(i)
  }
}
;(globalThis as any).inu.fs.quota = () => 1000000000
const aligned = video(owner as any, true, 'aligned.mp4')
aligned.push(new Uint8Array(3200))
assert.ok(aligned.close())
assert.equal(eos, 256000)
assert.deepEqual([...ends.values()], [100000, 100000])
assert.deepEqual(samplesWritten, [0, 64000])
console.log('PASS Android 11 C2 AAC priming removal and tail padding')

// An AAC encoder can wait for EOS before publishing the format for a short clip.
class LateFormat extends Encoder {
  done = false
  queueInputBuffer(_id: number, _offset: number, _size: number, _pts: number, flags: number) {
    if (flags & 4) this.done = true
  }
  dequeueOutputBuffer(info: J) {
    if (!this.done) return -1
    if (!this.seq++) return -2
    info.fields = { flags: 4, size: 64, presentationTimeUs: 0 }
    return 0
  }
}
class BufferedVideo extends Encoder {
  dequeueOutputBuffer(info: J) {
    if (!this.seq++) return -2
    info.fields = { flags: 5, size: 100, presentationTimeUs: 0 }
    return 0
  }
}
classes.MediaCodec = { callStatic: (_: string, mime: string) =>
  mime.startsWith('audio/') ? new LateFormat() : new BufferedVideo() }
classes.MediaMuxer = Mux
timestamp++
const short = video(owner as any, true, 'short.mp4')
short.push(new Uint8Array(3200))
assert.ok(short.close())
console.log('PASS buffered video survives a late AAC format at EOS')

// Capture the formats sent to the platform, including fallback attempts.
classes.MediaMuxer = Mux
let hardware = true, api = 30, rejectHevc = false, rejectCustom = false
classes.Build$VERSION = { getStaticField: () => api }
const requested: string[] = []
info.call = (method: string) => ({
  isEncoder: true, getSupportedTypes: ['video/hevc'], getName: 'vendor.hevc',
  isHardwareAccelerated: hardware,
} as any)[method]
const formats = new Map<string, Record<string, number>>()
classes.MediaFormat = { callStatic: (_: string, mime: string) => {
  const values: Record<string, number> = {}
  formats.set(mime, values)
  return new (class extends Format {
    setInteger(k: string, n: number) { values[k] = n }
  })(mime)
} }
classes.MediaCodec = { callStatic: (_: string, name: string) => {
  requested.push(name)
  if (rejectHevc && name.includes('hevc')) throw Error('HEVC rejected')
  if (rejectCustom && name === 'video/avc' && formats.get(name)?.['frame-rate'] !== 10)
    throw Error('unsupported rate')
  return new Encoder()
} }
const opts = { codec: 'auto' as const, videoRate: 2000000, audioRate: 32000, fps: 30 }
for (const fps of [10, 15, 24, 30]) {
  const clip = video(owner as any, true, 'auto.mp4', 0, 0, { ...opts, fps })
  assert.equal(clip.hevc, true)
  assert.equal(requested.at(-2), 'vendor.hevc')
  assert.equal(formats.get('video/hevc')?.['frame-rate'], fps)
  assert.equal(formats.get('video/hevc')?.bitrate, opts.videoRate)
  assert.equal(formats.get('audio/mp4a-latm')?.bitrate, opts.audioRate)
  const offset = swaps.length
  for (let i = 0; i < 100; i++) clip.push(new Uint8Array(320))
  assert.deepEqual(swaps.slice(offset), Array.from({ length: fps }, (_, i) => Math.round(i * 1000 / fps) * 1000000))
  clip.close(false)
}
for (const [level, accelerated] of [[28, true], [30, false]] as const) {
  api = level
  hardware = accelerated
  const clip = video(owner as any, false, 'auto-avc.mp4', 0, 0, opts)
  assert.equal(clip.hevc, false)
  clip.close(false)
}
const explicit = video(owner as any, true, 'explicit.mp4', 0, 0, { ...opts, codec: 'hevc' })
assert.equal(explicit.hevc, true)
explicit.close(false)
rejectHevc = true
for (const fallbackRate of [false, true]) {
  rejectCustom = fallbackRate
  const clip = video(owner as any, true, 'fallback.mp4', 0, 0, { ...opts, codec: 'hevc' })
  assert.equal(clip.hevc, false)
  assert.equal(clip.fps, fallbackRate ? 10 : 30)
  assert.equal(clip.audioRate, fallbackRate ? 48000 : 32000)
  clip.close(false)
}
console.log('PASS hardware HEVC, explicit codec, legacy AVC, rate fallback and four PCM-clock frame rates')

// A dead HEVC encoder cannot supply EOS or any more frames. The frames
// already accepted by the muxer must survive even with a long audio tail.
let dead = false
classes.MediaCodec = { callStatic: (_: string, mime: string) =>
  mime.startsWith('audio/') ? new Encoder() : new (class extends Encoder {
    dequeueOutputBuffer(info: J) {
      if (dead) throw Error('encoder died')
      return super.dequeueOutputBuffer(info)
    }
  })() }
for (const brokenMux of [false, true]) {
  classes.MediaMuxer = class extends Mux {
    stop() { if (brokenMux) throw Error('failed to finalize') }
  }
  dead = false
  timestamp++
  const partial = video(owner as any, true, 'recover.mp4', 0, 0, { ...opts, codec: 'hevc' })
  assert.ok(partial.hevc)
  partial.push(new Uint8Array(32000))
  dead = true
  assert.throws(() => partial.push(new Uint8Array(3200)))
  const previous = saved
  if (brokenMux) assert.throws(() => partial.close(true, true))
  else assert.ok(partial.close(true, true))
  assert.equal(saved, previous + (brokenMux ? 0 : 1))
  assert.equal(partial.close(), false)
}
const emptyClip = video(owner as any, true, 'empty.mp4', 0, 0, { ...opts, codec: 'hevc' })
assert.equal(emptyClip.close(true, true), false)
console.log('PASS recover HEVC prefix, reject failed mux finalization and empty clips')

const { resumeVideo } = await import('../src/video')
const cache = new J()
classes.ApplicationLoader = { getStaticField: () => ({ call: () => cache }) }
let cacheDeleted = false
classes.File = class extends J {
  constructor(dir: J, public name: string) {
    super()
    assert.equal(dir, cache)
  }
  exists() { return true }
  getCanonicalPath() { return '/cache/' + this.name }
  getAbsolutePath() { return this.getCanonicalPath() }
  length() { return 128 }
  delete() { cacheDeleted = true; return true }
}
const beforeRetry = saved
assert.equal(resumeVideo('1-99.mp4', '../inu-rec-12.mp4', 128), false)
assert.equal(resumeVideo('1-99.mp4', 'inu-rec-12.mp4', 200), false)
assert.equal(cacheDeleted, false)
assert.equal(resumeVideo('1-99.mp4', 'inu-rec-12.mp4', 128), true)
assert.equal(saved, beforeRetry + 1)
assert.equal(cacheDeleted, true)
console.log('PASS finalized cache retry, path and size checks')
