// The TV's bridge contract: the phone's guard cases (without its zod schemas, which come with the
// gateway), the grid's topics, and the message kinds the TV's page may send (no storage, no intent).
import {
  type DomEvent,
  type DomToNative,
  GRID_TOPICS,
  type GridCommand,
  type GridInit,
  type GridReady,
  isNativeToDomBatch,
  type JSONValue,
  MAX_SNAPSHOT_CHARS,
} from './protocol'

const good = [
  { kind: 'socket', sid: 1, event: 'open' },
  { kind: 'socket', sid: 2, event: 'message', data: '{}' },
  { kind: 'push', topic: GRID_TOPICS.redraw, payload: { a: [1] } },
]
const bad = [
  {},
  [{ kind: 'eval', code: 'x' }],
  [{ kind: 'socket', sid: 1, event: 'message' }],
  [{ kind: 'socket', sid: 1000, event: 'open' }],
  [{ kind: 'socket', sid: 1, event: 'open', extra: 1 }],
  [{ kind: 'push', topic: 1, payload: null }],
  [{ kind: 'push', topic: 't' }],
  [{ kind: 'push', topic: 't', payload: 1, extra: 1 }],
  [null],
  [{ kind: 'socket', sid: 1.5, event: 'open' }],
]

test('the guard accepts a native batch, empty included', () => {
  expect(isNativeToDomBatch(good)).toBe(true)
  expect(isNativeToDomBatch([])).toBe(true)
})

test('the guard refuses what is not a native batch', () => {
  for (const b of bad) expect(isNativeToDomBatch(b)).toBe(false)
})

test('the grid topics are exact', () => {
  expect(GRID_TOPICS).toEqual({
    init: 'grid.init',
    command: 'grid.command',
    calendars: 'grid.calendars',
    visible: 'grid.visible',
    redraw: 'grid.redraw',
  })
  expect(MAX_SNAPSHOT_CHARS).toBe(1_000_000)
})

test('a batch that pushes grid.command passes; one with kind storage does not', () => {
  const command: GridCommand = { op: 'zoom', pane: 'p0', dir: 1 }
  expect(isNativeToDomBatch([{ kind: 'push', topic: GRID_TOPICS.command, payload: command }])).toBe(
    true,
  )
  expect(isNativeToDomBatch([{ kind: 'storage', op: 'set', key: 'oa.chart', value: '{}' }])).toBe(
    false,
  )
  expect(
    isNativeToDomBatch([
      { kind: 'push', topic: GRID_TOPICS.visible, payload: false },
      { kind: 'storage', op: 'get', key: 'oa.chart' },
    ]),
  ).toBe(false)
})

test('the TV page sends requests, aborts, socket frames and events only (types)', () => {
  const init: GridInit = {
    intervals: ['1m', '5m', 'D'],
    calendars: {},
    polling: false,
    source: 'none',
    workspace: null,
    settings: {},
    drawings: {},
    fallback: { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
    setup: null,
  }
  const ready: GridReady = {
    panes: [
      {
        id: 'p0',
        symbol: 'NIFTY',
        exchange: 'NSE_INDEX',
        interval: '5m',
        chartType: 'candlestick',
        studies: [],
        status: 'ready',
      },
    ],
    active: 'p0',
    csp: true,
    indicators: 113,
    dropped: [{ pane: 'p0', id: 'ema', reason: 'custom_js_off' }],
    catalog: { chartTypes: [{ id: 'candlestick', name: 'Candles' }], studies: [] },
  }
  const events: DomEvent[] = [
    { v: 1, kind: 'event', name: 'loaded' },
    { v: 1, kind: 'event', name: 'ready', info: ready },
    { v: 1, kind: 'event', name: 'layout', cells: [], maximized: null, viewport: { w: 1, h: 1 } },
    { v: 1, kind: 'event', name: 'error', message: 'x', pane: 'p0' },
  ]
  const sent: DomToNative[] = [
    ...events,
    { v: 1, kind: 'request', rid: 1, method: 'GET', path: '/api/v1/history' },
    { v: 1, kind: 'abort', rid: 1 },
    { v: 1, kind: 'socket', sid: 1, op: 'close' },
  ]
  // @ts-expect-error the TV page stores nothing on the TV
  const storage: DomToNative = { v: 1, kind: 'storage', op: 'get', key: 'k' }
  // @ts-expect-error the TV page sends no intent (no trading, no tools)
  const intent: DomToNative = { v: 1, kind: 'intent', intent: { type: 'symbol' } }
  // what native pushes is JSON: the init and every command
  const pushed: JSONValue[] = [
    init,
    { op: 'symbol', pane: 'p0', inst: init.fallback } as GridCommand,
  ]
  expect(pushed).toHaveLength(2)
  expect(init.fallback).toEqual({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
  expect(sent).toHaveLength(7)
  expect([storage, intent]).toHaveLength(2)
})
