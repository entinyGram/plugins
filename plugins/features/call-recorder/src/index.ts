import { video } from './video.js'
import { isStream, streamSession } from './stream.js'
import { match, type Arm } from './arm.js'
import { block, header, partBlocks, supported } from './audio.js'
import { attach, current, same } from './capture.js'

const api = Number(inu.jvm.cls('android.os.Build$VERSION').getStaticField('SDK_INT'))
const title = 'Call recorder'
const toast = (message: string) => inu.ui.toast(message)
type Session = {
  owner: JavaObject
  user: number
  path: string
  blocks: number
  capture?: ReturnType<typeof attach>
  timer?: number
  heard: boolean
  resuming?: boolean
  session: number
  videoEnabled: boolean
  movie?: ReturnType<typeof video>
  total: number
  part: number
  valid: () => boolean
}
let live: Session | undefined
let pending = false
let armed: Arm | undefined
let watching: number | undefined
let videoNext = false
let unloaded = false
let player: JavaObject | undefined
let playTimer: number | undefined

function stopPlayer() {
  clearInterval(playTimer)
  playTimer = undefined
  try { player?.call('release') } catch {}
  player = undefined
}

function play(path: string) {
  stopPlayer()
  if (live || current()) return toast('End the call before playback.')
  try {
    const pcm = inu.fs.read(path)
    header(pcm.length)
    const track = new (inu.jvm.cls('android.media.AudioTrack'))(3, 16000, 4, 2, 16000, 1)
    player = track
    let pos = 0, stalls = 0, lastHead = -1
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
      } catch { stopPlayer(); toast('Playback stopped.') }
    }, 100)
  } catch { stopPlayer(); toast('Cannot play this recording.') }
}

function detachVideo(s: Session) {
  const movie = s.movie
  s.movie = undefined
  if (movie) {
    let ok = false
    try { ok = movie.close() } catch {}
    if (!ok && !unloaded) toast('Could not finish the video. Check the audio files.')
  }
}

function openVideo(s: Session) {
  if (!s.videoEnabled) return
  try {
    const name = s.user + '-' + Date.now() + '.mp4'
    if (inu.fs.exists(name)) throw Error('Name collision')
    s.movie = video(s.owner, s.session > 0, name)
  } catch {
    s.videoEnabled = false
    toast('Video unavailable. Continuing with audio only.')
  }
}

function append(s: Session, final = false) {
  if (!s.capture) return
  const bytes = s.capture.read(300, final)
  s.heard ||= s.capture.heard()
  if (!bytes.length) return
  for (let pos = 0; pos < bytes.length;) {
    if (s.blocks === partBlocks) {
      s.blocks = 0
      s.path = s.user + '-' + Date.now() + '.pcm'
      if (inu.fs.exists(s.path)) throw Error('Name collision')
    }
    const chunk = bytes.subarray(pos, pos + (partBlocks - s.blocks) * block)
    if (s.blocks) inu.fs.append(s.path, chunk)
    else inu.fs.write(s.path, chunk)
    s.blocks += chunk.length / block
    s.total += chunk.length / block
    pos += chunk.length
  }
  if (s.movie) {
    try { s.movie.push(bytes) } catch {
      s.videoEnabled = false
      detachVideo(s)
      toast('Video stopped. Audio continues.')
    }
  }
}

function finish(reason = '') {
  const s = live
  if (!s) return
  live = undefined
  clearInterval(s.timer)
  try {
    s.capture?.close()
    if (!reason) append(s, true)
  } catch { reason = 'Capture interrupted.' }
  finally { detachVideo(s) }
  try {
    if (!s.total || !s.heard) {
      if (s.blocks && inu.fs.exists(s.path)) inu.fs.rm(s.path)
      reason ||= 'No call audio recorded.'
    } else if (localStorage.getItem('notice') !== 'off') reason += ' Recording saved locally.'
  } finally {
    if (!unloaded) {
      if (reason) toast(reason.trim())
      page.invalidate()
    }
  }
}

function tick(s: Session) {
  if (live !== s) return
  try {
    if (!s.valid()) return finish(same(s.owner) ? 'Call or account changed.' : '')
    if (s.capture && !s.capture.active()) return finish()
    append(s)
    if (s.capture && s.total >= s.part * 6000) {
      s.part++
      toast('● Still recording. Open Call recorder to stop.')
    }
    if (s.capture && inu.fs.quota() - inu.fs.usage() < 64000) finish('Storage limit reached.')
  } catch { finish('Recording stopped. Check audio support and storage.') }
}

async function start(auto?: Arm) {
  if (pending || live || unloaded || armed) return
  pending = true
  stopPlayer()
  try {
    const owner = current()
    const account = inu.account()
    if (!owner || owner.call('getAccount') !== account.id)
      return toast('Open an active call or stream on this account first.')
    if (inu.fs.quota() - inu.fs.usage() < 64000) return toast('Export and delete old recordings first.')
    const peer = owner.call('getGroupCall') == null ? owner.call('getUser') : null
    const peerId = peer ? Number(peer.getField('id')) : 0
    if (auto && !match(auto, account.userId, peerId, Date.now())) return
    const withVideo = !auto && videoNext
    const stream = isStream(owner)
    if (auto && (stream || owner.call('isConference'))) return
    const group = !!owner.call('getGroupCall')
    const conference = !!owner.call('isConference')
    const announce = !stream && !group && !conference
    if (announce && (!Number.isSafeInteger(peerId) || peerId <= 0)) return toast('Could not identify the private call.')
    // The service object can survive a transition to a conference.
    const valid = () => !unloaded && same(owner) && account.isCurrent()
      && account.userId === inu.account().userId && owner.call('getAccount') === account.id
      && isStream(owner) === stream
      && !!owner.call('getGroupCall') === group
      && !!owner.call('isConference') === conference
      && (!announce || Number(owner.call('getUser')?.getField('id')) === peerId)
    const decision = auto ? 'positive' : await inu.ui.dialog({
      title: 'Record this call?',
      message: 'Recording continues until stopped or storage runs out. ' + (withVideo ? 'Includes remote video when available. ' : 'Audio only. ')
        + (announce ? 'The other caller will receive a notice. No reply is required.' : 'Group and stream notices are not sent automatically. Inform participants before recording.'),
      positive: 'Start recording', negative: 'Cancel',
    })
    if (decision !== 'positive' || !valid()) return
    if (announce) {
      try {
        await account.sendMessage(peerId, withVideo ? 'I am starting an audio and video recording of this call.' : 'I am starting an audio recording of this call.', { optimistic: false })
      } catch {
        return toast('Could not send the notice. Recording did not start.')
      }
      if (!valid()) return
    }
    if (auto && (!match(auto, account.userId, Number(owner.call('getUser')?.getField('id')), Date.now())
      || owner.call('isConference') || owner.call('getGroupCall'))) return
    const session = stream ? await streamSession(owner) : 0
    if (!valid()) return
    if (inu.fs.quota() - inu.fs.usage() < 64000) return toast('Not enough storage to start.')
    const path = account.userId + '-' + Date.now() + '.pcm'
    if (inu.fs.exists(path)) throw Error()
    const s: Session = { owner, user: account.userId, path, blocks: 0, heard: false, session, videoEnabled: withVideo, total: 0, part: 1, valid, capture: attach(owner, session) }
    live = s
    videoNext = false
    openVideo(s)
    s.timer = setInterval(() => tick(s), 100)
    toast(s.movie ? '● Recording audio and video' : '● Recording audio')
    page.invalidate()
  } catch {
    if (live) finish('Recording interrupted.')
    else toast('Recording unavailable on this client.')
  } finally { pending = false }
}

async function toggle(s: Session) {
  if (live !== s || s.resuming) return
  try {
    if (!s.valid()) return finish(same(s.owner) ? 'Call or account changed.' : '')
    if (s.capture) {
      s.capture.close()
      append(s, true)
      s.capture = undefined
      detachVideo(s)
    } else {
      if (s.session > 0) {
        s.resuming = true
        const id = await streamSession(s.owner)
        if (live !== s) return
        if (!s.valid()) return finish('Call or account changed.')
        s.session = id
      }
      s.capture = attach(s.owner, s.session)
      openVideo(s)
    }
    page.invalidate()
  } catch {
    if (live === s) finish('Cannot continue recording.')
  } finally { s.resuming = false }
}

async function manage(path: string) {
  const account = inu.account()
  if (!path.startsWith(account.userId + '-') || live) return
  const valid = () => !unloaded && !live && account.isCurrent() && account.userId === inu.account().userId
  const movie = path.endsWith('.mp4')
  const fileName = 'Call-' + path.split('-')[1].replace('.pcm', '.wav')
  try {
    const selected = await inu.ui.chooser({
      title: fileName, items: movie ? ['Save MP4 as…', 'Send to Saved Messages', 'Delete'] : ['Play', 'Save WAV as…', 'Send to Saved Messages', 'Delete'],
    })
    if (selected == null || !valid()) return
    const choice = selected + (movie ? 1 : 0)
    if (choice === 0) return play(path)
    if (choice === 3) {
      if (await inu.ui.dialog({ title: 'Delete this local recording?', positive: 'Delete', negative: 'Cancel' }) === 'positive') {
        if (!valid()) return
        stopPlayer()
        inu.fs.rm(path)
        page.invalidate()
      }
      return
    }
    if (choice === 2 && await inu.ui.dialog({
      title: 'Upload this recording to your Telegram Saved Messages?', positive: 'Upload', negative: 'Cancel',
    }) !== 'positive') return
    if (!valid()) return
    if (movie) {
      if (choice === 1) await inu.ui.saveFile({ path }, { fileName, type: 'video/mp4' })
      if (choice === 2) await account.sendMedia('me', { path }, { fileName, asDocument: true })
      return
    }
    const data = inu.fs.read(path)
    const wav = new Blob([header(data.length), data], { type: 'audio/wav' })
    if (choice === 1) await inu.ui.saveFile(wav, { fileName, type: 'audio/wav' })
    else if (choice === 2) await account.sendMedia('me', wav, { fileName, asDocument: true })
  } catch { toast('Could not complete the recording action.') }
}

function disarm() {
  clearInterval(watching)
  watching = undefined
  armed = undefined
  if (!unloaded) page.invalidate()
}

async function arm() {
  if (live || pending || armed) return
  pending = true
  try {
    const user = inu.account().userId
    const peer = Number(await inu.ui.prompt({ title: 'Private caller’s numeric Telegram ID' }))
    if (!Number.isSafeInteger(peer) || peer <= 0 || user === peer) return
    const ok = await inu.ui.dialog({
      title: 'Record next private call with ' + peer + '?',
      message: 'Audio starts automatically after a chat notice is sent. No reply is required. Expires in 15 minutes. No video.',
      positive: 'Enable once', negative: 'Cancel',
    })
    if (ok !== 'positive' || unloaded || user !== inu.account().userId || current()) return
    armed = { user, peer, expires: Date.now() + 900000 }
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
      } catch { disarm() }
    }, 750)
    page.invalidate()
  } catch { toast('Cannot arm automatic recording.') } finally { pending = false }
}

const page = inu.ui.settingsPage({
  title, onClose: stopPlayer,
  items: () => {
    const s = live
    if (s) return [
      inu.ui.separator(s.capture ? (s.movie ? '● Recording audio and video' : '● Recording audio') : 'Paused'),
      inu.ui.button({ text: s.capture ? 'Pause' : 'Resume', onClick: () => toggle(s) }),
      inu.ui.button({ text: 'Stop and save', onClick: () => { if (live === s) finish() } }),
    ]
    if (armed) return [inu.ui.button({ text: 'Cancel auto-record for ' + armed.peer, onClick: disarm })]
    const items = [inu.ui.separator('Local recordings · audio split every 5 minutes')]
    if (supported(api)) {
      items.push(inu.ui.check({ id: 'video', text: 'Include remote video in next recording', checked: videoNext, onChange: v => { videoNext = v } }))
      items.push(inu.ui.button({ text: 'Record current call or stream', onClick: () => start() }))
      items.push(inu.ui.button({ text: 'Auto-record next private call…', onClick: arm }))
    }
    else items.push(inu.ui.separator('Current entinyGram plugins require Android 8 or later'))
    items.push(inu.ui.check({
      id: 'notice', text: 'Show saved recording notice', checked: localStorage.getItem('notice') !== 'off',
      onChange: v => localStorage.setItem('notice', v ? 'on' : 'off'),
    }))
    try {
      const prefix = inu.account().userId + '-'
      const files = inu.fs.readdir('.').filter(p => p.startsWith(prefix) && /^\d+-\d+\.(pcm|mp4)$/.test(p)).reverse()
      if (files.length) items.push(inu.ui.button({ text: 'Stop playback', onClick: stopPlayer }))
      for (const p of files) {
        const date = new Date(Number(p.split('-')[1].split('.')[0]))
        items.push(inu.ui.button({ text: date.toLocaleString() + (p.endsWith('.mp4') ? ' · MP4' : ' · ' + Math.ceil(inu.fs.stat(p).size / 32000) + ' s'), onClick: () => manage(p) }))
      }
    } catch { items.push(inu.ui.separator('Sign in to access your recordings.')) }
    return items
  },
})
inu.registerSettings(page)
inu.onUnload(() => { unloaded = true; disarm(); stopPlayer(); finish() })
