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
  if (message.mediaType !== 'document' && message.mediaType !== 'music') return null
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
}

export class Queue {
  pending = new Map<string, inu.Message>()
  active: string | null = null
  paused = false
  wifiOnly = true
  hours = parseWindow('')!
  failed = 0
  private timer?: ReturnType<typeof setTimeout>
  private disposed = false

  constructor(readonly account: inu.Account, private host: Host) {}

  add(messages: readonly inu.Message[]) {
    if (this.disposed || !this.host.current()) return
    for (const message of messages) {
      const id = key(message)
      if (id && id !== this.active) this.pending.set(id, message)
    }
    this.refresh()
  }

  clear() {
    this.pending.clear()
    this.failed = 0
    this.refresh()
  }

  dispose() {
    this.disposed = true
    this.pending.clear()
    clearTimeout(this.timer)
  }

  // A transfer already handed to Telegram owns its lifecycle. Keep the
  // active marker through pause/clear so new batches cannot overtake it.
  refresh(delay = 0) {
    clearTimeout(this.timer)
    if (this.disposed) return
    if (!this.paused && !this.active && this.pending.size)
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
        this.refresh(30000)
        return
      }
    } catch {
      // Fail closed on network or clock bridge errors.
      this.refresh(30000)
      return
    }
    const [id, message] = this.pending.entries().next().value!
    let started = false
    try {
      const file = this.account.getMessageFile(message)
      if (!file?.exists && key(message) === id) {
        const name = file?.path.split('/').pop()
        if (name && this.host.loading(name)) {
          this.refresh(3000)
          return
        }
        this.pending.delete(id)
        this.active = id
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
    this.active = null
    this.pending.delete(id)
    this.refresh(16)
  }

  private finish(failed: boolean) {
    if (this.disposed) return
    this.active = null
    if (failed) this.failed++
    this.refresh()
  }
}
