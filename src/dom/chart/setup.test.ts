// The web's setup on the grid page (chart sync design 11.4, TV design 7, Review Focus 2): what the
// page checks before the grid sees the workspace, so a study or a feature the TV cannot run costs
// only that study or feature, in its own pane, and never the layout. Each step against the shared
// example; the page as a whole is grid.test.ts.
// every built-in, as the page has them (GridDom imports the tiers)
import './tiers'
import { Chart, registerIndicator } from 'openalgo-charts'
import { type ChartGrid, createChartGrid } from 'openalgo-charts/widget'
import type { GridInit } from '~/dom/bridge/protocol'
import { gridOptions } from './gridOptions'
import {
  applyPaneSettings,
  applyWithRetry,
  filterWorkspace,
  NOTHING_REGISTERED,
  type Registration,
} from './setup'
import { stubCanvas } from './testCanvas'
import { fixtureGridInit, fixtureProjection, fixtureSetup, INTERVALS } from './testSync'

type Obj = Record<string, unknown>
type Pane = Obj & { id: string; chart: Obj & { indicators: Obj[] }; settings: Obj }
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const workspace = () => clone(fixtureProjection().workspace) as unknown as Obj & { panes: Pane[] }
const paneOf = (ws: Obj | null, id: string) => {
  const pane = ((ws?.panes ?? []) as Pane[]).find((p) => p.id === id)
  if (!pane) throw new Error(`no pane ${id}`)
  return pane
}
/** The link groups a filtered workspace keeps. */
const groupsOf = (r: { workspace: Obj | null }) => (r.workspace?.sync as Obj | undefined)?.groups
const studies = (ws: Obj | null, id: string) =>
  paneOf(ws, id).chart.indicators.map((i) => i.indicatorId)

let restoreCanvas: () => void
beforeAll(() => {
  restoreCanvas = stubCanvas()
})
afterAll(() => restoreCanvas())

describe('the filter (design 11.4 step 3, per pane)', () => {
  test('custom JavaScript is off: every study from custom_ids goes from its pane, the built-ins stay', () => {
    const r = filterWorkspace(workspace(), fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    expect(studies(r.workspace, 'p0')).toEqual(['rsi'])
    expect(studies(r.workspace, 'p1')).toEqual(['sma'])
    expect(r.dropped).toEqual([
      // so a web ema a custom module replaced never computes as the built-in, which is registered
      { pane: 'p0', id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
      // not registered: no source compiled on this page
      { pane: 'p0', id: 'openscript:rsi_div', reason: 'unknown_study', file: 'rsi_div.oscript' },
      { pane: 'p0', id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
      { pane: 'p0', id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
    ])
    // the rest of the workspace is the web's
    expect(r.workspace?.layout).toEqual(workspace().layout)
    expect(r.workspace?.activePaneId).toBe('p1')
    expect(paneOf(r.workspace, 'p1')).toMatchObject({ interval: '15m', chartType: 'line' })
  })

  test('an OpenScript study that compiled stays; one that did not says why', () => {
    registerIndicator({
      id: 'openscript:levels',
      name: 'Levels',
      placement: 'onchart',
      inputs: [],
      plots: [{ key: 'v', type: 'line' }],
      calc: (bars: unknown[]) => ({ v: bars.map(() => null) }),
    } as never)
    const reg: Registration = {
      customJs: 'off',
      scripts: new Map([
        ['openscript:levels', { ok: true, ids: new Set(['openscript:levels']) }],
        ['openscript:broken', { ok: false, reason: 'script_error', detail: 'OS1012 at line 7' }],
      ]),
    }
    const ws = workspace()
    paneOf(ws, 'p1').chart.indicators.push(
      { instanceId: 'x', indicatorId: 'openscript:levels' },
      { instanceId: 'y', indicatorId: 'openscript:broken' },
    )
    const r = filterWorkspace(ws, fixtureSetup(), reg, INTERVALS)
    expect(studies(r.workspace, 'p1')).toEqual(['sma', 'openscript:levels'])
    expect(r.dropped.filter((d) => d.pane === 'p1')).toEqual([
      {
        pane: 'p1',
        id: 'openscript:broken',
        reason: 'script_error',
        file: 'broken.oscript',
        detail: 'OS1012 at line 7',
      },
    ])
  })

  // Review Focus 2: a pane the TV cannot run as saved
  test('an unknown study, a custom ema, a comparison, an unknown chart type, an interval no longer offered and a light theme cost that pane only', () => {
    const ws = workspace()
    const p1 = paneOf(ws, 'p1')
    p1.chart.indicators.push(
      { instanceId: 'a', indicatorId: 'supertrend-x', settings: {} },
      { instanceId: 'b', indicatorId: 'supertrend-x', settings: {} },
      { instanceId: 'c', indicatorId: 'ema', settings: { length: 9 } },
    )
    Object.assign(p1, {
      chartType: 'hyper-candle',
      interval: '2h',
      comparisons: [{ id: 'c1', symbol: 'TCS', exchange: 'NSE', visible: true }],
      settings: { 'widget.theme': 'light', 'canvas.grid.vertLines': true },
    })
    const r = filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    // p1 keeps its sma; its unknown study is reported once, its ema as a custom module's
    expect(studies(r.workspace, 'p1')).toEqual(['sma'])
    expect(r.dropped.filter((d) => d.pane === 'p1')).toEqual([
      { pane: 'p1', id: 'supertrend-x', reason: 'unknown_study' },
      { pane: 'p1', id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
    ])
    expect(paneOf(r.workspace, 'p1')).toMatchObject({
      chartType: 'candlestick',
      interval: '5m',
      comparisons: [],
      settings: { 'canvas.grid.vertLines': true },
    })
    expect(paneOf(r.workspace, 'p1').settings).not.toHaveProperty('widget.theme')
    // p0 is as the web has it, less its own custom studies
    expect(paneOf(r.workspace, 'p0')).toMatchObject({
      symbol: 'NIFTY',
      interval: '5m',
      chartType: 'candlestick',
    })
    expect(studies(r.workspace, 'p0')).toEqual(['rsi'])
    // a transform is a chart type too
    paneOf(ws, 'p1').chartType = 'heikin-ashi'
    expect(
      paneOf(filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS).workspace, 'p1')
        .chartType,
    ).toBe('heikin-ashi')
  })

  test('without a setup nothing is custom; ids and details are cut to the bridge limits; no workspace is null', () => {
    const r = filterWorkspace(workspace(), null, NOTHING_REGISTERED, INTERVALS)
    // with no chart sync, ema is the built-in
    expect(studies(r.workspace, 'p0')).toEqual(['ema', 'rsi'])
    expect(r.dropped.map((d) => [d.pane, d.id, d.reason])).toEqual([
      ['p0', 'openscript:rsi_div', 'unknown_study'],
      ['p0', 'vwap_bands', 'unknown_study'],
      ['p0', 'oi_feed', 'unknown_study'],
    ])
    const ws = workspace()
    paneOf(ws, 'p1').chart.indicators = [{ indicatorId: 'x'.repeat(300) }, 'not a study' as never]
    const long = filterWorkspace(ws, null, NOTHING_REGISTERED, INTERVALS)
    expect(long.dropped.at(-1)?.id).toHaveLength(128)
    expect(studies(long.workspace, 'p1')).toEqual([])
    for (const bad of [null, 'ws', [], { panes: 'x' }]) {
      expect(filterWorkspace(bad, null, NOTHING_REGISTERED, INTERVALS)).toEqual({
        workspace: null,
        dropped: [],
      })
    }
  })
})

describe('link groups the grid would refuse', () => {
  // The grid refuses a whole workspace whose linked charts disagree on a channel they link
  // (openalgo-charts grid-links.ts checkLinks): the web never saves one, but a hand-edited or older
  // document may hold one. The page keeps each pane as the web has it and that group's channel off.
  const linked = (sync: Obj, groups: Record<string, string>) => {
    const ws = workspace()
    ws.sync = sync
    for (const pane of ws.panes) {
      const group = groups[pane.id]
      if (group === undefined) delete pane.linkGroup
      else pane.linkGroup = group
    }
    return ws
  }

  test('a group linking intervals its panes do not share keeps them, with interval linking off', () => {
    const ws = linked(
      {
        crosshair: true,
        viewport: false,
        symbol: false,
        interval: false,
        groups: [
          { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: false, interval: true },
        ],
      },
      { p0: 'a', p1: 'a' },
    )
    const r = filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    expect((r.workspace?.sync as Obj | undefined)?.groups).toEqual([
      { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: false, interval: false },
    ])
    expect([paneOf(r.workspace, 'p0').interval, paneOf(r.workspace, 'p1').interval]).toEqual([
      '5m',
      '15m',
    ])
    // with no groups, the desk's own channels, the same way; agreeing ones stay on
    const desk = linked({ crosshair: true, viewport: true, symbol: true, interval: false }, {})
    paneOf(desk, 'p1').interval = '5m'
    const flat = filterWorkspace(desk, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    expect(flat.workspace?.sync).toEqual({
      crosshair: true,
      viewport: true,
      symbol: false,
      interval: false,
    })
    const same = linked({ crosshair: true, viewport: true, symbol: false, interval: true }, {})
    paneOf(same, 'p1').interval = '5m'
    expect(
      filterWorkspace(same, null, NOTHING_REGISTERED, INTERVALS).workspace?.sync,
    ).toMatchObject({ interval: true })
  })

  test('symbols compare as the grid compares them: exactly, so a case-only difference is a difference', () => {
    const ws = linked(
      {
        crosshair: true,
        viewport: false,
        symbol: false,
        interval: false,
        groups: [
          { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: true, interval: false },
        ],
      },
      { p0: 'a', p1: 'a' },
    )
    Object.assign(paneOf(ws, 'p0'), { symbol: 'INFY', exchange: 'NSE' })
    Object.assign(paneOf(ws, 'p1'), { symbol: 'infy', exchange: 'NSE' })
    const r = filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    expect((r.workspace?.sync as Obj | undefined)?.groups).toEqual([
      { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: false, interval: false },
    ])
    // and the same symbol on another exchange is another instrument
    Object.assign(paneOf(ws, 'p1'), { symbol: 'INFY', exchange: 'BSE' })
    expect(groupsOf(filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS))).toEqual([
      { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: false, interval: false },
    ])
    // the same instrument, exactly, keeps the link
    Object.assign(paneOf(ws, 'p1'), { symbol: 'INFY', exchange: 'NSE' })
    expect(groupsOf(filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS))).toEqual([
      { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: true, interval: false },
    ])
  })

  test('a pane in a group the workspace does not declare is in none', () => {
    const ws = linked(
      { crosshair: true, viewport: false, symbol: false, interval: false, groups: [] },
      { p1: 'gone' },
    )
    const r = filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
    expect(paneOf(r.workspace, 'p1')).not.toHaveProperty('linkGroup')
  })

  test('a real grid applies what the filter left of a disagreeing group', () => {
    const ws = linked(
      {
        crosshair: true,
        viewport: false,
        symbol: false,
        interval: false,
        groups: [
          { id: 'a', name: 'Pair', crosshair: true, viewport: true, symbol: true, interval: true },
        ],
      },
      { p0: 'a', p1: 'a' },
    )
    const container = document.createElement('div')
    document.body.append(container)
    const grid = createChartGrid(container, {
      ...gridOptions(fixtureGridInit(), {
        scheme: 'dark',
        feed: () => ({ getBars: async () => [] }),
      }),
      symbol: undefined,
    })
    try {
      expect(grid.applyWorkspace(ws as never)).toMatchObject({ applied: false })
      const r = filterWorkspace(ws, fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
      expect(grid.applyWorkspace(r.workspace as never)).toEqual({ applied: true })
      expect(grid.cells().map((c) => [c.id, c.widget.symbol(), c.widget.interval()])).toEqual([
        ['p0', 'NIFTY', '5m'],
        ['p1', 'INFY', '15m'],
      ])
      expect(grid.linkGroups().map((g) => g.id)).toEqual(['a'])
    } finally {
      grid.destroy()
      container.remove()
    }
  })
})

describe('the apply and its retry (design 11.4 step 4, per pane)', () => {
  /** A grid that refuses with each reason in turn, then applies. */
  function refusing(...reasons: string[]) {
    const seen: Obj[] = []
    const grid: Pick<ChartGrid, 'applyWorkspace'> = {
      applyWorkspace: (payload) => {
        seen.push(clone(payload) as unknown as Obj)
        const reason = reasons.shift()
        return reason === undefined ? { applied: true } : { applied: false, reason }
      },
    }
    return { grid, seen }
  }
  const sessions = { instanceId: 's1', indicatorId: 'openscript:sessions', settings: {} }
  const custom = (id: string) => id.startsWith('openscript:')

  test('a refusal that names a study drops it from that pane; else a custom study; each once', () => {
    const ws = workspace()
    paneOf(ws, 'p1').chart.indicators.push(sessions, { instanceId: 's2', indicatorId: 'rsi' })
    const { grid, seen } = refusing(
      'p1: Invalid study input "session" for Sessions',
      'p1: unavailable study rsi',
    )
    const r = applyWithRetry(grid, ws, custom)
    expect(r).toEqual({
      applied: true,
      dropped: [
        {
          pane: 'p1',
          id: 'openscript:sessions',
          reason: 'settings_mismatch',
          detail: 'Invalid study input "session" for Sessions',
        },
        { pane: 'p1', id: 'rsi', reason: 'settings_mismatch', detail: 'unavailable study rsi' },
      ],
    })
    expect(seen.map((w) => studies(w, 'p1'))).toEqual([
      ['sma', 'openscript:sessions', 'rsi'],
      ['sma', 'rsi'],
      ['sma'],
    ])
    // the other pane is applied as it came, every time
    expect(
      seen.every(
        (w) => studies(w, 'p0').join() === 'ema,rsi,openscript:rsi_div,vwap_bands,oi_feed',
      ),
    ).toBe(true)
  })

  test("a refusal naming no study of a pane with no custom study drops that pane's whole study list", () => {
    const { grid, seen } = refusing('p1: the chart state could not be restored')
    const r = applyWithRetry(grid, workspace(), custom)
    expect(r.applied).toBe(true)
    expect(r.dropped).toEqual([
      {
        pane: 'p1',
        id: 'sma',
        reason: 'settings_mismatch',
        detail: 'the chart state could not be restored',
      },
    ])
    expect(seen.map((w) => studies(w, 'p1'))).toEqual([['sma'], []])
  })

  test('a refusal that names no pane, or a pane with nothing left to drop, is the reason', () => {
    const none = applyWithRetry(refusing('layout slots overlap').grid, workspace(), custom)
    expect(none).toEqual({ applied: false, dropped: [], reason: 'layout slots overlap' })
    const forever = refusing(...Array.from({ length: 10 }, () => 'p1: unknown interval 2h'))
    const r = applyWithRetry(forever.grid, workspace(), custom)
    expect(r.applied).toBe(false)
    expect(r.reason).toBe('p1: unknown interval 2h')
    // sma went once, then there was nothing left of p1 to try without
    expect(r.dropped.map((d) => d.id)).toEqual(['sma'])
    expect(forever.seen).toHaveLength(2)
  })

  test('a study the widget refuses is restored without it on a real grid, and the other pane applies', () => {
    registerIndicator({
      id: 'openscript:sessions',
      name: 'Sessions',
      placement: 'onchart',
      inputs: [{ key: 'session', type: 'session', label: 'Session', default: '0915-1530' }],
      plots: [{ key: 'v', type: 'line' }],
      calc: (bars: unknown[]) => ({ v: bars.map(() => null) }),
    } as never)
    const container = document.createElement('div')
    document.body.append(container)
    const grid = createChartGrid(container, {
      ...gridOptions(fixtureGridInit(), {
        scheme: 'dark',
        feed: () => ({ getBars: async () => [] }),
      }),
      symbol: undefined,
    })
    try {
      const ws = filterWorkspace(workspace(), fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
        .workspace as Obj
      paneOf(ws, 'p1').chart.indicators.push({
        ...sessions,
        paneIndex: 0,
        settings: { session: 'not a session' },
      })
      const r = applyWithRetry(grid, ws, custom)
      expect(r.applied).toBe(true)
      expect(r.dropped).toEqual([
        {
          pane: 'p1',
          id: 'openscript:sessions',
          reason: 'settings_mismatch',
          detail: expect.stringMatching(/^Invalid study input "session"/),
        },
      ])
      const ids = (id: string) =>
        grid
          .cells()
          .find((c) => c.id === id)
          ?.widget.chart.indicators()
          .map((i) => i.indicatorId)
      expect([ids('p0'), ids('p1')]).toEqual([['rsi'], ['sma']])
      expect(document.querySelectorAll('.oac-toast')).toHaveLength(0)
    } finally {
      grid.destroy()
      container.remove()
    }
  })
})

describe("the web's pane settings (design 11.4 step 5)", () => {
  test('each pane takes its own, an unknown key ignored; a field that refuses names its pane', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const init: GridInit = fixtureGridInit()
    const grid = createChartGrid(container, {
      ...gridOptions(init, { scheme: 'dark', feed: () => ({ getBars: async () => [] }) }),
      symbol: undefined,
    })
    try {
      const ws = filterWorkspace(workspace(), fixtureSetup(), NOTHING_REGISTERED, INTERVALS)
        .workspace as Obj
      expect(applyWithRetry(grid, ws, () => false).applied).toBe(true)
      const chart = (id: string) => grid.cells().find((c) => c.id === id)?.widget.chart as Chart
      // p0's own chart state turns its vertical lines off already; p1's has no grid of its own
      expect(chart('p1').gridOptions()).toMatchObject({ vertLines: true, horzLines: true })
      const refused = applyPaneSettings(grid, {
        p1: { 'canvas.grid.vertLines': false, 'not.a.key': 1, 'canvas.grid.spacing': 80 },
        p0: { 'canvas.grid.horzLines': false, odd: [1] },
        p9: { 'canvas.grid.vertLines': false },
      })
      expect(refused).toEqual([])
      expect(chart('p1').gridOptions()).toMatchObject({ vertLines: false, spacing: 80 })
      expect(chart('p0').gridOptions()).toMatchObject({ vertLines: false, horzLines: false })
      // a field whose write throws: the pane is named, and its other fields still land
      const real = Chart.prototype.setGridOptions
      jest.spyOn(Chart.prototype, 'setGridOptions').mockImplementation(function (
        this: Chart,
        o: Parameters<Chart['setGridOptions']>[0],
      ) {
        if (o.spacing === 40) throw new Error('refused')
        return real.call(this, o)
      })
      expect(
        applyPaneSettings(grid, {
          p0: { 'canvas.grid.spacing': 40, 'canvas.grid.horzLines': true },
        }),
      ).toEqual(['p0'])
      expect(chart('p0').gridOptions().horzLines).toBe(true)
    } finally {
      jest.restoreAllMocks()
      grid.destroy()
      container.remove()
    }
  })
})
