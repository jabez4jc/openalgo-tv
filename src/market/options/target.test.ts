// Which option chain a symbol opens (TV design 5.4, "Where it opens"; Milestone 3, task 7): the
// active pane's underlying, and the underlying picker's watchlist rows.
import {
  type ChainTarget,
  chainTargetOf,
  DEFAULT_TARGET,
  INDEX_OPTION_UNDERLYINGS,
  pickerTargets,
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
