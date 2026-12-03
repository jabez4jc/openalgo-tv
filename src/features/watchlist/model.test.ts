// The watchlist's words and numbers (Milestone 3, task 4; TV design 5.2): a tile's four lines and
// its range mark from a quote, the rows of three, the line under the tabs for each view, and the hint
// line's words for the tiles and the tabs.
import type { Quote } from '~/core/realtime/protocol'
import type { WatchlistsView } from '~/core/watchlists/contract'
import { DEFAULT_LIST, EMPTY_WEB_LIST } from '~/core/watchlists/contract'
import { listLine, tabsHint, tileHint, WATCHLIST_COPY, WATCHLIST_HINT } from './copy'
import {
  DEPTH_REST_MS,
  rangeMark,
  TILE_COLUMNS,
  TILE_ROWS_SHOWN,
  tileModel,
  tileRows,
  WATCHLIST_KEEP_AWAKE_TAG,
} from './model'

/** Tuesday 2026-12-01 10:42:13 IST (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)

const item = (exchange: string, symbol: string) => ({ exchange, symbol })
const quote = (q: Partial<Quote>): Quote => {
  const base: Quote = { ts: NOW, dir: 0, source: 'seed', ...q }
  // the tick store's change, as it computes it from the last price and the previous close
  if (base.ltp !== undefined && base.close !== undefined && base.close > 0) {
    base.change = base.ltp - base.close
    base.changePct = (base.change / base.close) * 100
  }
  return base
}

test('the constants', () => {
  expect(TILE_COLUMNS).toBe(3)
  expect(TILE_ROWS_SHOWN).toBe(3)
  expect(WATCHLIST_KEEP_AWAKE_TAG).toBe('openalgo-tv-watchlist')
  expect(DEPTH_REST_MS).toBe(300)
})

test('tileRows over 7 items and 3 columns gives rows of 3, 3 and 1', () => {
  const items = Array.from({ length: 7 }, (_, i) => item('NSE', `S${i}`))
  const rows = tileRows(items, 3)
  expect(rows.map((r) => r.length)).toEqual([3, 3, 1])
  expect(rows.flat()).toEqual(items)
  expect(tileRows([], 3)).toEqual([])
})

test("tileModel of NSE:RELIANCE with {ltp: 1285.6, close: 1271.5, low: 1270, high: 1290} gives price '1,285.60', change '+14.10 (+1.11%)', dir 1 and a mark close to 0.78", () => {
  const m = tileModel(
    item('NSE', 'RELIANCE'),
    quote({ ltp: 1285.6, close: 1271.5, low: 1270, high: 1290 }),
    NOW,
  )
  expect(m).toMatchObject({
    name: 'RELIANCE',
    detail: 'NSE',
    price: '1,285.60',
    change: '+14.10 (+1.11%)',
    dir: 1,
  })
  expect(m.mark).toBeCloseTo(0.78, 5)
})

test('a fall is dir -1 with its signed change; no change is dir 0', () => {
  const down = tileModel(
    item('NSE', 'INFY'),
    quote({ ltp: 1500, close: 1600, low: 1490, high: 1610 }),
    NOW,
  )
  expect(down).toMatchObject({ change: '-100.00 (-6.25%)', dir: -1 })
  const flat = tileModel(item('NSE', 'TCS'), quote({ ltp: 4000, close: 4000 }), NOW)
  expect(flat).toMatchObject({ change: '0.00 (0.00%)', dir: 0 })
})

test("NFO:NIFTY02DEC2626000CE gives name 'NIFTY' and detail '26000 CE 2 Dec'; NSE:RELIANCE gives detail 'NSE'", () => {
  expect(tileModel(item('NFO', 'NIFTY02DEC2626000CE'), undefined, NOW)).toMatchObject({
    name: 'NIFTY',
    detail: '26000 CE 2 Dec',
  })
  expect(tileModel(item('NFO', 'NIFTY29DEC26FUT'), undefined, NOW)).toMatchObject({
    name: 'NIFTY',
    detail: 'FUT 29 Dec',
  })
  expect(tileModel(item('NSE', 'RELIANCE'), undefined, NOW)).toMatchObject({
    name: 'RELIANCE',
    detail: 'NSE',
  })
  expect(tileModel(item('NSE_INDEX', 'NIFTY'), undefined, NOW)).toMatchObject({
    name: 'NIFTY',
    detail: 'NSE_INDEX',
  })
})

test("no quote gives price '--' and mark null, and nothing else claims a value", () => {
  expect(tileModel(item('NSE', 'RELIANCE'), undefined, NOW)).toEqual({
    name: 'RELIANCE',
    detail: 'NSE',
    price: '--',
    change: '--',
    dir: 0,
    mark: null,
  })
  // a price with no previous close: the price, and no change to show
  expect(tileModel(item('NSE', 'RELIANCE'), quote({ ltp: 1285.6 }), NOW)).toMatchObject({
    price: '1,285.60',
    change: '--',
    dir: 0,
    mark: null,
  })
})

test('rangeMark(10, 10, 10) is null; the mark is clamped to the day range', () => {
  expect(rangeMark(10, 10, 10)).toBeNull()
  expect(rangeMark(10, 9, 10)).toBeNull()
  expect(rangeMark(undefined, 20, 10)).toBeNull()
  expect(rangeMark(10, 20, undefined)).toBeNull()
  expect(rangeMark(10, 20, 15)).toBe(0.5)
  expect(rangeMark(10, 20, 10)).toBe(0)
  expect(rangeMark(10, 20, 20)).toBe(1)
  // a tick outside a range the snapshot gave stays on the bar
  expect(rangeMark(10, 20, 25)).toBe(1)
  expect(rangeMark(10, 20, 5)).toBe(0)
})

describe('the line under the tabs', () => {
  const lists = (
    source: 'web' | 'default',
    note: 'old_server' | 'no_scope' | 'unreachable' | 'stale' | null,
  ): WatchlistsView => ({
    kind: 'lists',
    source,
    lists: [source === 'web' ? EMPTY_WEB_LIST : DEFAULT_LIST],
    note,
  })

  test("listLine gives each of Task 1's six lines for its view", () => {
    expect(listLine(lists('web', null))).toBe('from OpenAlgo web')
    expect(listLine(lists('default', 'old_server'))).toBe(
      'Update OpenAlgo to 2.0.3.9 to see your web watchlists',
    )
    expect(listLine(lists('default', 'no_scope'))).toBe(
      'Sign this TV in again with Charts ticked to see your web watchlists',
    )
    expect(listLine(lists('default', 'unreachable'))).toBe(
      'Could not fetch your web watchlists: showing the default list',
    )
    expect(listLine(lists('web', 'stale'))).toBe(
      'Could not refresh your web watchlists: showing the last ones fetched',
    )
    expect(listLine({ kind: 'loading' })).toBe('Fetching your web watchlists…')
  })

  test('null for the default list with no note (a TV with no platform to read the lists on)', () => {
    expect(listLine(lists('default', null))).toBeNull()
  })

  test('the copy holds the spec words', () => {
    expect(WATCHLIST_COPY.retry).toBe('Try again')
    expect(WATCHLIST_COPY.empty).toBe('This list is empty on OpenAlgo web')
    expect(WATCHLIST_COPY.fromWeb).toBe('from OpenAlgo web')
  })
})

describe('the hint line', () => {
  test('a tile in the top row, and any other row', () => {
    expect(tileHint(0)).toBe('OK: open chart · Up: lists · Back: return to chart')
    expect(tileHint(1)).toBe('OK: open chart · Arrows: move · Back: return to chart')
    expect(tileHint(83)).toBe('OK: open chart · Arrows: move · Back: return to chart')
  })

  test('tabsHint', () => {
    expect(tabsHint({ lists: 3, empty: false, retry: false })).toBe(
      'OK or Down: symbols · Left/Right: lists · Back: return to chart',
    )
    expect(tabsHint({ lists: 1, empty: false, retry: false })).toBe(
      'OK or Down: symbols · Back: return to chart',
    )
    expect(tabsHint({ lists: 1, empty: false, retry: true })).toBe(
      'OK or Down: symbols · Right: try again · Back: return to chart',
    )
    expect(tabsHint({ lists: 3, empty: true, retry: false })).toBe(
      'Left/Right: lists · Back: return to chart',
    )
    // one list, empty, and nothing to try again: only Back does anything
    expect(tabsHint({ lists: 1, empty: true, retry: false })).toBe('Back: return to chart')
  })

  test('Try again', () => {
    expect(WATCHLIST_HINT.retry).toBe('OK: try again · Back: return to chart')
  })

  test('no hint names a glyph: words only', () => {
    const all = [
      tileHint(0),
      tileHint(1),
      WATCHLIST_HINT.retry,
      tabsHint({ lists: 3, empty: false, retry: true }),
    ].join(' ')
    expect(all).toMatch(/^[A-Za-z :/·]+$/)
  })
})
