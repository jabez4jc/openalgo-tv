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
  webArrangement,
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

test("webLayoutOf: the web's panes in reading order and the first one's interval", () => {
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
  expect(webLayoutOf(workspace, NIFTY)).toEqual({
    panes: [NIFTY, INFY, inst('NSE', 'TCS')],
    interval: '5m',
  })
  // no web layout: the fallback pane is the layout
  expect(webLayoutOf(null, NIFTY)).toEqual({ panes: [NIFTY], interval: null })
  // a workspace it cannot read is none
  expect(webLayoutOf({ layout: 1, panes: 'x' }, NIFTY)).toEqual({ panes: [NIFTY], interval: null })
})

describe("webArrangement: Web layout keeps the TV's chart choices (task 11b; design 5.3, rulings M2-R12, M2-R13)", () => {
  type P = { id: string; symbol: string; exchange: string; interval: string; linkGroup?: string }
  const p = (id: string, symbol: string, exchange = 'NSE', interval = '15m'): P => ({
    id,
    symbol,
    exchange,
    interval,
  })
  const slot = (paneId: string, row: number, column: number) => ({
    paneId,
    row,
    column,
    rowSpan: 1,
    columnSpan: 1,
  })
  /** A workspace of `panes` on a uniform grid of `rows` x `columns`, in reading order. */
  const ws = (rows: number, columns: number, panes: P[], o: Record<string, unknown> = {}) => ({
    layout: {
      rows,
      columns,
      slots: panes.map((x, i) => slot(x.id, Math.floor(i / columns), i % columns)),
      rowWeights: Array.from({ length: rows }, () => 1),
      columnWeights: Array.from({ length: columns }, () => 1),
    },
    panes,
    activePaneId: panes[0]?.id,
    sync: { crosshair: true, viewport: true, symbol: false, interval: false },
    ...o,
  })
  const ids = (w: Record<string, unknown>) => (w.panes as P[]).map((x) => [x.id, x.symbol])
  const slotsOf = (w: Record<string, unknown>) =>
    (w.layout as { slots: ReturnType<typeof slot>[] }).slots.map((s) => [s.paneId, s.row, s.column])

  test("the owner's TV: p0 CRUDEOIL picked on the TV over the web's NIFTY FUT in one pane; 2 x 2 then Web layout keeps p0 and keeps the other three off screen", () => {
    const web = ws(1, 1, [p('p0', 'NIFTY29DEC26FUT', 'NFO')])
    const tv = ws(2, 2, [
      p('p0', 'CRUDEOIL18DEC26FUT', 'MCX'),
      p('p1', 'NIFTY29DEC26FUT', 'NFO'),
      p('p2', 'NIFTY', 'NSE_INDEX'),
      p('p3', 'BANKNIFTY', 'NSE_INDEX'),
    ])
    const out = webArrangement({ workspace: tv, hidden: [] }, web)
    // the web's arrangement: one pane, and it is the TV's p0
    expect(out.workspace.layout).toEqual({ ...web.layout, slots: [slot('p0', 0, 0)] })
    expect(ids(out.workspace)).toEqual([['p0', 'CRUDEOIL18DEC26FUT']])
    expect(out.workspace.activePaneId).toBe('p0')
    // the panes it hides are kept, in reading order, for a larger layout
    expect(out.hidden.map((x) => [x.id, x.symbol])).toEqual([
      ['p1', 'NIFTY29DEC26FUT'],
      ['p2', 'NIFTY'],
      ['p3', 'BANKNIFTY'],
    ])
  })

  test("a TV desk of one pane over the web's two: p0 stays the TV's, the second slot is the web's pane the TV does not show", () => {
    const web = ws(1, 2, [p('p0', 'NIFTY', 'NSE_INDEX', '5m'), p('p1', 'INFY')])
    const tv = ws(1, 1, [p('p0', 'CRUDEOIL18DEC26FUT', 'MCX')])
    const out = webArrangement({ workspace: tv, hidden: [] }, web)
    expect(slotsOf(out.workspace)).toEqual([
      ['p0', 0, 0],
      ['p1', 0, 1],
    ])
    expect(ids(out.workspace)).toEqual([
      ['p0', 'CRUDEOIL18DEC26FUT'],
      ['p1', 'NIFTY'],
    ])
    expect(out.hidden).toEqual([])
    // the TV's own sync stays (the page agrees its links before it builds)
    expect(out.workspace.sync).toEqual(tv.sync)
  })

  test('the panes the TV keeps off screen come back before any web pane', () => {
    const web = ws(2, 2, [p('w0', 'NIFTY'), p('w1', 'INFY'), p('w2', 'TCS'), p('w3', 'SBIN')])
    const tv = ws(1, 1, [p('p0', 'CRUDEOIL18DEC26FUT', 'MCX')])
    const out = webArrangement({ workspace: tv, hidden: [p('p4', 'GOLD05FEB27FUT', 'MCX')] }, web)
    expect(ids(out.workspace)).toEqual([
      ['p0', 'CRUDEOIL18DEC26FUT'],
      ['p4', 'GOLD05FEB27FUT'],
      ['w0', 'NIFTY'],
      ['w1', 'INFY'],
    ])
    expect(slotsOf(out.workspace)).toEqual([
      ['p0', 0, 0],
      ['p4', 0, 1],
      ['w0', 1, 0],
      ['w1', 1, 1],
    ])
  })

  test("a web pane whose id the TV uses gets an id of its own, and links with none of the TV's panes", () => {
    const tv = ws(1, 1, [p('p0', 'CRUDEOIL18DEC26FUT', 'MCX')])
    const web = ws(1, 3, [
      p('p0', 'NIFTY'),
      p('p1', 'INFY'),
      { ...p('p2', 'TCS'), linkGroup: 'g1' },
    ])
    const out = webArrangement({ workspace: tv, hidden: [p('p1', 'GOLD05FEB27FUT', 'MCX')] }, web)
    const panes = out.workspace.panes as P[]
    // the TV's two first, then the web's first pane the TV does not show
    expect(panes.map((x) => x.symbol)).toEqual(['CRUDEOIL18DEC26FUT', 'GOLD05FEB27FUT', 'NIFTY'])
    // the web's NIFTY came as p0, an id the TV uses: it has one of its own
    expect(new Set(panes.map((x) => x.id)).size).toBe(3)
    expect(panes.slice(0, 2).map((x) => x.id)).toEqual(['p0', 'p1'])
    expect(slotsOf(out.workspace).map((s) => s[0])).toEqual(panes.map((x) => x.id))
    // a web pane links with none of the TV's
    const linked = webArrangement(
      { workspace: tv, hidden: [] },
      ws(1, 2, [p('w0', 'NIFTY'), { ...p('w1', 'TCS'), linkGroup: 'g1' }]),
    )
    expect((linked.workspace.panes as P[]).every((x) => x.linkGroup === undefined)).toBe(true)
  })

  test("a pane kept off screen whose id a pane on screen has is kept, with an id of its own (fix round 1, finding 1: the owner's MCX 2 x 2, SILVER focused, 1 x 1, 2 side by side)", () => {
    // The grid named the new cell p2 and brought CRUDEOIL (p0's) back into it: GOLD, still off
    // screen, kept its own p2.
    const gold = {
      ...p('p2', 'GOLD05FEB27FUT', 'MCX'),
      chartType: 'line',
      chart: { indicators: [{ indicatorId: 'supertrend' }, { indicatorId: 'rsi' }] },
    }
    const tv = ws(
      1,
      2,
      [p('p1', 'SILVER05MAR27FUT', 'MCX'), p('p2', 'CRUDEOIL18DEC26FUT', 'MCX')],
      {
        activePaneId: 'p1',
      },
    )
    const hidden = [gold, p('p3', 'NATURALGAS26DEC26FUT', 'MCX')]
    const web = ws(2, 2, [
      p('p0', 'NIFTY29DEC26FUT', 'NFO'),
      p('p1', 'BANKNIFTY', 'NSE_INDEX'),
      p('p2', 'GOLD05FEB27FUT', 'MCX'),
      p('p3', 'SENSEX', 'BSE_INDEX'),
    ])
    const out = webArrangement({ workspace: tv, hidden }, web)
    const panes = out.workspace.panes as Array<P & Record<string, unknown>>
    // all four of the TV's panes, in its order, GOLD as the TV has it (not the web's)
    expect(panes.map((x) => x.symbol)).toEqual([
      'SILVER05MAR27FUT',
      'CRUDEOIL18DEC26FUT',
      'GOLD05FEB27FUT',
      'NATURALGAS26DEC26FUT',
    ])
    expect(panes[2]).toMatchObject({ chartType: 'line', chart: gold.chart })
    // the panes on screen keep their ids; every id is its own, and the slots name them
    expect(panes.slice(0, 2).map((x) => x.id)).toEqual(['p1', 'p2'])
    expect(new Set(panes.map((x) => x.id)).size).toBe(4)
    expect(slotsOf(out.workspace).map((s) => s[0])).toEqual(panes.map((x) => x.id))
    expect(out.workspace.activePaneId).toBe('p1')
    expect(out.hidden).toEqual([])
    // a web layout with fewer slots keeps GOLD off screen, under an id no other pane has
    const two = webArrangement({ workspace: tv, hidden }, ws(1, 2, web.panes.slice(0, 2)))
    const all = [...(two.workspace.panes as P[]), ...(two.hidden as P[])]
    expect(all.map((x) => x.symbol)).toEqual(panes.map((x) => x.symbol))
    expect(new Set(all.map((x) => x.id)).size).toBe(4)
    expect(two.hidden[0]).toMatchObject({ symbol: 'GOLD05FEB27FUT', chartType: 'line' })
  })

  test("no web layout (nothing saved on the web): one pane, the TV's first", () => {
    const tv = ws(1, 2, [p('p0', 'CRUDEOIL18DEC26FUT', 'MCX'), p('p1', 'INFY')])
    const out = webArrangement({ workspace: tv, hidden: [] }, null)
    expect(out.workspace.layout).toMatchObject({ rows: 1, columns: 1, preset: '1x1' })
    expect(ids(out.workspace)).toEqual([['p0', 'CRUDEOIL18DEC26FUT']])
    expect(out.hidden.map((x) => x.id)).toEqual(['p1'])
  })

  test("the TV's active pane stays active when it is shown; otherwise the first is", () => {
    const web = ws(1, 2, [p('p0', 'NIFTY'), p('p1', 'INFY')])
    const tv = ws(2, 2, [p('p0', 'A'), p('p1', 'B'), p('p2', 'C'), p('p3', 'D')], {
      activePaneId: 'p1',
    })
    expect(webArrangement({ workspace: tv, hidden: [] }, web).workspace.activePaneId).toBe('p1')
    const later = webArrangement({ workspace: { ...tv, activePaneId: 'p3' }, hidden: [] }, web)
    expect(later.workspace.activePaneId).toBe('p0')
  })
})
