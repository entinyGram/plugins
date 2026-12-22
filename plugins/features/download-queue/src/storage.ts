import { parseWindow } from './queue.js'

export interface Ref {
  dialog: number
  message: number
  document: string
}

export interface Snapshot {
  user: number
  paused: boolean
  wifiOnly: boolean
  hours: string
  files: Ref[]
}

export const storageKey = (slot: number) => 'queue.v1.' + slot

export function decode(raw: string, user: number): Snapshot | null {
  try {
    const data = JSON.parse(raw) as Snapshot
    if (data.user !== user || typeof data.paused !== 'boolean' || typeof data.wifiOnly !== 'boolean'
      || typeof data.hours !== 'string' || !parseWindow(data.hours) || !Array.isArray(data.files)) return null
    if (!data.files.every(f => Number.isSafeInteger(f.dialog) && f.dialog !== 0
      && Number.isSafeInteger(f.message) && f.message > 0
      && typeof f.document === 'string' && /^-?[1-9]\d*$/.test(f.document))) return null
    return data
  } catch { return null }
}
