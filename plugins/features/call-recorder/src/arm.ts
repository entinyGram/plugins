export type Arm = { user: number, peer: number, expires: number, videoMode?: number }
export function match(arm: Arm, user: number, peer: number, now: number) {
  return Number.isSafeInteger(user) && user > 0 && Number.isSafeInteger(peer) && peer !== user
    && arm.user === user && now < arm.expires && arm.peer === peer && peer > 0
}
