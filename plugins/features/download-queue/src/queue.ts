import type { Ref, Snapshot } from './storage.js'

export type Window = { start: number, end: number, text: string }

export function parseWindow(value: string): Window | null {
  const text = value.trim().replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) & 15))
  if (!text) return { start: 0, end: 1440, text }
  const match = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(text)
  if (!match) return null
  const start = +match[1] * 60 + +match[2]
  const end = +match[3] * 60 + +match[4]
  return start === end ? null : { start, end, text }
}

export function within({ start, end }: Window, minute: number) {
  return start < end ? minute >= start && minute < end : minute >= start || minute < end
}

export function key(message: inu.Message): string | null {
  if (!message.dialogId || (message.mediaType !== 'document' && message.mediaType !== 'music')) return null
  const media = message.media
  const doc = message.document
  if (media?._ !== 'messageMediaDocument' || media.ttl_seconds || doc?._ !== 'document'
    || !doc.id || doc.id === '0' || message.id <= 0) return null
  return doc.id
}

export interface Host {
  current: () => boolean
  minute: () => number
  wifi: () => boolean
  loading: (name: string) => boolean
  changed: () => void
  save?: (snapshot: Snapshot) => void
}

export class Queue {
  pending = new Map<string, Ref>()
  private live = new Map<string, inu.Message>()
  private inFlight?: Ref
  private resolving?: Ref
  active: string | null = null
  paused = false
  wifiOnly = true
  hours = parseWindow('')!
  failed = 0
  private timer?: ReturnType<typeof setTimeout>
  private disposed = false

  constructor(readonly account: inu.Account, private host: Host) {}

  restore(snapshot: Snapshot) {
    if (snapshot.user !== this.account.userId || this.disposed) return
    this.paused = snapshot.paused
    this.wifiOnly = snapshot.wifiOnly
    this.hours = parseWindow(snapshot.hours)!
    for (const ref of snapshot.files) this.pending.set(ref.document, ref)
    this.refresh(0, false)
  }

  private persist() {
    if (!this.host.save) return
    const files = [...this.pending.values()]
    if (this.inFlight) files.unshift(this.inFlight)
    this.host.save({
      user: this.account.userId, paused: this.paused, wifiOnly: this.wifiOnly,
      hours: this.hours.text, files,
    })
  }

  add(messages: readonly inu.Message[]) {
    if (this.disposed || !this.host.current()) return
    for (const message of messages) {
      const id = key(message)
      if (!id || id === this.active || !message.dialogId) continue
      this.pending.set(id, { dialog: message.dialogId, message: message.id, document: id })
      this.live.set(id, message)
    }
    this.refresh()
  }

  clear() {
    this.resolving = undefined
    this.pending.clear()
    this.live.clear()
    this.inFlight = undefined
    this.failed = 0
    this.refresh()
  }

  dispose() {
    this.disposed = true
    this.pending.clear()
    this.live.clear()
    this.inFlight = undefined
    clearTimeout(this.timer)
  }

  // A transfer already handed to Telegram owns its lifecycle. Keep the
  // active marker through pause/clear so new batches cannot overtake it.
  refresh(delay = 0, save = true) {
    clearTimeout(this.timer)
    if (this.disposed) return
    if (save) this.persist()
    if (!this.paused && !this.active && !this.resolving && this.pending.size)
      this.timer = setTimeout(() => this.tick(), delay)
    this.host.changed()
  }

  private tick() {
    if (this.disposed || this.paused || this.active || !this.pending.size) return
    if (!this.host.current()) {
      this.dispose()
      return
    }
    try {
      if (!within(this.hours, this.host.minute()) || (this.wifiOnly && !this.host.wifi())) {
        this.refresh(30000, false)
        return
      }
    } catch {
      // Fail closed on network or clock bridge errors.
      this.refresh(30000, false)
      return
    }
    const [id, ref] = this.pending.entries().next().value!
    const message = this.live.get(id)
    if (!message) {
      void this.resolve(ref)
      return
    }
    let started = false
    try {
      const file = this.account.getMessageFile(message)
      if (!file?.exists && key(message) === id) {
        const name = file?.path.split('/').pop()
        if (name && this.host.loading(name)) {
          this.refresh(3000, false)
          return
        }
        this.pending.delete(id)
        this.live.delete(id)
        this.active = id
        this.inFlight = ref
        this.account.downloadMediaToFile(message).then(
          () => this.finish(false),
          () => this.finish(true),
        )
        started = true
      }
    } catch {
      this.failed++
    }
    if (started) {
      this.host.changed()
      return
    }
    this.inFlight = undefined
    this.active = null
    this.pending.delete(id)
    this.live.delete(id)
    this.refresh(16)
  }

  // Resolve only the head, after network/time checks. A lookup can outlive
  // clear, logout or a replacement of the same document from another chat.
  private async resolve(ref: Ref) {
    this.resolving = ref
    let retry = false
    const same = () => !this.disposed && this.host.current() && this.pending.get(ref.document) === ref
    try {
      const message = this.account.getMessagesCached(ref.dialog, ref.message)
        ?? await this.account.getMessages(ref.dialog, ref.message)
      if (!same()) return
      if (message && message.id === ref.message && message.dialogId === ref.dialog && key(message) === ref.document) {
        this.live.set(ref.document, message)
      } else {
        this.pending.delete(ref.document)
        this.failed++
        this.persist()
      }
    } catch {
      retry = same()
    } finally {
      if (this.resolving === ref) {
        this.resolving = undefined
        this.refresh(retry ? 30000 : 0, false)
      }
    }
  }

  private finish(failed: boolean) {
    if (this.disposed) return
    this.inFlight = undefined
    this.active = null
    if (failed) this.failed++
    this.refresh()
  }
}
