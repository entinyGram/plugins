// Only compare completed handshakes from the same scan.
export function fastest(results: Map<string, number>, current: string, elapsed: number) {
  let best = ''
  let delay = Infinity
  for (const [line, ms] of results) {
    if (ms < delay) {
      best = line
      delay = ms
    }
  }
  const previous = results.get(current)
  if (previous !== undefined && (elapsed < 600000 || previous - delay < Math.max(50, previous * 0.2)))
    return current
  return best
}
