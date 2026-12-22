import { recoverCopies, resumeCopies } from './recovery.js'
import { modes, sizes } from './composite.js'
import { resumeVideo, video, type Encoding } from './video.js'
import { isStream, streamSession } from './stream.js'
import { match, type Arm } from './arm.js'
import { louderWav, block, header, recoverPcm, partBlocks, supported } from './audio.js'
import { setupFailed as captureFailed, attach, current, same } from './capture.js'

const cls = inu.jvm.cls
function attempt(fn: () => void) {
  try {
    fn()
  } catch {}
}
let setupFailed = captureFailed
let api = 0
try {
  api = Number(cls('android.os.Build$VERSION').getStaticField('SDK_INT'))
} catch {
  setupFailed = true
}
try {
  if (!api || !inu.xposed || typeof inu.xposed.hookMethod !== 'function') setupFailed = true
} catch {
  setupFailed = true
}
const title = 'Call recorder'
const toast = (message: string) => inu.ui.toast(message)
const codecs = ['avc', 'auto', 'hevc'] as const
const rates = [0, 500000, 1000000, 2000000, 4000000, 6000000, 8000000]
const frames = [10, 15, 24, 30]
const aac = [48000, 24000, 32000, 64000]

type Session = {
  encoding: Encoding
  boost: boolean
  paths: string[]
  stage?: string
  updated?: number
  confirmed?: boolean
  notified?: boolean
  spaceCheck?: number
  warned?: boolean
  owner: JavaObject
  user: number
  path: string
  blocks: number
  capture?: ReturnType<typeof attach>
  timer?: number
  heard: boolean
  resuming?: boolean
  session: number
  checkpoint: boolean
  segmentStart: number
  savedClips: number
  retainedAudio: number
  videoEnabled: boolean
  mode: number
  quality: number
  mp4?: string
  checking?: boolean
  checkAt?: number
  movie?: ReturnType<typeof video>
  total: number
  part: number
  valid: () => boolean
}
const channelId = 'entinygram.call-recorder.status'
function notice(text: string | null, ongoing = false, test = false) {
  try {
    const ctx = cls('org.telegram.messenger.ApplicationLoader').getStaticField('applicationContext')
    const nm = ctx.call('getSystemService', 'notification')
    const id = test ? 2 : 1
    if (!text) {
      nm.call('cancel', channelId, id)
      return true
    }
    if (!nm.call('areNotificationsEnabled')) throw Error('disabled')
    const channel = new (cls('android.app.NotificationChannel'))(channelId, 'Call recorder', 3)
    nm.call('createNotificationChannel', channel)
    if (!nm.call('getNotificationChannel', channelId).call('getImportance')) throw Error('muted')
    const b = new (cls('android.app.Notification$Builder'))(ctx, channelId)
    b.call('setSmallIcon', cls('android.R$drawable').getStaticField('ic_btn_speak_now'))
    b.call('setContentTitle', title)
    b.call('setContentText', text)
    b.call('setOnlyAlertOnce', true)
    b.call('setOngoing', ongoing)
    b.call('setAutoCancel', !ongoing)
    nm.call('notify', channelId, id, b.call('build'))
    return true
  } catch {
    return false
  }
}
function rememberStatus(user: number, text: string) {
  attempt(() => localStorage.setItem('result.' + user, new Date().toLocaleString() + ' · ' + text))
}
function reportStart(message: string) {
  attempt(() => rememberStatus(inu.account().userId, message))
  attempt(() => page.invalidate())
  attempt(() => toast(message))
}
function displayStatus(s: Session) {
  if (!s.capture) return 'Paused'
  if (s.session > 0 && s.capture.waitingForStream())
    return 'Waiting for stream audio · ' + Math.floor(s.total / 100) + ' s · silence inserted'
  if (!s.heard || !s.total) return 'Waiting for audio…'
  return (
    (s.movie ? (s.movie.visible() ? '● Audio + video' : '● Audio · waiting for video') : '● Audio') +
    ' · ' +
    Math.floor(s.total / 100) +
    ' s · ' +
    Math.ceil((s.total * block) / 1024) +
    ' KB PCM processed' +
    (s.movie ? ' · ' + (s.movie.hevc ? 'H.265' : 'H.264') + ' · ' + s.movie.fps +
      ' fps target · ' + s.movie.bitrate / 1000 + ' kbps · AAC ' + s.movie.audioRate / 1000 + ' kbps' : '') +
    (s.savedClips ? ' · ' + s.savedClips + ' MP4 saved' : '')
  )
}
function refreshStatus(s: Session) {
  const label = displayStatus(s)
  s.notified = notice(label, true)
  attempt(() => page.invalidate())
}
let live: Session | undefined
let pending = false
let armed: Arm | undefined
let watching: number | undefined
function setting(key: string, count: number) {
  const value = Number(localStorage.getItem(key))
  return Number.isInteger(value) && value >= 0 && value < count ? value : 0
}
function picker(key: string, title: string, values: string[]) {
  return inu.ui.button({
    text: title + ' · ' + values[setting(key, values.length)],
    onClick: async () => {
      const n = await inu.ui.chooser({ title, items: values })
      if (n != null && values[n] && !live && !pending) {
        localStorage.setItem(key, String(n))
        page.invalidate()
      }
    },
  })
}
let unloaded = false
let player: JavaObject | undefined
let playTimer: number | undefined

function stopPlayer() {
  clearInterval(playTimer)
  playTimer = undefined
  try {
    player?.call('release')
  } catch {}
  player = undefined
}

function play(path: string) {
  stopPlayer()
  if (live || current()) return toast('End the call before playback.')
  try {
    const pcm = recoverPcm(inu.fs.read(path))
    header(pcm.length)
    const track = new (inu.jvm.cls('android.media.AudioTrack'))(3, 16000, 4, 2, 16000, 1)
    player = track
    let pos = 0,
      stalls = 0,
      lastHead = -1
    track.call('play')
    playTimer = setInterval(() => {
      try {
        if (player !== track) return
        if (inu.account().userId !== Number(path.split('-')[0]) || current()) return stopPlayer()
        const head = track.call('getPlaybackHeadPosition')
        stalls = head === lastHead ? stalls + 1 : 0
        if (stalls >= 50) throw Error('Playback stalled')
        lastHead = head
        if (pos === pcm.length) {
          if (head >= pos / 2) stopPlayer()
        } else {
          const chunk = pcm.slice(pos, pos + 6400)
          const n = track.call('write([BIII)I', chunk, 0, chunk.length, 1)
          if (n < 0) throw Error()
          pos += n
        }
      } catch {
        stopPlayer()
        toast('Playback stopped.')
      }
    }, 100)
  } catch {
    stopPlayer()
    toast('Cannot play this recording.')
  }
}

function detachVideo(s: Session, save = true, recoverPrefix = false) {
  const movie = s.movie
  s.movie = undefined
  if (movie) {
    let ok = false
    try {
      ok = movie.close(save, recoverPrefix)
    } catch {}
    if (!ok) s.mp4 = undefined
    if (save && !ok && !unloaded) toast('Could not finish the video. Check the audio files.')
  }
}

// Leave space for the cache-to-plugin copy and buffered audio on a shared volume.
function remaining(owner: JavaObject) {
  let space = inu.fs.quota() - inu.fs.usage()
  attempt(() => {
    const disk = Number(owner.call('getCacheDir').call('getUsableSpace'))
    if (Number.isFinite(disk) && disk >= 0) space = Math.min(space, disk)
  })
  return space
}

function openVideo(s: Session) {
  if (!s.videoEnabled) return
  try {
    const free = remaining(s.owner)
    if (free < 4000000) throw Error('Low space')
    const name = s.user + '-' + Date.now() + '.mp4'
    if (inu.fs.exists(name)) throw Error('Name collision')
    for (let q = s.quality; q >= 0; q--) {
      try {
        // Prefer a quality that leaves room for one minute of PCM and mux overhead.
        const estimate = ((s.encoding.videoRate || sizes[q][2]) + s.encoding.audioRate) * 60 / 8 + 5000000
        if (q && free < estimate) continue
        if (!q && free < estimate && s.encoding.videoRate > sizes[q][2]) s.encoding.videoRate = 0
        s.movie = video(s.owner, s.session > 0, name, s.mode, q, s.encoding)
        if (s.movie.hevc === false && s.encoding.codec !== 'avc') {
          if (s.encoding.codec === 'hevc') toast('HEVC unavailable. Using H.264.')
          s.encoding.codec = 'avc'
        }
        if (s.movie.fps && (s.movie.fps !== s.encoding.fps || s.movie.audioRate !== s.encoding.audioRate ||
          (s.encoding.videoRate && s.movie.bitrate !== s.encoding.videoRate))) {
          s.encoding = { codec: 'avc', fps: 10, videoRate: 0, audioRate: 48000 }
          toast('Using compatible H.264 and AAC defaults.')
        }
        s.mp4 = name
        if (q !== s.quality) toast('Video reduced to ' + sizes[q][1] + 'p')
        s.quality = q
        return
      } catch (e) {
        if (!q) throw e
      }
    }
  } catch {
    s.videoEnabled = false
    toast('Video unavailable. Continuing with audio only.')
  }
}

function checkpoint(s: Session, failed = false) {
  detachVideo(s, s.heard, failed)
  const saved = !!s.mp4 && inu.fs.exists(s.mp4) && inu.fs.stat(s.mp4).size > 0
  if (saved) s.savedClips++
  if (saved && !failed) {
    for (const path of s.paths) attempt(() => inu.fs.rm(path))
  } else {
    // A recovered MP4 may end early. Keep the entire original PCM as well.
    if (s.heard) s.retainedAudio += s.paths.length
    else for (const path of s.paths) attempt(() => inu.fs.rm(path))
  }
  s.mp4 = undefined
  s.segmentStart = s.total
  // Stop/unload may encounter the failure while flushing the final audio.
  // Never start another encoder after the session has ended.
  if (live !== s) return
  s.paths = []
  s.blocks = 0
  s.path = s.user + '-' + Date.now() + '.pcm'
  if (inu.fs.exists(s.path)) throw Error('Name collision')
  openVideo(s)
}

function append(s: Session, final = false) {
  if (!s.capture) return
  s.stage = 'audio capture'
  const bytes = s.capture.read(300, final)
  s.heard ||= s.capture.heard()
  if (!bytes.length) return
  s.stage = 'audio file write'
  for (let pos = 0; pos < bytes.length;) {
    if (s.blocks === partBlocks) {
      s.blocks = 0
      s.path = s.user + '-' + Date.now() + '.pcm'
      if (inu.fs.exists(s.path)) throw Error('Name collision')
    }
    const chunk = bytes.subarray(pos, pos + (partBlocks - s.blocks) * block)
    if (s.blocks) inu.fs.append(s.path, chunk)
    else {
      inu.fs.write(s.path, chunk)
      s.paths.push(s.path)
    }
    s.blocks += chunk.length / block
    s.total += chunk.length / block
    pos += chunk.length
  }
  if (s.movie) {
    try {
      s.movie.push(bytes)
    } catch {
      if (s.movie.hevc) {
        s.encoding.codec = 'avc'
        // Keep PCM for the interrupted segment, then start a separate AVC clip.
        const before = s.savedClips
        checkpoint(s, true)
        if (live === s) attempt(() => toast(
          (s.savedClips > before ? 'Partial HEVC clip saved. ' : 'HEVC clip unavailable. ') +
          (s.movie ? 'Continuing in H.264.' : 'Continuing with audio.')
        ))
        return
      }
      s.videoEnabled = false
      detachVideo(s, false)
      toast('Video stopped. Audio continues.')
      return
    }
    if (!final && s.movie.lowSpace()) {
      detachVideo(s, s.heard)
      s.videoEnabled = false
      if (s.mp4) s.savedClips++
      s.mp4 = undefined
      toast('Low storage. Keeping recovery audio and stopping video.')
    } else if (!final && s.checkpoint && s.total - s.segmentStart >= 6000) {
      checkpoint(s)
    }
  }
}
function finish(reason = '') {
  const s = live
  if (!s) return
  live = void 0
  clearInterval(s.timer)
  try {
    s.capture?.close()
    if (!reason || s.stage === 'storage check') append(s, true)
  } catch {
    reason ||= 'Capture interrupted.'
  } finally {
    detachVideo(s, !!s.heard)
  }
  let result
  try {
    if (s.total === s.segmentStart && s.total > 0) {
      result = 'Recording stopped.'
    } else if (!s.total || !s.heard) {
      for (const path of s.paths) attempt(() => inu.fs.rm(path))
      result = 'No confirmed call audio.'
    } else if (!reason && s.videoEnabled && s.mp4 && inu.fs.exists(s.mp4) && inu.fs.stat(s.mp4).size > 0) {
      result = 'MP4 saved · ' + ((s.total - s.segmentStart) / 100).toFixed(1) + ' s'
      for (const path of s.paths) attempt(() => inu.fs.rm(path))
    } else {
      const files = s.paths.filter((p) => inu.fs.exists(p) && inu.fs.stat(p).size > 0)
      const size = files.reduce((n, p) => n + Number(inu.fs.stat(p).size), 0)
      result =
        size > 0
          ? (!reason && size === (s.total - s.segmentStart) * block ? 'Audio saved' : 'Partial audio') +
            ' · ' +
            (size / 32000).toFixed(1) +
            ' s · ' +
            files.length +
            ' file(s). Tap a file to play.'
          : 'No audio file found.'
    }
  } catch {
    result = 'Could not verify files. Check local recordings.'
  }
  const summary = s.savedClips || s.retainedAudio
    ? 'Earlier parts: ' + s.savedClips + ' MP4, ' + s.retainedAudio + ' audio. '
    : ''
  const msg = (summary + reason + ' ' + result).trim()
  rememberStatus(s.user, msg)
  notice(null)
  if (!unloaded) {
    attempt(() => {
      if (inu.account().userId !== s.user) return
      if (localStorage.getItem('notice') !== 'off' || reason || !s.heard) {
        notice(msg)
        toast(msg)
      }
    })
    attempt(() => page.invalidate())
  }
}
async function refreshStream(s: Session, previous: ReturnType<typeof attach>) {
  s.checking = true
  try {
    let id: number
    try {
      id = await streamSession(s.owner)
    } catch {
      return
    }
    if (live !== s || previous !== s.capture || !s.valid()) return
    if (id === s.session) return
    previous.close()
    append(s, true)
    s.capture = undefined
    s.session = id
    s.capture = attach(s.owner, id, s.boost)
  } catch {
    if (live === s) finish('Stream reconnect failed.')
  } finally {
    s.checking = false
  }
}
function tick(s: Session) {
  if (live !== s) return
  try {
    s.stage = 'call state'
    if (!s.valid()) return finish(same(s.owner) ? 'Call or account changed.' : '')
    if (s.capture && !s.capture.active()) return finish()
    if (s.capture && s.session > 0 && !s.checking && Date.now() >= (s.checkAt || 0)) {
      s.checkAt = Date.now() + 1200
      void refreshStream(s, s.capture)
    }
    append(s)
    s.stage = 'status update'
    if (s.capture && (!s.updated || Date.now() - s.updated >= 3000 || (!s.confirmed && s.heard && s.total))) {
      s.updated = Date.now()
      if (!s.confirmed && s.heard && s.total) {
        s.confirmed = true
        attempt(() => toast('Audio received · Check the live timer'))
      }
      refreshStatus(s)
    }
    if (s.capture && s.total >= s.part * 6e3) {
      s.part++
      attempt(() => toast('● Still recording. Open Call recorder to stop.'))
    }
    if (s.capture && (!s.spaceCheck || Date.now() >= s.spaceCheck)) {
      s.spaceCheck = Date.now() + 2000
      s.stage = 'storage check'
      const free = remaining(s.owner)
      if (free < 192000) finish('Storage limit reached.')
      else if (free < 5000000 && !s.warned) {
        s.warned = true
        toast('Less than 5 MB available. Stop and export recordings soon.')
      }
    }
  } catch (e: any) {
    const known = [
      'Audio clock drift',
      'Audio worker stalled',
      'Audio hook failed or queue full',
      'No matching playout',
      'Unsupported audio format',
      'Unsupported stream layout',
      'Name collision',
    ]
    const cause = known.includes(e?.message) ? e.message : s.stage || 'unknown stage'
    finish('Stopped: ' + cause + '.')
  }
}
async function start(auto?: Arm) {
  if (pending || live || unloaded || armed) return
  pending = true
  stopPlayer()
  try {
    const owner = current()
    const account = inu.account()
    if (!owner || owner.call('getAccount') !== account.id)
      return reportStart('Open an active call or stream on this account first.')
    if (remaining(owner) < 192000) return reportStart('Export and delete old recordings first.')
    const peer = owner.call('getGroupCall') == null ? owner.call('getUser') : null
    const peerId = peer ? Number(peer.getField('id')) : 0
    if (auto && !match(auto, account.userId, peerId, Date.now())) return
    const withVideo = auto ? auto.videoMode !== undefined : localStorage.getItem('video') === 'on'
    const stream = isStream(owner)
    if (auto && (stream || owner.call('isConference'))) return
    const group = !!owner.call('getGroupCall')
    const conference = !!owner.call('isConference')
    const privateCall = !stream && !group && !conference
    if (privateCall && (!Number.isSafeInteger(peerId) || peerId <= 0))
      return reportStart('Could not identify the private call.')
    const mode = stream ? 0 : (auto?.videoMode ?? setting(privateCall ? 'layout' : 'groupLayout', modes.length))
    const valid = () =>
      !unloaded &&
      same(owner) &&
      account.isCurrent() &&
      account.userId === inu.account().userId &&
      owner.call('getAccount') === account.id &&
      isStream(owner) === stream &&
      !!owner.call('getGroupCall') === group &&
      !!owner.call('isConference') === conference &&
      (!privateCall || Number(owner.call('getUser')?.getField('id')) === peerId)
    const decision = auto
      ? 'positive'
      : await inu.ui.dialog({
          title: 'Record this call?',
          message:
            'Recording continues until stopped or storage runs out. ' +
            (withVideo ? 'Video: ' + modes[mode] + ' when available. ' : 'Audio only. ') +
            'No recording notice is sent to the other participants automatically.',
          positive: 'Start recording',
          negative: 'Cancel',
        })
    if (decision !== 'positive' || !valid()) return
    if (
      auto &&
      (!match(auto, account.userId, Number(owner.call('getUser')?.getField('id')), Date.now()) ||
        owner.call('isConference') ||
        owner.call('getGroupCall'))
    )
      return
    const session = stream ? await streamSession(owner) : 0
    if (!valid()) return
    if (remaining(owner) < 192000) return reportStart('Not enough storage to start.')
    const path = account.userId + '-' + Date.now() + '.pcm'
    if (inu.fs.exists(path)) throw Error()
    const boost = stream ? localStorage.getItem('streamBoost') === 'on' : localStorage.getItem('voiceBoost') !== 'off'
    const s: Session = {
      boost,
      paths: [],
      owner,
      user: account.userId,
      path,
      blocks: 0,
      heard: false,
      session,
      checkpoint: localStorage.getItem('checkpoint') !== 'off',
      segmentStart: 0,
      savedClips: 0,
      retainedAudio: 0,
      videoEnabled: withVideo,
      mode,
      quality: setting('quality', sizes.length),
      encoding: {
        codec: codecs[setting('videoCodec', codecs.length)],
        fps: frames[setting('fps', frames.length)],
        videoRate: rates[setting('videoRate', rates.length)],
        audioRate: aac[setting('aacRate', aac.length)],
      },
      total: 0,
      part: 1,
      valid,
      capture: attach(owner, session, boost),
    }
    live = s
    openVideo(s)
    // Poll a little faster than the target. The PCM clock selects the frame slots.
    s.timer = setInterval(() => tick(s), s.movie && s.encoding.fps > 10
      ? Math.floor(800 / s.encoding.fps) : 100)
    rememberStatus(s.user, 'Recording started. If interrupted, check local files.')
    refreshStatus(s)
    attempt(() => toast(s.notified ? 'Waiting for audio…' : 'Notification unavailable. Check Call recorder status.'))
  } catch {
    if (live) finish('Recording interrupted.')
    else reportStart('Recording unavailable on this client.')
  } finally {
    pending = false
  }
}
async function toggle(s: Session) {
  if (live !== s || s.resuming) return
  try {
    if (!s.valid()) return finish(same(s.owner) ? 'Call or account changed.' : '')
    if (s.capture) {
      s.capture.close()
      append(s, true)
      s.capture = void 0
      s.movie?.pause()
    } else {
      if (s.session > 0) {
        s.resuming = true
        const id = await streamSession(s.owner)
        if (live !== s) return
        if (!s.valid()) return finish('Call or account changed.')
        s.session = id
      }
      s.capture = attach(s.owner, s.session, s.boost)
    }
    refreshStatus(s)
  } catch {
    if (live === s) finish('Cannot continue recording.')
  } finally {
    s.resuming = false
  }
}
async function manage(path: string) {
  const account = inu.account()
  if (!path.startsWith(account.userId + '-') || live) return
  const valid = () => !unloaded && !live && account.isCurrent() && account.userId === inu.account().userId
  let stage = 'file menu'
  const movie = path.endsWith('.mp4')
  let fileName = 'Call-' + path.split('-')[1].replace('.pcm', '.wav')
  try {
    const selected = await inu.ui.chooser({
      title: fileName,
      items: movie
        ? ['Save MP4 as…', 'Send to Saved Messages', 'Delete']
        : [
            'Play',
            'Save WAV as…',
            'Send to Saved Messages',
            'Delete',
            ...(api >= 29 ? ['Save WAV to Downloads', 'Save louder WAV to Downloads'] : []),
          ],
    })
    if (selected == null || !valid()) return
    const choice = selected + (movie ? 1 : 0)
    if (choice === 0) return play(path)
    if (choice === 3) {
      if (
        (await inu.ui.dialog({ title: 'Delete this local recording?', positive: 'Delete', negative: 'Cancel' })) ===
        'positive'
      ) {
        if (!valid()) return
        stopPlayer()
        inu.fs.rm(path)
        page.invalidate()
      }
      return
    }
    if (
      choice === 2 &&
      (await inu.ui.dialog({
        title: 'Upload this recording to your Telegram Saved Messages?',
        positive: 'Upload',
        negative: 'Cancel',
      })) !== 'positive'
    )
      return
    if (!valid()) return
    const louder = choice === 5 && !movie && api >= 29
    const download = (choice === 4 || louder) && !movie && api >= 29
    if (louder) fileName = fileName.replace('.wav', '-louder.wav')
    if (choice !== 1 && choice !== 2 && !download) return
    if (
      download &&
      ((await inu.ui.dialog({
        title: louder ? 'Save louder WAV to Downloads?' : 'Save WAV to Downloads?',
        message: 'Creates a copy in shared storage under Download/Call recorder. The original stays in this plugin.',
        positive: 'Save',
        negative: 'Cancel',
      })) !== 'positive' ||
        !valid())
    )
      return
    let content: { path: string } | Uint8Array = { path }
    if (!movie) {
      stage = 'reading audio'
      const size = Number(inu.fs.stat(path).size)
      const data = inu.fs.read(path)
      if (data.length !== size) throw Error('Incomplete read')
      stage = 'creating WAV'
      const pcm = recoverPcm(data)
      const wav = new Uint8Array(pcm.length + 44)
      wav.set(header(pcm.length))
      wav.set(pcm, 44)
      if (louder) {
        stage = 'balancing voice volume'
        attempt(() => toast('Adjusting volume…'))
        await louderWav(wav)
      }
      content = wav
    }
    if (!valid()) return
    if (choice === 2) {
      stage = 'sending to Saved Messages'
      await account.sendMedia('me', content, { fileName, asDocument: true })
      return
    }
    if (download && content instanceof Uint8Array) {
      stage = 'opening Android Downloads'
      const resolver = cls('org.telegram.messenger.ApplicationLoader')
        .getStaticField('applicationContext')
        .call('getContentResolver')
      const downloads = cls('android.provider.MediaStore$Downloads').getStaticField('EXTERNAL_CONTENT_URI')
      const Values = cls('android.content.ContentValues')
      const values = new Values()
      const put = (key: string, value: string) => values.call('put(Ljava/lang/String;Ljava/lang/String;)V', key, value)
      const pending = (v: JavaObject, n: number) =>
        v.call('put(Ljava/lang/String;Ljava/lang/Integer;)V', 'is_pending', n)
      put('_display_name', fileName)
      put('mime_type', 'audio/wav')
      put('relative_path', 'Download/Call recorder/')
      pending(values, 1)
      stage = 'creating Downloads entry'
      const uri = resolver.call('insert', downloads, values)
      if (!uri) throw Error('No entry')
      let published = false
      try {
        stage = 'writing WAV to Downloads'
        const out = resolver.call('openOutputStream', uri, 'w')
        if (!out) throw Error('No stream')
        try {
          for (let pos = 0; pos < content.length; pos += 65536) {
            out.call('write([B)V', content.slice(pos, pos + 65536))
          }
          out.call('flush')
        } finally {
          out.call('close')
        }
        stage = 'checking WAV size'
        const fd = resolver.call('openFileDescriptor', uri, 'r')
        if (!fd) throw Error('No descriptor')
        try {
          const length = Number(fd.call('getStatSize'))
          if (length >= 0 && length !== content.length) throw Error('Incomplete write')
        } finally {
          fd.call('close')
        }
        if (!valid()) return
        stage = 'publishing WAV to Downloads'
        const done = new Values()
        pending(done, 0)
        if (resolver.call('update', uri, done, null, null) !== 1) throw Error('Publish failed')
        published = true
      } finally {
        if (!published) attempt(() => resolver.call('delete', uri, null, null))
      }
      attempt(() => toast('Saved WAV in Download/Call recorder'))
      return
    }
    stage = 'opening Android save dialog'
    const options = { fileName, type: movie ? 'video/mp4' : 'audio/wav' }
    let saved
    try {
      saved = await inu.ui.saveFile(content, options)
    } catch (error) {
      if (!(content instanceof Uint8Array) || !valid()) throw error
      if (api >= 29 && (error as { code?: string })?.code === 'unsupported') {
        await inu.ui.dialog({
          title,
          message: 'Save as is unavailable. Select Save WAV to Downloads instead.',
          positive: 'OK',
        })
        return
      }
      stage = 'preparing temporary WAV'
      const temp = 'export-' + account.userId + '-' + Date.now() + '.wav'
      if (inu.fs.exists(temp)) throw Error('File exists')
      try {
        inu.fs.write(temp, content.subarray(0, 44))
        for (let i = 44; i < content.length; i += 262144) inu.fs.append(temp, content.subarray(i, i + 262144))
        if (Number(inu.fs.stat(temp).size) !== content.length) throw Error('Incomplete write')
        if (!valid()) return
        stage = 'saving WAV from temporary file'
        saved = await inu.ui.saveFile({ path: temp }, options)
      } finally {
        attempt(() => inu.fs.rm(temp))
      }
    }
    attempt(() => toast(saved ? 'Saved: ' + fileName : 'Save cancelled. Local file kept.'))
  } catch (e: any) {
    const code = String(e?.code || e?.name || 'error').slice(0, 48)
    const msg = 'Failed while ' + stage + ' (' + code + ').'
    attempt(() => toast(msg))
    if (!unloaded) {
      try {
        await inu.ui.dialog({ title: 'Call recorder', message: msg, positive: 'OK' })
      } catch {}
    }
  }
}
function disarm() {
  clearInterval(watching)
  watching = void 0
  armed = void 0
  if (!unloaded) page.invalidate()
}
async function arm(includeVideo = false) {
  if (live || pending || armed) return
  pending = true
  try {
    const user = inu.account().userId
    const peer = Number(await inu.ui.prompt({ title: 'Private caller’s numeric Telegram ID' }))
    if (!Number.isSafeInteger(peer) || peer <= 0 || user === peer) return
    const videoMode = includeVideo ? setting('layout', modes.length) : undefined
    const ok = await inu.ui.dialog({
      title: 'Record next private call with ' + peer + '?',
      message:
        (videoMode === undefined ? 'Audio only. ' : 'Audio and video: ' + modes[videoMode] + ' when available. ') +
        'Starts automatically on connection. Obtain permission first. No notice is sent. Expires in 15 minutes.',
      positive: 'Enable once',
      negative: 'Cancel',
    })
    if (ok !== 'positive' || unloaded || user !== inu.account().userId) return
    if (current()) return toast('Set up automatic recording before starting the call.')
    armed = { user, peer, videoMode, expires: Date.now() + 9e5 }
    toast('Auto-record ready for one matching call within 15 minutes.')
    watching = setInterval(() => {
      try {
        const a = armed
        if (!a || a.user !== inu.account().userId || Date.now() >= a.expires) return disarm()
        const owner = current()
        if (!owner || owner.call('getGroupCall') || owner.call('isConference')) return
        const id = Number(owner.call('getUser')?.getField('id'))
        if (!match(a, inu.account().userId, id, Date.now())) return
        disarm()
        void start(a)
      } catch {
        disarm()
      }
    }, 750)
    page.invalidate()
  } catch {
    toast('Cannot arm automatic recording.')
  } finally {
    pending = false
  }
}
const page = inu.ui.settingsPage({
  title,
  onClose: stopPlayer,
  items: () => {
    const s = live
    if (s)
      return [
        inu.ui.separator(displayStatus(s)),
        inu.ui.separator(
          s.notified ? 'Android notification posted' : 'Notification unavailable · check Android notification settings',
        ),
        inu.ui.button({ text: s.capture ? 'Pause' : 'Resume', onClick: () => toggle(s) }),
        inu.ui.button({
          text: 'Stop and save',
          onClick: () => {
            if (live === s) finish()
          },
        }),
      ]
    if (armed) {
      const kind = armed.videoMode === undefined ? 'Audio' : 'Audio + video'
      return [inu.ui.button({ text: 'Cancel auto-record for ' + armed.peer + ' · ' + kind, onClick: disarm })]
    }
    const items = [inu.ui.separator('Local recordings · MP4 or 5-minute audio parts')]
    attempt(() => {
      const status = localStorage.getItem('result.' + inu.account().userId)
      if (status) items.push(inu.ui.separator('Last result · ' + status))
    })
    items.push(
      inu.ui.button({
        text: 'Test notification',
        onClick: () => {
          const ok = notice('Notification test · No recording started', false, true)
          toast(ok ? 'Check the notification shade.' : 'Check Android notifications for entinyGram and Call recorder.')
        },
      }),
    )
    if (setupFailed) {
      items.push(
        inu.ui.separator(
          'Call hooks unavailable. Check unsafe.jvm and unsafe.xposed permissions, then reload the plugin.',
        ),
      )
    } else if (supported(api)) {
      items.push(inu.ui.separator('Manual: connect a call, minimize it and return here. Auto: set up before calling.'))
      items.push(
        inu.ui.check({
          id: 'voiceBoost',
          text: 'Boost both voices',
          checked: localStorage.getItem('voiceBoost') !== 'off',
          onChange: (v) => localStorage.setItem('voiceBoost', v ? 'on' : 'off'),
        }),
      )
      items.push(
        inu.ui.check({
          id: 'video',
          text: 'Include video in manual recordings',
          checked: localStorage.getItem('video') === 'on',
          onChange: (v) => localStorage.setItem('video', v ? 'on' : 'off'),
        }),
        picker('layout', 'Private call video', modes),
        picker('groupLayout', 'Group and conference video', modes),
        inu.ui.check({
          id: 'checkpoint',
          text: 'Save separate MP4 clips every minute for crash protection',
          checked: localStorage.getItem('checkpoint') !== 'off',
          onChange: (v) => localStorage.setItem('checkpoint', v ? 'on' : 'off'),
        }),
        picker(
          'quality',
          'Video quality',
          sizes.map((v) => v[0] + ' × ' + v[1]),
        ),
        picker('videoCodec', 'MP4 video codec', ['H.264', 'Auto · hardware HEVC or H.264', 'H.265 · H.264 fallback']),
        picker('fps', 'Target frame rate', frames.map(n => n + ' fps')),
        picker('videoRate', 'Video bitrate', rates.map(n => n ? n / 1000 + ' kbps' : 'By resolution')),
        picker('aacRate', 'MP4 audio · AAC-LC mono', aac.map(n => n / 1000 + ' kbps')),
        inu.ui.check({
          id: 'streamBoost',
          text: 'Boost stream audio with peak limiting',
          checked: localStorage.getItem('streamBoost') === 'on',
          onChange: (v) => localStorage.setItem('streamBoost', v ? 'on' : 'off'),
        }),
      )
      items.push(inu.ui.button({ text: 'Record current call or stream', onClick: () => start() }))
      items.push(inu.ui.button({ text: 'Auto-record next private call…', onClick: () => arm() }))
      items.push(inu.ui.button({ text: 'Auto-record with video once…', onClick: () => arm(true) }))
    } else items.push(inu.ui.separator('Current entinyGram plugins require Android 8 or later'))
    items.push(
      inu.ui.check({
        id: 'notice',
        text: 'Show saved recording notice',
        checked: localStorage.getItem('notice') !== 'off',
        onChange: (v) => localStorage.setItem('notice', v ? 'on' : 'off'),
      }),
    )
    try {
      items.push(inu.ui.separator('Plugin space left · ' +
        Math.floor((inu.fs.quota() - inu.fs.usage()) / 1048576) + ' MiB'))
      const user = inu.account().userId
      const prefix = user + '-'
      const entries = inu.fs.readdir('.')
      recoverCopies(user, entries)
      resumeCopies(user, entries, resumeVideo)
      const files = inu.fs
        .readdir('.')
        .filter((p) => p.startsWith(prefix) && /^\d+-\d+\.(pcm|mp4)$/.test(p))
        .sort((a, b) => Number(b.split('-')[1].split('.')[0]) - Number(a.split('-')[1].split('.')[0]))
      items.push(
        inu.ui.separator(files.length ? 'Local files: ' + files.length : 'No local recordings for this account.'),
      )
      if (files.length) items.push(inu.ui.button({ text: 'Stop playback', onClick: stopPlayer }))
      for (const p of files) {
        const date = new Date(Number(p.split('-')[1].split('.')[0]))
        items.push(
          inu.ui.button({
            text:
              date.toLocaleString() +
              (p.endsWith('.mp4') ? ' · MP4' : ' · ' + (inu.fs.stat(p).size / 32e3).toFixed(1) + ' s'),
            onClick: () => manage(p),
          }),
        )
      }
    } catch {
      items.push(inu.ui.separator('Cannot list recordings. Check sign-in and storage access.'))
    }
    return items
  },
})
inu.registerSettings(page)
let shortcutIcon: ReturnType<typeof inu.icons.svg> | undefined
attempt(() => {
  shortcutIcon = inu.icons.svg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" stroke="#E54848" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="6" fill="#E54848"/></svg>',
  )
})
function recorderShortcut(id: string) {
  return {
    id,
    text: () =>
      live
        ? live.capture
          ? '● Recording · Pause / Stop'
          : 'Recording paused · Resume / Stop'
        : armed
          ? 'Call recorder · Auto armed'
          : 'Call recorder · Manual / Auto',
    ...(shortcutIcon ? { icon: shortcutIcon } : {}),
    callback: () => {
      try {
        inu.ui.openPage(page)
      } catch {
        toast('Open Settings → Plugins → Call recorder')
      }
    },
  }
}
let shortcuts = 0
for (const method of ['registerGlobalAction', 'registerChatAction'] as const) {
  try {
    inu[method](recorderShortcut(method === 'registerGlobalAction' ? 'recorder-main' : 'recorder-chat'))
    shortcuts++
  } catch (e: any) {
    console.warn('Call recorder menu unavailable', method, String(e))
  }
}
attempt(() =>
  toast(
    setupFailed
      ? 'Call recorder: check permissions in plugin settings'
      : shortcuts
        ? 'Call recorder enabled · Open ☰ or ⋮ → Call recorder'
        : 'Call recorder enabled · Settings → Plugins → Call recorder',
  ),
)
inu.onUnload(() => {
  unloaded = true
  disarm()
  stopPlayer()
  finish()
})
