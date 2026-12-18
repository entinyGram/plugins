import { block, header, limit, supported } from './audio.js'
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
}
let live: Session | undefined
let pending = false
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
    let pos = 0
    track.call('play')
    playTimer = setInterval(() => {
      try {
        if (inu.account().userId !== Number(path.split('-')[0]) || current()) return stopPlayer()
        if (pos === pcm.length) {
          if (track.call('getPlaybackHeadPosition') >= pos / 2) stopPlayer()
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

function append(s: Session, final = false) {
  if (!s.capture) return
  const bytes = s.capture.read(limit - s.blocks, final)
  s.heard ||= s.capture.heard()
  if (!bytes.length) return
  if (inu.fs.exists(s.path)) inu.fs.append(s.path, bytes)
  else inu.fs.write(s.path, bytes)
  s.blocks += bytes.length / block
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
  try {
    if (!s.blocks || !s.heard) {
      if (inu.fs.exists(s.path)) inu.fs.rm(s.path)
      reason ||= 'No call audio recorded.'
    } else if (localStorage.getItem('notice') !== 'off') {
      reason += ' Recording saved locally.'
    }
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
    if (!same(s.owner) || inu.account().userId !== s.user || (s.capture && !s.capture.active())) return finish()
    append(s)
    if (s.blocks >= limit) finish('10 minute limit reached.')
    else if (s.blocks && s.capture && inu.fs.quota() - inu.fs.usage() < 64000) finish('Storage limit reached.')
  } catch { finish('Recording stopped. Check audio support and storage.') }
}

async function start() {
  if (pending || live || unloaded) return
  pending = true
  stopPlayer()
  try {
    const owner = current()
    const account = inu.account()
    if (!owner || owner.call('getAccount') !== account.id || owner.getField('isRtmpStream'))
      return toast('Open an active WebRTC call on this account first.')
    if (inu.fs.quota() - inu.fs.usage() < 64000) return toast('Export and delete old recordings first.')
    const peer = owner.call('getGroupCall') == null ? owner.call('getUser') : null
    const peerId = peer ? Number(peer.getField('id')) : 0
    const announce = localStorage.getItem('announce') === 'on' && Number.isSafeInteger(peerId) && peerId > 0
    const consent = await inu.ui.dialog({
      title: 'Record this call?',
      message: 'Tell everyone and obtain their consent first. This captures call audio locally for up to 10 minutes. '
        + (announce ? 'A recording notice will be sent to the other caller.' : 'No chat notice will be sent.'),
      positive: 'Everyone agreed', negative: 'Cancel',
    })
    if (consent !== 'positive' || unloaded || !same(owner) || !account.isCurrent() || inu.account().userId !== account.userId) return
    if (announce) {
      try {
        await account.sendMessage(peerId, 'With your consent, I am starting an audio recording of this call.', { optimistic: false })
      } catch {
        return toast('Could not send the notice. Recording did not start.')
      }
      if (unloaded || !same(owner) || !account.isCurrent() || inu.account().userId !== account.userId) return
    }
    const path = account.userId + '-' + Date.now() + '.pcm'
    if (inu.fs.exists(path)) throw Error()
    const s: Session = { owner, user: account.userId, path, blocks: 0, heard: false, capture: attach(owner) }
    live = s
    s.timer = setInterval(() => tick(s), 100)
    toast('Recording call audio. Return here to pause or stop.')
    page.invalidate()
  } catch {
    if (live) finish('Recording interrupted.')
    else toast('Recording unavailable on this client.')
  } finally { pending = false }
}

function toggle(s: Session) {
  if (live !== s) return
  try {
    if (!same(s.owner) || inu.account().userId !== s.user) return finish()
    if (s.capture) {
      s.capture.close()
      append(s, true)
      s.capture = undefined
    } else {
      s.capture = attach(s.owner)
    }
    page.invalidate()
  } catch { finish('Cannot continue recording.') }
}

async function manage(path: string) {
  const account = inu.account()
  if (!path.startsWith(account.userId + '-') || live) return
  const fileName = 'Call-' + path.split('-')[1].replace('.pcm', '.wav')
  try {
    const choice = await inu.ui.chooser({
      title: fileName, items: ['Play', 'Save WAV as…', 'Send to Saved Messages', 'Delete'],
    })
    if (choice == null || unloaded || live || !account.isCurrent()) return
    if (account.userId !== inu.account().userId) return
    if (choice === 0) return play(path)
    if (choice === 3) {
      if (await inu.ui.dialog({ title: 'Delete this local recording?', positive: 'Delete', negative: 'Cancel' }) === 'positive') {
        stopPlayer()
        inu.fs.rm(path)
        page.invalidate()
      }
      return
    }
    if (choice === 2 && await inu.ui.dialog({
      title: 'Upload this recording to your Telegram Saved Messages?', positive: 'Upload', negative: 'Cancel',
    }) !== 'positive') return
    if (unloaded || !account.isCurrent() || account.userId !== inu.account().userId) return
    const data = inu.fs.read(path)
    const wav = new Blob([header(data.length), data], { type: 'audio/wav' })
    if (choice === 1) await inu.ui.saveFile(wav, { fileName, type: 'audio/wav' })
    else if (choice === 2) await account.sendMedia('me', wav, { fileName, asDocument: true })
  } catch { toast('Could not complete the recording action.') }
}

const page = inu.ui.settingsPage({
  title, onClose: stopPlayer,
  items: () => {
    const s = live
    if (s) return [
      inu.ui.separator(s.capture ? '● Recording audio' : 'Paused'),
      inu.ui.button({ text: s.capture ? 'Pause' : 'Resume', onClick: () => toggle(s) }),
      inu.ui.button({ text: 'Stop and save', onClick: () => finish() }),
    ]
    const items = [inu.ui.separator('Audio only · 10 min per recording · local storage')]
    if (supported(api)) items.push(inu.ui.button({ text: 'Record current call', onClick: start }))
    else items.push(inu.ui.separator('Android 6 or later required'))
    items.push(inu.ui.check({
      id: 'announce', text: 'Send a recording notice in private calls', checked: localStorage.getItem('announce') === 'on',
      onChange: v => localStorage.setItem('announce', v ? 'on' : 'off'),
    }))
    items.push(inu.ui.check({
      id: 'notice', text: 'Show saved recording notice', checked: localStorage.getItem('notice') !== 'off',
      onChange: v => localStorage.setItem('notice', v ? 'on' : 'off'),
    }))
    try {
      const prefix = inu.account().userId + '-'
      const files = inu.fs.readdir('.').filter(p => p.startsWith(prefix) && /^\d+-\d+\.pcm$/.test(p)).reverse()
      if (files.length) items.push(inu.ui.button({ text: 'Stop playback', onClick: stopPlayer }))
      for (const p of files) {
        const date = new Date(Number(p.split('-')[1].split('.')[0]))
        items.push(inu.ui.button({ text: date.toLocaleString() + ' · ' + Math.ceil(inu.fs.stat(p).size / 32000) + ' s', onClick: () => manage(p) }))
      }
    } catch { items.push(inu.ui.separator('Sign in to access your recordings.')) }
    return items
  },
})
inu.registerSettings(page)
inu.onUnload(() => { unloaded = true; stopPlayer(); finish() })
