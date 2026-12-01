// The TV's own layouts (TV design 5.3, owner 2026-11-30): how many cells each has under the cap,
// what fills the cells beyond the web's panes, and which CRUDEOIL future is the front month.
import type { Inst } from '~/dom/bridge/protocol'
import {
  cellsFor,
  fillDefaults,
  fillOrder,
  frontMonth,
  PRESET_OF,
  type SearchRow,
  TV_LAYOUTS,
  webLayoutOf,
} from './layouts'

const inst = (exchange: string, symbol: string): Inst => ({ exchange, symbol })
const NIFTY = inst('NSE_INDEX', 'NIFTY')
const BANKNIFTY = inst('NSE_INDEX', 'BANKNIFTY')
const SENSEX = inst('BSE_INDEX', 'SENSEX')
const INFY = inst('NSE', 'INFY')
const CRUDE = inst('MCX', 'CRUDEOIL18DEC26FUT')

test('the six layouts, in the order the menu offers them, and the grid layout each one is', () => {
  expect(TV_LAYOUTS).toEqual(['web', '1x1', '2h', '2v', '1+2', '2x2'])
  expect(PRESET_OF).toEqual({
    '1x1': '1x1',
    '2h': '1x2',
    '2v': '2x1',
    '1+2': 'left-2',
    '2x2': '2x2',
  })
})

test.each([
  ['web', 8, 4, 4],
  ['web', 2, 4, 2],
  ['web', 1, 4, 1],
  ['web', 8, 1, 1],
  ['1x1', 8, 4, 1],
  ['2h', 1, 4, 2],
  ['2v', 1, 4, 2],
  ['1+2', 1, 4, 3],
  ['2x2', 1, 4, 4],
  ['2x2', 8, 2, 2],
  ['1+2', 1, 1, 1],
] as const)('cellsFor(%s, %d web panes, max %d) is %d', (layout, web, max, n) => {
  expect(cellsFor(layout, web, max)).toBe(n)
})

test('fillOrder with 1 web pane and n 4: the web pane, NIFTY, BANKNIFTY, the CRUDEOIL front month', () => {
  expect(fillOrder([INFY], [NIFTY, BANKNIFTY, CRUDE, SENSEX], 4)).toEqual([
    INFY,
    NIFTY,
    BANKNIFTY,
    CRUDE,
  ])
})

test('fillOrder: web panes first, no instrument twice, exactly n', () => {
  // the web's own NIFTY is not filled again, and the next default takes its turn
  expect(fillOrder([NIFTY, INFY], [NIFTY, BANKNIFTY, CRUDE, SENSEX], 4)).toEqual([
    NIFTY,
    INFY,
    BANKNIFTY,
    CRUDE,
  ])
  // a symbol's case does not make it another instrument
  expect(fillOrder([inst('NSE_INDEX', 'nifty')], [NIFTY, BANKNIFTY], 2)).toEqual([
    inst('NSE_INDEX', 'nifty'),
    BANKNIFTY,
  ])
  expect(fillOrder([INFY, NIFTY, BANKNIFTY], fillDefaults(CRUDE), 2)).toEqual([INFY, NIFTY])
  // NIFTY, BANKNIFTY, the front month, then SENSEX; SENSEX in the front month's place when the
  // search found none
  expect(fillDefaults(CRUDE)).toEqual([NIFTY, BANKNIFTY, CRUDE, SENSEX])
  expect(fillDefaults(null)).toEqual([NIFTY, BANKNIFTY, SENSEX])
  expect(fillOrder([NIFTY], fillDefaults(CRUDE), 4)).toEqual([NIFTY, BANKNIFTY, CRUDE, SENSEX])
  expect(fillOrder([], fillDefaults(null), 3)).toEqual([NIFTY, BANKNIFTY, SENSEX])
  // more cells than instruments: the list goes round again
  expect(fillOrder([], [NIFTY, BANKNIFTY], 3)).toEqual([NIFTY, BANKNIFTY, NIFTY])
  expect(fillOrder([], [], 2)).toEqual([])
})

const row = (symbol: string, expiry: string | null, exchange = 'MCX'): SearchRow => ({
  symbol,
  exchange,
  expiry,
  instrumenttype: 'FUT',
})

test('frontMonth picks CRUDEOIL18DEC26FUT over CRUDEOIL17DEC27FUT on 2026-11-30 (string-sorted expiries must not win)', () => {
  const rows = [
    row('CRUDEOIL17DEC27FUT', '17-DEC-27'),
    row('CRUDEOIL18DEC26FUT', '18-DEC-26'),
    row('CRUDEOIL19JAN27FUT', '19-JAN-27'),
  ]
  // as text, 17-DEC-27 sorts before 18-DEC-26
  expect(['18-DEC-26', '17-DEC-27'].sort()[0]).toBe('17-DEC-27')
  expect(frontMonth(rows, '2026-11-30')).toEqual(CRUDE)
})

test('frontMonth: on or after today, CRUDEOIL exactly, MCX futures only', () => {
  const rows = [
    // expired yesterday
    row('CRUDEOIL19NOV26FUT', '19-NOV-26'),
    // the mini contract, an option, another exchange's
    row('CRUDEOILM16NOV26FUT', '16-NOV-26'),
    row('CRUDEOIL18DEC266000CE', '18-DEC-26'),
    row('CRUDEOIL30NOV26FUT', '30-NOV-26', 'NSE'),
    row('CRUDEOIL30NOV26FUT', '30-NOV-26'),
    row('CRUDEOIL18DEC26FUT', '18-DEC-26'),
  ]
  // expiring today is still the front month
  expect(frontMonth(rows, '2026-11-30')).toEqual(inst('MCX', 'CRUDEOIL30NOV26FUT'))
  expect(frontMonth(rows, '2026-12-01')).toEqual(CRUDE)
  // no expiry field: the symbol's own date
  expect(frontMonth([row('CRUDEOIL18DEC26FUT', null)], '2026-11-30')).toEqual(CRUDE)
})

test('frontMonth returns null for no MCX FUT rows', () => {
  expect(frontMonth([], '2026-11-30')).toBeNull()
  expect(
    frontMonth(
      [
        { symbol: 'NIFTY', exchange: 'NSE_INDEX', expiry: null, instrumenttype: null },
        row('CRUDEOIL18DEC266000CE', '18-DEC-26'),
        row('CRUDEOIL18DEC26FUT', '18-DEC-26', 'NFO'),
        row('CRUDEOIL19NOV26FUT', '19-NOV-26'),
      ],
      '2026-11-30',
    ),
  ).toBeNull()
})

test("webLayoutOf: the web's panes in reading order, the first one's interval, and how many the web has", () => {
  const workspace = {
    layout: {
      rows: 2,
      columns: 2,
      slots: [
        { paneId: 'p1', row: 0, column: 1 },
        { paneId: 'p0', row: 0, column: 0 },
        { paneId: 'p2', row: 1, column: 0 },
      ],
    },
    panes: [
      { id: 'p2', symbol: 'TCS', exchange: 'NSE', interval: 'D' },
      { id: 'p1', symbol: 'INFY', exchange: 'NSE', interval: '15m' },
      { id: 'p0', symbol: 'NIFTY', exchange: 'NSE_INDEX', interval: '5m' },
    ],
  }
  expect(webLayoutOf(workspace, NIFTY, 8)).toEqual({
    panes: [NIFTY, INFY, inst('NSE', 'TCS')],
    interval: '5m',
    total: 8,
  })
  // the report's count is never below the panes on screen
  expect(webLayoutOf(workspace, NIFTY, 0).total).toBe(3)
  // no web layout: the fallback pane is the layout
  expect(webLayoutOf(null, NIFTY, 0)).toEqual({ panes: [NIFTY], interval: null, total: 1 })
  // a workspace it cannot read is none
  expect(webLayoutOf({ layout: 1, panes: 'x' }, NIFTY, 0)).toEqual({
    panes: [NIFTY],
    interval: null,
    total: 1,
  })
})
