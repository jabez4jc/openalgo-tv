// Which option chain a symbol opens (TV design 5.4, "Where it opens"; Milestone 3, task 7): the
// active pane's underlying, and the underlying picker's watchlist rows.
import {
  type ChainTarget,
  chainTargetOf,
  DEFAULT_TARGET,
  INDEX_OPTION_UNDERLYINGS,
  pickerTargets,
  spotOfExpiredFuture,
  UNDERLYING,
} from './target'

const NFO = (underlying: string): ChainTarget => ({ optionsExchange: 'NFO', underlying })

beforeEach(() => jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 12, 13) }))
afterEach(() => jest.useRealTimers())

test('the default chain, the index underlyings and the underlying pattern are the phone’s', () => {
  expect(DEFAULT_TARGET).toEqual({ optionsExchange: 'NFO', underlying: 'NIFTY' })
  expect(INDEX_OPTION_UNDERLYINGS).toEqual({
    NSE_INDEX: ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'NIFTYNXT50'],
    BSE_INDEX: ['SENSEX', 'BANKEX', 'SENSEX50'],
  })
  expect(UNDERLYING.source).toBe('^[A-Z0-9&-]{1,40}$')
})

test.each<[string, string, ChainTarget | null]>([
  ['NSE_INDEX', 'NIFTY', NFO('NIFTY')],
  ['BSE_INDEX', 'SENSEX', { optionsExchange: 'BFO', underlying: 'SENSEX' }],
  ['NSE_INDEX', 'INDIAVIX', null],
  ['NSE', 'RELIANCE', NFO('RELIANCE')],
  ['NSE', 'M&M', NFO('M&M')],
  ['BSE', 'RELIANCE', null],
  ['NFO', 'NIFTY02DEC2626000CE', NFO('NIFTY')],
  ['NFO', 'BANKNIFTY30DEC26FUT', NFO('BANKNIFTY')],
  ['BFO', 'SENSEX04DEC2685000PE', { optionsExchange: 'BFO', underlying: 'SENSEX' }],
  ['MCX', 'CRUDEOIL19DEC26FUT', { optionsExchange: 'MCX', underlying: 'CRUDEOIL' }],
  ['CRYPTO', 'BTCUSD', null],
  ['NSE', '../x', null],
  ['NSE', 'A'.repeat(41), null],
])('%s:%s opens %j', (exchange, symbol, target) => {
  expect(chainTargetOf(exchange, symbol)).toEqual(target)
})

test('pickerTargets: each underlying once, in the list’s order, and nothing for a symbol with no chain', () => {
  expect(
    pickerTargets([
      { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
      { exchange: 'NFO', symbol: 'NIFTY02DEC2626000CE' },
      { exchange: 'NSE', symbol: 'RELIANCE' },
    ]),
  ).toEqual([NFO('NIFTY'), NFO('RELIANCE')])
  expect(
    pickerTargets([
      { exchange: 'CRYPTO', symbol: 'BTCUSD' },
      { exchange: 'MCX', symbol: 'CRUDEOIL19DEC26FUT' },
      { exchange: 'NSE_INDEX', symbol: 'INDIAVIX' },
      { exchange: 'NSE', symbol: 'RELIANCE' },
      { exchange: 'NFO', symbol: 'RELIANCE30DEC26FUT' },
    ]),
  ).toEqual([{ optionsExchange: 'MCX', underlying: 'CRUDEOIL' }, NFO('RELIANCE')])
  expect(pickerTargets([])).toEqual([])
})

describe('spotOfExpiredFuture: what the TV shows for an expired future (contributor, 10 Dec)', () => {
  /** An IST wall-clock time as epoch ms (IST is UTC+05:30). */
  const ist = (y: number, mo: number, d: number, h: number, mi: number) =>
    Date.UTC(y, mo - 1, d, h, mi) - 330 * 60_000

  test("an index future is its index once its expiry day's session has closed (15:30 IST)", () => {
    expect(spotOfExpiredFuture('NFO', 'NIFTY27OCT26FUT', ist(2026, 10, 27, 15, 29))).toBeNull()
    expect(spotOfExpiredFuture('NFO', 'NIFTY27OCT26FUT', ist(2026, 10, 27, 15, 31))).toEqual({
      exchange: 'NSE_INDEX',
      symbol: 'NIFTY',
    })
    expect(spotOfExpiredFuture('nfo', 'BANKNIFTY25NOV26FUT', ist(2026, 12, 10, 9, 0))).toEqual({
      exchange: 'NSE_INDEX',
      symbol: 'BANKNIFTY',
    })
    expect(spotOfExpiredFuture('BFO', 'SENSEX26NOV26FUT', ist(2026, 12, 10, 9, 0))).toEqual({
      exchange: 'BSE_INDEX',
      symbol: 'SENSEX',
    })
  })

  test("a stock's NFO future is the NSE stock", () => {
    expect(spotOfExpiredFuture('NFO', 'M&M25NOV26FUT', ist(2026, 12, 10, 9, 0))).toEqual({
      exchange: 'NSE',
      symbol: 'M&M',
    })
  })

  test('anything else is left as it is', () => {
    const now = ist(2026, 12, 10, 9, 0)
    // a future not yet expired, an expired option, MCX and CDS futures (no index to show)
    expect(spotOfExpiredFuture('NFO', 'NIFTY29DEC26FUT', now)).toBeNull()
    expect(spotOfExpiredFuture('NFO', 'NIFTY25NOV2626000CE', now)).toBeNull()
    expect(spotOfExpiredFuture('MCX', 'CRUDEOIL19NOV26FUT', now)).toBeNull()
    expect(spotOfExpiredFuture('CDS', 'USDINR26NOV26FUT', now)).toBeNull()
    // a BFO future on no listed BSE index, an index, a stock, a day that is no date
    expect(spotOfExpiredFuture('BFO', 'RELIANCE26NOV26FUT', now)).toBeNull()
    expect(spotOfExpiredFuture('NSE_INDEX', 'NIFTY', now)).toBeNull()
    expect(spotOfExpiredFuture('NSE', 'RELIANCE', now)).toBeNull()
    expect(spotOfExpiredFuture('NFO', 'NIFTY31NOV26FUT', now)).toBeNull()
  })
})
