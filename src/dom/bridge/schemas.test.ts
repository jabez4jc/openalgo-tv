// The TV's bridge schemas: what the grid page may send native (requests, aborts, socket frames and
// the grid's events, each strict and bounded) and what native delivers. No storage, no intent.
import { type GridReady, MAX_SNAPSHOT_CHARS, type PaneInfo } from './protocol'
import {
  DomToNativeSchema,
  MAX_CATALOG_STUDIES,
  MAX_GRID_PANES,
  NativeToDomBatchSchema,
  parseDomToNative,
} from './schemas'

const req = {
  v: 1,
  kind: 'request',
  rid: 1,
  method: 'POST',
  path: '/api/v1/history',
  body: { symbol: 'INFY' },
}
const ok = (x: unknown) => DomToNativeSchema.safeParse(x).success
const event = (e: object) => ({ v: 1, kind: 'event', ...e })

const pane = (o: Partial<PaneInfo> = {}): PaneInfo => ({
  id: 'p0',
  symbol: 'NIFTY',
  exchange: 'NSE_INDEX',
  interval: '5m',
  chartType: 'candlestick',
  studies: [{ instanceId: 'i1', indicatorId: 'ema', name: 'EMA' }],
  status: 'ready',
  ...o,
})
const info = (o: Partial<GridReady> = {}): GridReady => ({
  panes: [pane()],
  active: 'p0',
  csp: true,
  indicators: 113,
  dropped: [],
  catalog: {
    chartTypes: [{ id: 'candlestick', name: 'Candles' }],
    studies: [{ id: 'ema', name: 'EMA', category: 'trend' }],
  },
  ...o,
})
const ready = (i: object) => event({ name: 'ready', info: i })

test('a DOM request parses', () => expect(ok(req)).toBe(true))

test('a PUT and a DELETE parse; another verb does not', () => {
  expect(ok({ ...req, method: 'PUT', path: '/api/v1/x' })).toBe(true)
  expect(ok({ ...req, method: 'DELETE', path: '/api/v1/x', body: undefined })).toBe(true)
  expect(ok({ ...req, method: 'PATCH' })).toBe(false)
})

test('another version, an unknown kind or an extra key is refused', () => {
  expect(ok({ ...req, v: 2 })).toBe(false)
  const { v: _v, ...noVersion } = req
  expect(ok(noVersion)).toBe(false)
  expect(ok({ ...req, query: { a: 1 } })).toBe(false)
  expect(ok({ ...req, query: { a: 'b' } })).toBe(true)
  expect(ok({ ...req, kind: 'eval' })).toBe(false)
  expect(ok({ ...req, x: 1 })).toBe(false)
})

test.each(['https://evil.example/x', '/api/../auth/x', '//host/x', '\\x', 'api/v1/x'])(
  'the path %s is refused',
  (path) => expect(ok({ ...req, path })).toBe(false),
)

test('every message kind the TV page sends parses', () => {
  for (const m of [
    { v: 1, kind: 'abort', rid: 3 },
    { v: 1, kind: 'socket', sid: 0, op: 'open', url: 'wss://native.invalid/ws' },
    { v: 1, kind: 'socket', sid: 999, op: 'send', data: '{}' },
    { v: 1, kind: 'socket', sid: 1, op: 'close' },
    event({ name: 'loaded' }),
    ready(info()),
    event({ name: 'pane', pane: pane() }),
    event({ name: 'active', id: 'p1' }),
    event({
      name: 'layout',
      cells: [{ id: 'p0', x: 0, y: 0, w: 480, h: 270 }],
      maximized: null,
      viewport: { w: 864, h: 442 },
    }),
    event({ name: 'layout', cells: [], maximized: 'p0', viewport: { w: 1, h: 1 } }),
    event({ name: 'snapshot', workspace: { layout: { rows: 1 } } }),
    event({ name: 'error', message: 'x' }),
    event({ name: 'error', message: 'x', load: true }),
    event({ name: 'error', message: 'x', pane: 'p0' }),
    event({ name: 'link', url: 'https://openalgo.in' }),
  ])
    expect({ m, ok: ok(m) }).toEqual({ m, ok: true })
})

test('the TV page has no storage and no intent: both are refused', () => {
  for (const m of [
    { v: 1, kind: 'storage', op: 'get', key: 'k' },
    { v: 1, kind: 'storage', op: 'set', key: 'k', value: 'v' },
    { v: 1, kind: 'intent', intent: { type: 'symbol', inst: { exchange: 'NSE', symbol: 'INFY' } } },
    event({ name: 'toolReady', info: { page: 'gex', csp: true, webgl: true } }),
    event({ name: 'reload' }),
  ])
    expect(ok(m)).toBe(false)
})

test('ready carries every pane, what was left out, and the catalog, each bounded and strict', () => {
  expect(ok(ready(info({ customJs: 'off' })))).toBe(true)
  expect(ok(ready(info({ dropped: [{ pane: 'p0', id: 'ema', reason: 'custom_js_off' }] })))).toBe(
    true,
  )
  // a pane in error carries its message, at most 200 characters
  expect(ok(ready(info({ panes: [pane({ status: 'error', message: 'x'.repeat(200) })] })))).toBe(
    true,
  )
  expect(ok(ready(info({ panes: [pane({ status: 'error', message: 'x'.repeat(201) })] })))).toBe(
    false,
  )
  // a study's category may be empty (a library study without one)
  expect(
    ok(
      ready(
        info({
          catalog: { chartTypes: [], studies: [{ id: 'x', name: 'X', category: '' }] },
        }),
      ),
    ),
  ).toBe(true)
  const studies = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `S${i}`, category: 'c' }))
  expect(MAX_CATALOG_STUDIES).toBe(512)
  expect(ok(ready(info({ catalog: { chartTypes: [], studies: studies(512) } })))).toBe(true)
  expect(ok(ready(info({ catalog: { chartTypes: [], studies: studies(513) } })))).toBe(false)
  // no more panes than the largest web grid
  expect(MAX_GRID_PANES).toBe(8)
  const panes = (n: number) => Array.from({ length: n }, (_, i) => pane({ id: `p${i}` }))
  expect(ok(ready(info({ panes: panes(8) })))).toBe(true)
  expect(ok(ready(info({ panes: panes(9) })))).toBe(false)
  for (const bad of [
    info({ panes: [] }),
    { ...info(), extra: 1 },
    { ...info(), csp: 'yes' },
    info({ panes: [{ ...pane(), extra: 1 } as PaneInfo] }),
    info({ panes: [pane({ status: 'done' as PaneInfo['status'] })] }),
    info({ panes: [pane({ symbol: 'X'.repeat(65) })] }),
    info({ dropped: [{ pane: 'p0', id: 'ema', reason: 'because' as 'custom_js_off' }] }),
    info({ dropped: [{ id: 'ema', reason: 'custom_js_off' } as GridReady['dropped'][number]] }),
    info({
      dropped: Array.from({ length: 257 }, () => ({
        pane: 'p0',
        id: 'ema',
        reason: 'custom_js_off' as const,
      })),
    }),
    info({ customJs: 'maybe' as 'off' }),
    info({ catalog: { chartTypes: [], studies: [{ id: 'x', name: 'X' }] } as never }),
  ])
    expect({ bad, ok: ok(ready(bad)) }).toEqual({ bad, ok: false })
})

test('ready names the panes whose web chart settings the TV refused in part, bounded', () => {
  expect(ok(ready(info({ settingsRefused: ['p1'] })))).toBe(true)
  expect(ok(ready(info({ settingsRefused: [] })))).toBe(true)
  expect(ok(ready(info({ settingsRefused: [''] })))).toBe(false)
  expect(ok(ready(info({ settingsRefused: ['x'.repeat(65)] })))).toBe(false)
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)
  expect(ok(ready(info({ settingsRefused: ids(8) })))).toBe(true)
  expect(ok(ready(info({ settingsRefused: ids(9) })))).toBe(false)
})

test('ready may say whether the grid lines show (task 8); only as true or false', () => {
  expect(ok(ready(info({ gridLines: true })))).toBe(true)
  expect(ok(ready(info({ gridLines: false })))).toBe(true)
  expect(ok(ready(info({})))).toBe(true)
  expect(ok(ready(info({ gridLines: 'on' as unknown as boolean })))).toBe(false)
  expect(ok(ready(info({ gridLines: null as unknown as boolean })))).toBe(false)
})

test("a pane whose chart is behind is 'stale' with its reason, in ready and in a pane event; another status is refused", () => {
  const stale = pane({ status: 'stale', message: 'openalgo-charts: history request failed (502)' })
  expect(ok(event({ name: 'pane', pane: stale }))).toBe(true)
  expect(ok(ready(info({ panes: [stale] })))).toBe(true)
  expect(
    ok(event({ name: 'pane', pane: pane({ status: 'stale', message: 'x'.repeat(201) }) })),
  ).toBe(false)
  for (const status of ['loading', 'ready', 'empty', 'error', 'stale'] as const) {
    expect([status, ok(event({ name: 'pane', pane: pane({ status }) }))]).toEqual([status, true])
  }
  for (const status of ['refreshing', 'unsupported', 'closed', '']) {
    const bad = pane({ status: status as PaneInfo['status'] })
    expect([status, ok(event({ name: 'pane', pane: bad }))]).toEqual([status, false])
  }
})

test("a pane's studies carry the settings the TV can change (task 9a): numbers, switches, choices and colours, each strict and bounded", () => {
  const halftrend = {
    instanceId: 'i9',
    indicatorId: 'halftrend',
    name: 'HalfTrend',
    inputs: [
      { key: 'amplitude', label: 'Amplitude', kind: 'number', value: 2, min: 1, max: 100, step: 1 },
      { key: 'showLabels', label: 'Show Buy/Sell Labels', kind: 'boolean', value: true },
      {
        key: 'source',
        label: 'Source',
        kind: 'choice',
        value: 'close',
        options: [
          { label: 'Close', value: 'close' },
          { label: 'Open', value: 'open' },
        ],
      },
      { key: 'upColor', label: 'Uptrend', kind: 'color', value: '#2962ff' },
    ],
  }
  const withStudy = (s: object) => event({ name: 'pane', pane: pane({ studies: [s as never] }) })
  expect(ok(withStudy(halftrend))).toBe(true)
  expect(ok(ready(info({ panes: [pane({ studies: [halftrend as never] })] })))).toBe(true)
  // a study without them still parses (an older page's)
  expect(ok(withStudy({ instanceId: 'i1', indicatorId: 'ema', name: 'EMA' }))).toBe(true)
  const input = (i: object) => withStudy({ ...halftrend, inputs: [i] })
  for (const bad of [
    { key: 'a', label: 'A', kind: 'number', value: Number.NaN },
    { key: 'a', label: 'A', kind: 'number', value: '2' },
    { key: 'a', label: 'A', kind: 'boolean', value: 1 },
    { key: 'a', label: 'A', kind: 'choice', value: 'x' },
    { key: 'a', label: 'A', kind: 'choice', value: 'x', options: [{ label: 'X' }] },
    { key: 'a', label: 'A', kind: 'color', value: 7 },
    { key: 'a', label: 'A', kind: 'text', value: 'x' },
    { key: '', label: 'A', kind: 'boolean', value: true },
    { key: 'a', label: 'A', kind: 'boolean', value: true, extra: 1 },
    { key: 'a', label: 'A', kind: 'color', value: 'x'.repeat(65) },
  ]) {
    expect([bad, ok(input(bad))]).toEqual([bad, false])
  }
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      key: `k${i}`,
      label: 'K',
      kind: 'boolean',
      value: true,
    }))
  expect(ok(withStudy({ ...halftrend, inputs: many(64) }))).toBe(true)
  expect(ok(withStudy({ ...halftrend, inputs: many(65) }))).toBe(false)
  const options = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ label: `O${i}`, value: `o${i}` }))
  expect(
    ok(input({ key: 'a', label: 'A', kind: 'choice', value: 'o0', options: options(32) })),
  ).toBe(true)
  expect(
    ok(input({ key: 'a', label: 'A', kind: 'choice', value: 'o0', options: options(33) })),
  ).toBe(false)
})

test('a setting may say it is off for now and the condition that turns it on (task 9b): bounded data, never a callback', () => {
  const withInput = (i: object) =>
    event({
      name: 'pane',
      pane: pane({
        studies: [{ instanceId: 'i1', indicatorId: 'x', name: 'X', inputs: [i as never] }],
      }),
    })
  const colour = { key: 'labelColor', label: 'Label colour', kind: 'color', value: '#2962ff' }
  const when = { key: 'showLabels', is: true }
  expect(ok(withInput({ ...colour, active: false, when }))).toBe(true)
  expect(
    ok(withInput({ ...colour, when: { all: [when, { key: 'mode', isNot: ['a', 2] }] } })),
  ).toBe(true)
  expect(ok(withInput({ ...colour, when: { any: [] } }))).toBe(true)
  const deep = (n: number): object => (n === 0 ? when : { all: [deep(n - 1)] })
  expect(ok(withInput({ ...colour, when: deep(3) }))).toBe(true)
  const wide = (n: number) => ({ any: Array.from({ length: n }, () => when) })
  expect(ok(withInput({ ...colour, when: wide(16) }))).toBe(true)
  for (const bad of [
    { ...colour, active: true },
    { ...colour, active: 'no' },
    { ...colour, when: deep(4) },
    { ...colour, when: wide(17) },
    { ...colour, when: { key: 'showLabels' } },
    { ...colour, when: { key: 'showLabels', is: { nested: 1 } } },
    { ...colour, when: { key: 'showLabels', is: Number.NaN } },
    { ...colour, when: { key: 'showLabels', is: 'x'.repeat(65) } },
    { ...colour, when: { key: '', is: true } },
    { ...colour, when: { key: 'showLabels', is: true, isNot: false } },
    { ...colour, when: { key: 'showLabels', is: true, extra: 1 } },
    { ...colour, when: 'showLabels' },
  ]) {
    expect([bad, ok(withInput(bad))]).toEqual([bad, false])
  }
})

test('pane, active, layout and error events are strict', () => {
  expect(ok(event({ name: 'pane', pane: { ...pane(), extra: 1 } }))).toBe(false)
  expect(ok(event({ name: 'pane' }))).toBe(false)
  expect(ok(event({ name: 'active' }))).toBe(false)
  expect(ok(event({ name: 'active', id: '' }))).toBe(false)
  expect(ok(event({ name: 'active', id: 'x'.repeat(65) }))).toBe(false)
  const layout = { name: 'layout', cells: [], maximized: null, viewport: { w: 1, h: 1 } }
  expect(ok(event({ ...layout, viewport: { w: 1 } }))).toBe(false)
  expect(ok(event({ ...layout, maximized: undefined }))).toBe(false)
  for (const cell of [
    { id: 'p0', x: 0, y: 0, w: Number.NaN, h: 1 },
    { id: 'p0', x: 0, y: 0, w: -1, h: 1 },
    { id: 'p0', x: 0, y: 0, w: 1 },
    { id: 'p0', x: 0, y: 0, w: 1, h: 1, extra: 1 },
  ])
    expect(ok(event({ ...layout, cells: [cell] }))).toBe(false)
  expect(
    ok(
      event({
        ...layout,
        cells: Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, x: 0, y: 0, w: 1, h: 1 })),
      }),
    ),
  ).toBe(false)
  expect(ok(event({ name: 'error', message: 'x', pane: '' }))).toBe(false)
  expect(ok(event({ name: 'error', message: 'x', load: false }))).toBe(false)
})

test('a snapshot is a workspace object of at most MAX_SNAPSHOT_CHARS characters of JSON', () => {
  // `{"pad":"…"}` is the pad's length plus 10 characters
  const sized = (chars: number) => ({ pad: 'x'.repeat(chars - 10) })
  expect(JSON.stringify(sized(MAX_SNAPSHOT_CHARS))).toHaveLength(MAX_SNAPSHOT_CHARS)
  expect(ok(event({ name: 'snapshot', workspace: sized(MAX_SNAPSHOT_CHARS) }))).toBe(true)
  expect(ok(event({ name: 'snapshot', workspace: sized(MAX_SNAPSHOT_CHARS + 1) }))).toBe(false)
  for (const workspace of [null, [], 'x', 1])
    expect(ok(event({ name: 'snapshot', workspace }))).toBe(false)
  expect(ok(event({ name: 'snapshot', workspace: {}, extra: 1 }))).toBe(false)
  // deep drawings are fine: the bound is the text, not the depth
  const deep = JSON.parse(`{"a":${'['.repeat(50)}${']'.repeat(50)}}`)
  expect(ok(event({ name: 'snapshot', workspace: deep }))).toBe(true)
  // a cycle cannot cross the bridge as JSON; parseDomToNative refuses it rather than throwing
  const cyclic: Record<string, unknown> = {}
  cyclic.self = cyclic
  expect(parseDomToNative(event({ name: 'snapshot', workspace: cyclic })).success).toBe(false)
})

test('a snapshot may carry the panes a smaller layout hid, and a layout the panes it made to fill (task 11b)', () => {
  const hiddenPane = { id: 'p1', symbol: 'GOLD05FEB27FUT', exchange: 'MCX', interval: '15m' }
  expect(ok(event({ name: 'snapshot', workspace: {}, hidden: [hiddenPane] }))).toBe(true)
  expect(ok(event({ name: 'snapshot', workspace: {}, hidden: [] }))).toBe(true)
  for (const hidden of [null, {}, ['x'], [[]], Array.from({ length: 9 }, () => hiddenPane)])
    expect(ok(event({ name: 'snapshot', workspace: {}, hidden }))).toBe(false)
  const big = { pad: 'x'.repeat(MAX_SNAPSHOT_CHARS) }
  expect(ok(event({ name: 'snapshot', workspace: {}, hidden: [big] }))).toBe(false)
  const layout = { name: 'layout', cells: [], maximized: null, viewport: { w: 1, h: 1 } }
  expect(ok(event({ ...layout, fill: ['p4', 'p5'] }))).toBe(true)
  expect(ok(event({ ...layout, fill: [] }))).toBe(true)
  for (const fill of [null, [''], [1], Array.from({ length: 9 }, (_, i) => `p${i}`)])
    expect(ok(event({ ...layout, fill }))).toBe(false)
})

test('size limits hold', () => {
  const send = { v: 1, kind: 'socket', sid: 1, op: 'send' }
  expect(ok({ ...send, data: 'x'.repeat(65_536) })).toBe(true)
  expect(ok({ ...send, data: 'x'.repeat(65_537) })).toBe(false)
  expect(ok({ ...send, sid: 1000, data: '' })).toBe(false)
  expect(ok({ ...send, sid: -1, data: '' })).toBe(false)
  expect(ok({ v: 1, kind: 'abort', rid: -1 })).toBe(false)
  expect(ok({ v: 1, kind: 'abort', rid: 2 ** 53 })).toBe(false)
  expect(ok({ ...req, path: `/${'a'.repeat(256)}` })).toBe(false)
  expect(ok(event({ name: 'error', message: 'x'.repeat(500) }))).toBe(true)
  expect(ok(event({ name: 'error', message: 'x'.repeat(501) }))).toBe(false)
  expect(ok(event({ name: 'link', url: 'x'.repeat(2_049) }))).toBe(false)
})

test('a native batch parses and a malformed one does not', () => {
  const batch = [
    { kind: 'socket', sid: 1, event: 'open' },
    { kind: 'socket', sid: 1, event: 'message', data: '{}' },
    { kind: 'push', topic: 'grid.redraw', payload: null },
  ]
  expect(NativeToDomBatchSchema.safeParse(batch).success).toBe(true)
  expect(
    NativeToDomBatchSchema.safeParse([{ kind: 'socket', sid: 1, event: 'message' }]).success,
  ).toBe(false)
  expect(NativeToDomBatchSchema.safeParse([{ kind: 'eval', code: 'x' }]).success).toBe(false)
  expect(NativeToDomBatchSchema.safeParse({}).success).toBe(false)
})

describe('request body bounds', () => {
  const body = (b: unknown) => ({
    v: 1,
    kind: 'request',
    rid: 1,
    method: 'POST',
    path: '/api/v1/x',
    body: b,
  })
  const deep = (n: number) => JSON.parse('['.repeat(n) + ']'.repeat(n))
  it('refuses a deeply nested body without throwing', () => {
    for (const n of [10, 5_000, 20_000]) {
      expect(() => DomToNativeSchema.safeParse(body(deep(n)))).not.toThrow()
      expect(DomToNativeSchema.safeParse(body(deep(n))).success).toBe(false)
      expect(parseDomToNative(body(deep(n))).success).toBe(false)
    }
  })
  it('refuses an oversized body and accepts a flat one', () => {
    expect(DomToNativeSchema.safeParse(body(Array(1_001).fill(1))).success).toBe(false)
    expect(DomToNativeSchema.safeParse(body({ symbol: 'INFY', n: 1, a: [1, 2] })).success).toBe(
      true,
    )
    expect(parseDomToNative(body({ symbol: 'INFY' })).success).toBe(true)
  })
})
