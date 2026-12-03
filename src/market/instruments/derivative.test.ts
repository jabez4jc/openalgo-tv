// A contract as both screens and the chart name it (Milestone 3, task 3b): the underlying, then the
// strike and side (or FUT), then a compact expiry with the year only when it is not within the next
// twelve months. Moved from the chart's symbolLabel, whose outputs stay the same (copy.test.ts).
import { derivativeOf } from './derivative'

/** Tuesday 2026-12-01 10:42:13 IST (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)

beforeEach(() => jest.useFakeTimers({ now: NOW }))
afterEach(() => jest.useRealTimers())

test.each([
  ['NIFTY02DEC2626000CE', { underlying: 'NIFTY', contract: '26000 CE 2 Dec' }],
  ['NIFTY29DEC26FUT', { underlying: 'NIFTY', contract: 'FUT 29 Dec' }],
  ['NIFTY02DEC2726000CE', { underlying: 'NIFTY', contract: '26000 CE 2 Dec 2027' }],
  ['NATURALGAS26DEC26325.5CE', { underlying: 'NATURALGAS', contract: '325.5 CE 26 Dec' }],
  ['BAJAJ-AUTO30DEC2610000CE', { underlying: 'BAJAJ-AUTO', contract: '10000 CE 30 Dec' }],
])('%s is %o', (symbol, parsed) => {
  expect(derivativeOf(symbol)).toEqual(parsed)
  expect(derivativeOf(symbol, NOW)).toEqual(parsed)
})

test.each([
  'RELIANCE',
  // 31 February is no date
  'NIFTY31FEB2626000CE',
  'NIFTY',
  'M&M',
  '',
])('%s is not a contract: null', (symbol) => {
  expect(derivativeOf(symbol)).toBeNull()
})

test('the year shows from twelve months on, and for an expiry already past', () => {
  expect(derivativeOf('NIFTY30NOV2726000CE')?.contract).toBe('26000 CE 30 Nov')
  expect(derivativeOf('NIFTY01DEC2726000CE')?.contract).toBe('26000 CE 1 Dec 2027')
  expect(derivativeOf('NIFTY24NOV2626000CE')?.contract).toBe('26000 CE 24 Nov 2026')
  // a later clock moves the window
  expect(derivativeOf('NIFTY01DEC2726000CE', Date.UTC(2026, 11, 2, 5))?.contract).toBe(
    '26000 CE 1 Dec',
  )
})
