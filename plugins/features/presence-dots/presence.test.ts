import { expect, test } from 'bun:test'
import { formatDuration, parseColor, parseDuration, presenceRule } from './src/presence'

const rules = [
  { seconds: 20 * 60, style: '#FFC107' },
  { seconds: 60 * 60, style: 'Hidden' },
  { seconds: 120 * 60, style: '#38A169' },
]

test('online expires even when the cached status type stays online', () => {
  expect(presenceRule(true, false, 100, 99, rules)).toBe('online')
  expect(presenceRule(true, false, 100, 100, rules)).toBeNull()
  expect(presenceRule(true, false, 100, 1300, rules)).toBeNull()
})

test('exact offline times match the first upper bound or the older rule', () => {
  const match = (age: number) => presenceRule(false, true, 100, 100 + age, rules)
  expect(match(1200)).toBe(rules[0])
  expect(match(1201)).toBe(rules[1])
  expect(match(3601)).toBe(rules[2])
  expect(match(7200)).toBe(rules[2])
  expect(match(7201)).toBe('older')
  expect(presenceRule(false, true, 100, 100, [])).toBe('older')
})

test('unknown and invalid last-seen times do not match', () => {
  expect(presenceRule(false, false, 100, 101, rules)).toBeNull()
  expect(presenceRule(false, true, 0, 100, rules)).toBeNull()
  expect(presenceRule(false, true, 101, 100, rules)).toBeNull()
})

test('time rules accept positive minutes, hours and days', () => {
  expect(parseDuration('120')).toBe(7200)
  expect(parseDuration('2 h')).toBe(7200)
  expect(parseDuration('7d')).toBe(604800)
  expect(parseDuration('0h')).toBeNull()
  expect(parseDuration('never')).toBeNull()
  expect(formatDuration(7200)).toBe('2h')
})

test('custom colors accept six hexadecimal digits', () => {
  expect(parseColor(' #2196f3 ')).toBe(0xFF2196F3 | 0)
  expect(parseColor('123456')).toBe(0xFF123456 | 0)
  expect(parseColor('#123')).toBeNull()
  expect(parseColor(null)).toBeNull()
})
