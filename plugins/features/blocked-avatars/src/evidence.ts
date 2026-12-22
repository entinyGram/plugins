// Adapted from the signals in Blocked User Guesser 9.2.0 by @NotLunaChan.
// Scores rank observations. They are not probabilities.
export interface Snapshot {
  at: number
  status: string
  online: number
  photo: string
  bio: boolean
  common: boolean
}

export interface Evidence {
  name: string
  history: Snapshot[]
  pending: number
  sent: number
  read: number
  excluded: boolean
  touched: number
}

export function assess(record: Evidence, threshold: number, now: number) {
  const first = record.history[0]
  const last = record.history.at(-1)
  const reasons: string[] = []
  let points = 0
  function add(value: number, label: string) {
    points += value
    reasons.push(label)
  }
  if (last && first && !record.excluded) {
    const hidden = last.status === 'userStatusEmpty'
    if (hidden) add(10, 'No status')
    if (!last.photo) add(15, 'No photo')
    if (!last.bio) add(10, 'No bio')
    if (!last.common) add(5, 'No mutual chats')
    if (hidden && !last.photo) add(last.bio ? 20 : 35, 'Multiple fields hidden')
    if (last.status === 'userStatusOnline') add(-30, 'Online')
    if (last.status === 'userStatusRecently') add(-10, 'Recently active')
    if (last.status === 'userStatusLastWeek') add(5, 'Last week')
    if (last.status === 'userStatusLastMonth') add(15, 'Last month')
    if (last.photo && last.bio) add(-10, 'Photo and bio visible')
    if (last.status === 'userStatusOffline' && last.online > 0) {
      const days = (now - last.online) / 86400
      if (days >= 3) add(days >= 60 ? 30 : days >= 30 ? 25 : days >= 7 ? 15 : 8, 'Long absence')
    }
    if (!last.photo && record.history.some(s => s.photo)) add(30, 'Photo disappeared')
    if (!last.bio && record.history.some(s => s.bio)) add(20, 'Bio disappeared')
    const days = (last.at - first.at) / 86400
    if (days >= 3 && last.online && record.history.every(s => s.online === last.online))
      add(25, 'Unchanged last seen')
    if (days >= 14 && last.photo && record.history.every(s => s.photo === last.photo))
      add(15, 'Unchanged photo')
    const hours = (now - record.sent) / 3600
    if (record.pending >= 2 && hours >= 12)
      add(hours >= 72 ? 35 : hours >= 48 ? 30 : hours >= 24 ? 20 : 10, 'No observed read receipt')
  }
  const score = Math.max(0, Math.min(100, points))
  return { score, reasons, flagged: record.history.length >= 2 && score >= threshold && !record.excluded }
}
