// The web's setup on the TV's grid (TV design 7, plan decision 4): a layout that fits is kept as the
// web has it; a larger one keeps its first panes in reading order on a uniform grid; each pane's
// own drawings go into its chart, its other instruments' beside it; theme, comparisons and alerts
// stay on the web.
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import grid8 from '../../../test/fixtures/chartSync/state-reply-grid8.json'
import { TV_MAX_PANES } from './contract'
import { capLayout, instrumentKey, projectGrid, widgetInstrumentKey } from './projectGrid'
import { type ChartSetup, ChartSetupSchema } from './schemas'

type Obj = Record<string, unknown>
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const parse = (d: unknown): ChartSetup => ChartSetupSchema.parse(clone(d))
const SHARED = fixture.data
const GRID8 = grid8.data
const WS = 'ws:5a1c3e7f9b2d4c6e'

const workspaceOf = (p: ReturnType<typeof projectGrid>) => p.workspace as unknown as Obj
const panesOf = (p: ReturnType<typeof projectGrid>) => workspaceOf(p).panes as Obj[]
const paneOf = (p: ReturnType<typeof projectGrid>, id: string) => {
  const pane = panesOf(p).find((x) => x.id === id)
  if (!pane) throw new Error(`no pane ${id}`)
  return pane as Obj & { chart: Obj; settings: Obj; comparisons: unknown[] }
}

const EMPTY = {
  format: 'openalgo.chart-setup',
  version: 1,
  store_id: null,
  revision: 0,
  saved_at: null,
  writer: null,
  workspace_context: null,
  workspace: null,
  drawings: {},
  drawings_changed: {},
  drawings_omitted: 0,
  preferences: {},
  custom_ids: {},
  modules: { indicators: [], openscript: [], skipped: [] },
}

describe('keys (the phone project.ts tests)', () => {
  test('rebuilt as the widget keys an instrument: decoded, the symbol in capitals, encoded again', () => {
    // openalgo-charts instrumentDrawingsKey (src/draw/instrument-drawings.ts:273-278) encodes each
    // part with encodeURIComponent, and the widget upper-cases its symbol (widget.ts:767).
    expect(widgetInstrumentKey('NSE:M%26M')).toBe('NSE:M%26M')
    expect(widgetInstrumentKey('NSE:m%26m')).toBe('NSE:M%26M')
    expect(widgetInstrumentKey('NSE:infy')).toBe('NSE:INFY')
    expect(widgetInstrumentKey('NSE_INDEX:NIFTY')).toBe('NSE_INDEX:NIFTY')
    expect(widgetInstrumentKey('BAJAJ-AUTO')).toBe('BAJAJ-AUTO')
    expect(widgetInstrumentKey('NSE:%E0%A4')).toBeNull()
    expect(widgetInstrumentKey('NSE:')).toBeNull()
    expect(instrumentKey('NSE', 'm&m')).toBe('NSE:M%26M')
    expect(instrumentKey('NSE', ' INFY ')).toBe('NSE:INFY')
  })
})

describe('the shared example on a grid of four (it fits)', () => {
  test('its layout, active pane and link settings are the web’s, as the web has them', () => {
    const p = projectGrid(parse(SHARED), 4)
    const ws = workspaceOf(p)
    expect(ws.layout).toEqual(SHARED.workspace.layout)
    // the web's active pane, kept (design 7: "active pane ... kept as they are")
    expect(ws.activePaneId).toBe(SHARED.workspace.activePaneId)
    expect(ws.sync).toEqual(SHARED.workspace.sync)
    expect(panesOf(p).map((x) => x.id)).toEqual(['p0', 'p1'])
    expect(paneOf(p, 'p0')).toMatchObject({
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      chartType: 'candlestick',
      volume: true,
      magnet: 'weak',
    })
    expect(paneOf(p, 'p0').chart.indicators).toEqual(SHARED.workspace.panes[0]?.chart.indicators)
    expect(p.report).toEqual({ panesOnWeb: 2, panesShown: 2, drawingsLeftOnWeb: 0 })
  })

  test("p0's chart.drawings is the grid context document for NSE_INDEX:NIFTY; drawings.p0 lists NSE:INFY with its document", () => {
    const p = projectGrid(parse(SHARED), 4)
    const grid = SHARED.drawings.grid
    expect(paneOf(p, 'p0').chart.drawings).toEqual(grid.p0['NSE_INDEX:NIFTY'])
    expect(p.drawings.p0).toContainEqual({
      exchange: 'NSE',
      symbol: 'INFY',
      doc: grid.p0['NSE:INFY'],
    })
    // the encoded key, decoded for the page; an emptied entry is no document
    expect(p.drawings.p0).toContainEqual({
      exchange: 'NSE',
      symbol: 'M&M',
      doc: grid.p0['NSE:M%26M'],
    })
    expect(p.drawings.p0?.map((d) => d.symbol)).not.toContain('SBIN')
    // each pane keeps its own documents: p1's INFY is its own, its NIFTY one is beside it
    expect(paneOf(p, 'p1').chart.drawings).toEqual(grid.p1['NSE:INFY'])
    expect(p.drawings.p1).toEqual([
      { exchange: 'NSE_INDEX', symbol: 'NIFTY', doc: grid.p1['NSE_INDEX:NIFTY'] },
    ])
  })

  test('alerts is absent; settings.p0 holds canvas.grid.vertLines false and no widget.theme; comparisons is []', () => {
    const d = clone(SHARED) as typeof SHARED & Obj
    const p0 = d.workspace.panes[0] as Obj & { chart: Obj; settings: Obj }
    p0.chart.alerts = { version: 1, alerts: [{ id: 'a1', price: 26000 }] }
    p0.settings['widget.theme'] = 'light'
    p0.comparisons = [{ id: 'c1', symbol: 'BANKNIFTY', exchange: 'NSE_INDEX', visible: true }]
    const before = JSON.stringify(d)
    const p = projectGrid(parse(d), 4)
    expect(paneOf(p, 'p0').chart).not.toHaveProperty('alerts')
    expect(p.settings.p0).toEqual({ 'canvas.grid.vertLines': false })
    expect(paneOf(p, 'p0').settings).toEqual({ 'canvas.grid.vertLines': false })
    for (const pane of panesOf(p)) expect(pane.comparisons).toEqual([])
    // a pane with no settings of its own has none to apply
    expect(p.settings).not.toHaveProperty('p1')
    // pure: the document it was given is as it was
    expect(JSON.stringify(d)).toBe(before)
  })

  test("favorites are the web's interval favourites", () => {
    expect(projectGrid(parse(SHARED), 4).favorites).toEqual(['1m', '5m', '15m', '1h', 'D'])
  })
})

describe('a web layout larger than the cap (Review Focus 1)', () => {
  test('grid8 at four: p0..p3 in reading order on an even 2x2, active p0, the emptied group gone', () => {
    const p = projectGrid(parse(GRID8), 4)
    const ws = workspaceOf(p)
    // the panes are listed out of reading order in the fixture: the slots decide
    expect(GRID8.workspace.panes.slice(0, 4).map((x) => x.id)).not.toEqual(['p0', 'p1', 'p2', 'p3'])
    expect(panesOf(p).map((x) => x.id)).toEqual(['p0', 'p1', 'p2', 'p3'])
    expect(ws.layout).toEqual({
      rows: 2,
      columns: 2,
      slots: [
        { paneId: 'p0', row: 0, column: 0, rowSpan: 1, columnSpan: 1 },
        { paneId: 'p1', row: 0, column: 1, rowSpan: 1, columnSpan: 1 },
        { paneId: 'p2', row: 1, column: 0, rowSpan: 1, columnSpan: 1 },
        { paneId: 'p3', row: 1, column: 1, rowSpan: 1, columnSpan: 1 },
      ],
      preset: '2x2',
      rowWeights: [1, 1],
      columnWeights: [1, 1],
    })
    // the web's active pane (p6) is not shown: the first kept one is active
    expect(ws.activePaneId).toBe('p0')
    // group b's panes (p6, p7) are all dropped, so the group goes; a keeps its channels
    const sync = ws.sync as Obj & { groups: Obj[] }
    expect(sync.groups).toEqual([GRID8.workspace.sync.groups[0]])
    expect(sync).toMatchObject({ crosshair: true, viewport: false, symbol: false, interval: false })
    expect(p.report).toEqual({ panesOnWeb: 8, panesShown: 4, drawingsLeftOnWeb: 2 })
    // the dropped panes leave nothing behind
    expect(Object.keys(p.drawings).every((id) => ['p0', 'p1', 'p2', 'p3'].includes(id))).toBe(true)
    expect(JSON.stringify(p)).not.toContain('HDFCBANK')
    // a light theme and a comparison stay on the web
    expect(p.settings.p2).toEqual({ 'canvas.grid.horzLines': false })
    expect(paneOf(p, 'p2').comparisons).toEqual([])
  })

  test('p1 takes its ws: entry over grid; an instrument the context has none for falls back to grid', () => {
    const p = projectGrid(parse(GRID8), 4)
    expect(GRID8.workspace_context).toBe(WS)
    expect(paneOf(p, 'p1').chart.drawings).toEqual(GRID8.drawings[WS].p1['NSE:INFY'])
    expect(paneOf(p, 'p1').chart.drawings).not.toEqual(GRID8.drawings.grid.p1['NSE:INFY'])
    expect(p.drawings.p1).toEqual([
      { exchange: 'NSE_INDEX', symbol: 'NIFTY', doc: GRID8.drawings.grid.p1['NSE_INDEX:NIFTY'] },
    ])
    expect(paneOf(p, 'p0').chart.drawings).toEqual(GRID8.drawings.grid.p0['NSE_INDEX:NIFTY'])
    expect(paneOf(p, 'p2').chart.drawings).toEqual(GRID8.drawings[WS].p2['NSE_INDEX:BANKNIFTY'])
    // a pane with no drawings has none
    expect(paneOf(p, 'p3').chart).not.toHaveProperty('drawings')
  })

  test("at the TV's cap (four) the shared example fits and grid8 shows four of eight", () => {
    expect(TV_MAX_PANES).toBe(4)
    expect(projectGrid(parse(SHARED), TV_MAX_PANES)).toEqual(projectGrid(parse(SHARED), 4))
    expect(projectGrid(parse(SHARED), TV_MAX_PANES).report.panesShown).toBe(2)
    const p = projectGrid(parse(GRID8), TV_MAX_PANES)
    expect(panesOf(p).map((x) => x.id)).toEqual(['p0', 'p1', 'p2', 'p3'])
    expect(p.report).toMatchObject({ panesOnWeb: 8, panesShown: 4 })
  })

  test('cap 1 keeps p0 alone on 1x1', () => {
    const p = projectGrid(parse(SHARED), 1)
    const ws = workspaceOf(p)
    expect(panesOf(p).map((x) => x.id)).toEqual(['p0'])
    expect(ws.layout).toEqual({
      rows: 1,
      columns: 1,
      slots: [{ paneId: 'p0', row: 0, column: 0, rowSpan: 1, columnSpan: 1 }],
      preset: '1x1',
      rowWeights: [1],
      columnWeights: [1],
    })
    expect(ws.activePaneId).toBe('p0')
    expect(p.report).toEqual({ panesOnWeb: 2, panesShown: 1, drawingsLeftOnWeb: 0 })
    expect(Object.keys(p.drawings)).toEqual(['p0'])
  })

  test('capLayout: two or three panes on one row, four to six on two', () => {
    const layout = GRID8.workspace.layout
    const shape = (max: number) => {
      const c = capLayout(layout, max).layout as Obj
      return [c.rows, c.columns, c.preset]
    }
    expect(shape(2)).toEqual([1, 2, '1x2'])
    expect(shape(3)).toEqual([1, 3, '1x3'])
    expect(shape(4)).toEqual([2, 2, '2x2'])
    expect(shape(6)).toEqual([2, 3, '2x3'])
    // five panes on two rows of three: no preset names it
    expect(shape(5)).toEqual([2, 3, undefined])
    expect(capLayout(layout, 5).kept).toEqual(['p0', 'p1', 'p2', 'p3', 'p4'])
    // a layout that fits is the very object it was given
    expect(capLayout(layout, 8).layout).toBe(layout)
    expect(capLayout(layout, 8).kept).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
  })
})

describe('an expired future on the web (contributor, 10 Dec: "swap expired futures for the index")', () => {
  const FUT = 'NFO:NIFTY27OCT26FUT'
  /** The shared example with p0 on NIFTY's October future, which has drawings of its own. */
  function withFuture(): ChartSetup {
    const d = clone(SHARED) as unknown as Obj & { workspace: { panes: Obj[] }; drawings: Obj }
    Object.assign(d.workspace.panes[0] as Obj, {
      exchange: 'NFO',
      symbol: 'NIFTY27OCT26FUT',
      variant: { session: 'regular' },
    })
    const p0 = (d.drawings.grid as Obj).p0 as Obj
    p0[FUT] = { ...(p0['NSE_INDEX:NIFTY'] as Obj) }
    return parse(d)
  }
  const AFTER = Date.UTC(2026, 11, 10, 3, 30) // 10 Dec 2026, 09:00 IST
  const BEFORE = Date.UTC(2026, 9, 1, 3, 30) // 1 Oct 2026

  test('once expired, the pane shows the index, with the index’s drawings and its default data', () => {
    const p = projectGrid(withFuture(), 4, AFTER)
    const pane = paneOf(p, 'p0')
    expect(pane).toMatchObject({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
    expect(pane).not.toHaveProperty('variant')
    expect(pane.chart.drawings).toEqual(paneOf(projectGrid(parse(SHARED), 4), 'p0').chart.drawings)
    // the future's own drawings stay with the future, beside the pane, as any other instrument's
    expect(p.drawings.p0?.map((x) => `${x.exchange}:${x.symbol}`)).toContain(FUT)
    // the other pane is the web's
    expect(paneOf(p, 'p1')).toMatchObject({ exchange: 'NSE', symbol: 'INFY' })
  })

  test('before it expires, the pane is the web’s future', () => {
    const pane = paneOf(projectGrid(withFuture(), 4, BEFORE), 'p0')
    expect(pane).toMatchObject({
      exchange: 'NFO',
      symbol: 'NIFTY27OCT26FUT',
      variant: { session: 'regular' },
    })
  })
})

test('revision 0 gives workspace: null', () => {
  expect(projectGrid(parse(EMPTY), 4)).toEqual({
    workspace: null,
    settings: {},
    drawings: {},
    favorites: [],
    report: { panesOnWeb: 0, panesShown: 0, drawingsLeftOnWeb: 0 },
  })
})
