export type Arm = { user: number, peer: number, expires: number }
export function match(arm: Arm, user: number, peer: number, now: number) {
  return arm.user === user && now < arm.expires && arm.peer === peer && peer > 0
}
