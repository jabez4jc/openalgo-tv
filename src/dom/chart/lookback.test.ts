import { lookbackDays } from './lookback'

// OpenAlgo web's table (frontend/src/lib/trading/intervals.ts), every branch.
test.each([
  ['1s', 2],
  ['30s', 2],
  ['1m', 7],
  ['2m', 30],
  ['5m', 30],
  ['6m', 60],
  ['15m', 60],
  ['16m', 120],
  ['30m', 120],
  ['60m', 120],
  ['1h', 180],
  ['4h', 180],
  ['D', 1095],
  ['W', 1825],
  ['M', 3650],
  ['nonsense', 30],
  ['', 30],
])('lookbackDays(%s) is %d', (interval, days) => {
  expect(lookbackDays(interval)).toBe(days)
})

test('custom day, week and month frames scale with their count and are bounded at 30 years', () => {
  expect(lookbackDays('2D')).toBe(3 * 365 * 2)
  expect(lookbackDays('100D')).toBe(30 * 365)
  expect(lookbackDays('2W')).toBe(5 * 365 * 2)
  expect(lookbackDays('10W')).toBe(30 * 365)
  // months: never under 10 years, then count * 31 * 40 days, bounded
  expect(lookbackDays('2M')).toBe(3650)
  expect(lookbackDays('3M')).toBe(3 * 31 * 40)
  expect(lookbackDays('8M')).toBe(8 * 31 * 40)
  expect(lookbackDays('100M')).toBe(30 * 365)
})
