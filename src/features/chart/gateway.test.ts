// What the grid page may ask of native (TV design 6.1): its history and search, an OpenScript
// source and an instrument's facts, over the chart's allowlist; its WebSocket emulated over the
// app's own feed. A hidden chart sends nothing: its requests wait for the screen to show.
import { act, renderHook } from '@testing-library/react-native'
import { type ComponentType, createElement, type ReactNode } from 'react'
import { ChartSyncContext, type ChartSyncStatus } from '~/core/chartsync/contract'
import type { PollConsumer } from '~/core/realtime/polling'
import type { SubRequest } from '~/core/realtime/subscriptions'
import { createTickStore } from '~/core/realtime/tickStore'
import type { FeedStatus } from '~/core/realtime/wsClient'
import type { Services } from '~/core/services/services'
import { ServicesProvider } from '~/core/services/services'
import type { Outbox } from '~/dom/bridge/outbox'
import {
  CHART_NATIVE_PATHS,
  DOM_WS_URL,
  type DomEvent,
  type DomRequest,
  FEED_OPEN,
  type JSONValue,
  type NativeToDom,
} from '~/dom/bridge/protocol'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { type FakeChartSync, fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { useGridGateway } from './useGridGateway'

const HISTORY = {
  symbol: 'NIFTY',
  exchange: 'NSE_INDEX',
  interval: '5m',
  start_date: '2026-11-24',
  end_date: '2026-12-01',
}
const ROWS = [{ timestamp: 1764560700, open: 1, high: 2, low: 1, close: 2 }]
const SCRIPT = 'b'.repeat(64)

/** An outbox that keeps what is posted, and counts its clears. */
function fakeOutbox() {
  const posted: NativeToDom[] = []
  let clears = 0
  const outbox: Outbox = {
    post: (m) => {
      posted.push(m)
    },
    attach: () => {},
    detach: () => {},
    clear: () => {
      clears++
      posted.splice(0)
    },
    stats: () => ({ queued: posted.length, dropped: 0 }),
  }
  return { outbox, posted, clears: () => clears }
}

/** The tick stores made: a released hold starts an eviction timer, which reset() clears. */
const stores: ReturnType<typeof createTickStore>[] = []

function fakeServices() {
  let pending: (() => void) | null = null
  const store = createTickStore((fn) => {
    pending = fn
  })
  stores.push(store)
  let held = 0
  const status: FeedStatus = {
    state: 'live',
    lastCloseCode: null,
    failures: 0,
    everLive: true,
    broker: 'zerodha',
  }
  let status_ = status
  const watchers = new Set<(s: FeedStatus) => void>()
  const realtime = {
    acquire: jest.fn((_r: SubRequest) => {
      held++
      let live = true
      return () => {
        if (live) held--
        live = false
      }
    }),
    status: () => status_,
    onStatus: (fn: (s: FeedStatus) => void) => {
      watchers.add(fn)
      return () => {
        watchers.delete(fn)
      }
    },
  }
  const polling = { register: jest.fn((_c: PollConsumer, _a: () => boolean) => () => {}) }
  const call = jest.fn(async (id: string, _body: unknown) => {
    if (id === 'history') return { rows: ROWS, dropped: 0 }
    if (id === 'search') return []
    // the chart's sources: the fallbacks stand in
    throw new Error(`no ${id} here`)
  })
  return {
    s: { api: { call }, realtime, store, polling } as unknown as Services,
    call,
    store,
    realtime,
    held: () => held,
    /** The app's feed moves to `state`. */
    setFeed: (state: FeedStatus['state']) => {
      status_ = { ...status_, state }
      for (const fn of Array.from(watchers)) fn(status_)
    },
    flush: () => {
      const fn = pending
      pending = null
      fn?.()
    },
  }
}

type Props = { outbox: Outbox; active: boolean; polling: boolean; onEvent: (e: DomEvent) => void }

function setup(o: { active?: boolean; sync?: FakeChartSync | null } = {}) {
  const f = fakeServices()
  const sync = o.sync === undefined ? fakeChartSync() : o.sync
  const first = fakeOutbox()
  const onEvent = jest.fn()
  const Provider = ServicesProvider as ComponentType<{ value: Services; children?: ReactNode }>
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      Provider,
      { value: { ...f.s, chartSync: sync } as unknown as Services },
      createElement(ChartSyncContext.Provider, { value: sync }, children),
    )
  const initial: Props = {
    outbox: first.outbox,
    active: o.active ?? true,
    polling: false,
    onEvent,
  }
  return { ...f, sync, first, onEvent, wrapper, initial }
}

const req = (rid: number, path: string, body?: JSONValue, query?: Record<string, string>) =>
  ({
    v: 1,
    kind: 'request',
    rid,
    method: body === undefined ? 'GET' : 'POST',
    path,
    ...(body === undefined ? {} : { body }),
    ...(query ? { query } : {}),
  }) as DomRequest

const settle = () => act(async () => {})

beforeEach(() => {
  keepExpectedLogs({ info: /\[chart\] (intervals|calendar) read failed/ })
})
afterEach(() => {
  for (const store of stores.splice(0)) store.reset()
  jest.restoreAllMocks()
})

test('a request waits while the screen is hidden and goes once it shows; one aborted while it waits sends nothing', async () => {
  const t = setup({ active: false })
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const historyCalls = () => t.call.mock.calls.filter(([id]) => id === 'history')
  const kept = hook.result.current.handlers.request?.(
    req(1, '/api/v1/history', HISTORY),
    new AbortController().signal,
  )
  const ctl = new AbortController()
  const dropped = hook.result.current.handlers.request?.(
    req(2, '/api/v1/history', HISTORY),
    ctl.signal,
  )
  dropped?.catch(() => {})
  await settle()
  expect(historyCalls()).toHaveLength(0)
  ctl.abort()
  await settle()
  await hook.rerender({ ...t.initial, active: true })
  expect(await kept).toEqual({ status: 200, body: { status: 'success', data: ROWS } })
  await expect(dropped).rejects.toThrow()
  expect(historyCalls()).toHaveLength(1)
  // only the five fields, never the page's placeholder key
  expect(historyCalls()[0]?.[1]).toEqual(HISTORY)
})

test('the page socket rides the app feed: a subscribe holds it, and a tick comes back as a frame in the outbox', async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const { socket } = hook.result.current.handlers
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'send', data: '{"action":"authenticate"}' })
  socket?.({
    v: 1,
    kind: 'socket',
    sid: 1,
    op: 'send',
    data: JSON.stringify({ action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 }),
  })
  expect(t.realtime.acquire).toHaveBeenCalledWith({
    exchange: 'NSE_INDEX',
    symbol: 'NIFTY',
    mode: 1,
  })
  t.store.put('NSE_INDEX:NIFTY', { ltp: 24100 }, 'ws')
  t.flush()
  const frames = t.first.posted.flatMap((m) =>
    m.kind === 'socket' && m.event === 'message' ? [JSON.parse(m.data)] : [],
  )
  expect(frames.map((f) => f.type)).toEqual(['auth', 'subscribe', 'market_data'])
  expect(frames[2]).toMatchObject({ symbol: 'NIFTY', exchange: 'NSE_INDEX', data: { ltp: 24100 } })
})

// OpenAlgo web's /trading builds each candle from every socket frame and its own time: the grid's
// socket is a chart host's, one frame per tick with that tick's time and traded quantity.
test('the grid page is a chart host: two ticks in one flush are two frames, each with its own time and quantity', async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const { socket } = hook.result.current.handlers
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'send', data: '{"action":"authenticate"}' })
  socket?.({
    v: 1,
    kind: 'socket',
    sid: 1,
    op: 'send',
    data: JSON.stringify({ action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 }),
  })
  // 09:09:59.400 and 09:10:00.100 IST on 1 December 2026, epoch ms
  t.store.put('NSE_INDEX:NIFTY', { ltp: 24100, tickTime: 1_796_096_399_400, tradeQty: 50 }, 'ws')
  t.store.put('NSE_INDEX:NIFTY', { ltp: 24101, tickTime: 1_796_096_400_100 }, 'ws')
  t.flush()
  const ticks = t.first.posted.flatMap((m) =>
    m.kind === 'socket' && m.event === 'message' && m.data.includes('market_data')
      ? [JSON.parse(m.data).data]
      : [],
  )
  expect(ticks).toEqual([
    { ltp: 24100, timestamp: 1_796_096_399_400, ltq: 50 },
    { ltp: 24101, timestamp: 1_796_096_400_100 },
  ])
})

test("the grid page's socket hears FEED_OPEN when the app's feed is live again", async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const { socket } = hook.result.current.handlers
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
  socket?.({ v: 1, kind: 'socket', sid: 1, op: 'send', data: '{"action":"authenticate"}' })
  t.setFeed('reconnecting')
  t.setFeed('live')
  const frames = t.first.posted.flatMap((m) =>
    m.kind === 'socket' && m.event === 'message' ? [JSON.parse(m.data)] : [],
  )
  expect(frames.map((f) => f.type)).toEqual(['auth', 'oa_feed'])
  expect(frames[1]).toEqual(FEED_OPEN)
})

test('reset lets go of every socket and clears the outbox; so does the page loading again on its host', async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const open = () => {
    const { socket } = hook.result.current.handlers
    socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
    socket?.({ v: 1, kind: 'socket', sid: 1, op: 'send', data: '{"action":"authenticate"}' })
    socket?.({
      v: 1,
      kind: 'socket',
      sid: 1,
      op: 'send',
      data: '{"action":"subscribe","symbol":"NIFTY","exchange":"NSE_INDEX","mode":1}',
    })
  }
  open()
  expect(t.held()).toBe(1)
  hook.result.current.reset()
  expect(t.held()).toBe(0)
  expect(t.first.clears()).toBe(1)

  // the first load holds nothing to let go of; a second load on the same host lets go of the first's
  const { event } = hook.result.current.handlers
  event?.({ v: 1, kind: 'event', name: 'loaded' })
  open()
  expect(t.held()).toBe(1)
  event?.({ v: 1, kind: 'event', name: 'loaded' })
  expect(t.held()).toBe(0)
  expect(t.onEvent).toHaveBeenCalledTimes(2)

  // the screen goes: nothing it held stays
  open()
  expect(t.held()).toBe(1)
  await hook.unmount()
  expect(t.held()).toBe(0)
})

test('a new outbox is a new page: new handlers, whose posts go to the new outbox; events reach the latest onEvent', async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const firstHandlers = hook.result.current.handlers
  // a re-render with the same outbox keeps the handlers
  const onEvent = jest.fn()
  await hook.rerender({ ...t.initial, onEvent })
  expect(hook.result.current.handlers).toBe(firstHandlers)
  firstHandlers.event?.({ v: 1, kind: 'event', name: 'loaded' })
  expect(onEvent).toHaveBeenCalledWith({ v: 1, kind: 'event', name: 'loaded' })
  expect(t.onEvent).not.toHaveBeenCalled()

  const second = fakeOutbox()
  await hook.rerender({ ...t.initial, onEvent, outbox: second.outbox })
  const secondHandlers = hook.result.current.handlers
  expect(secondHandlers).not.toBe(firstHandlers)
  secondHandlers.socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
  expect(second.posted).toEqual([{ kind: 'socket', sid: 1, event: 'open' }])
  expect(t.first.posted).toEqual([])
})

test("an old page's late event or socket message is dropped once a new page has the outbox", async () => {
  const t = setup()
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const old = hook.result.current.handlers
  const second = fakeOutbox()
  await hook.rerender({ ...t.initial, outbox: second.outbox })
  const fresh = hook.result.current.handlers
  fresh.socket?.({ v: 1, kind: 'socket', sid: 1, op: 'open', url: DOM_WS_URL })
  fresh.socket?.({ v: 1, kind: 'socket', sid: 1, op: 'send', data: '{"action":"authenticate"}' })
  fresh.socket?.({
    v: 1,
    kind: 'socket',
    sid: 1,
    op: 'send',
    data: '{"action":"subscribe","symbol":"NIFTY","exchange":"NSE_INDEX","mode":1}',
  })
  expect(t.held()).toBe(1)
  const posted = second.posted.length

  // the old page's 'loaded' would queue the new page a second init; its socket would reach the
  // new page's outbox, and its close would end the new page's socket of the same id
  old.event?.({ v: 1, kind: 'event', name: 'loaded' })
  old.socket?.({ v: 1, kind: 'socket', sid: 2, op: 'open', url: DOM_WS_URL })
  old.socket?.({ v: 1, kind: 'socket', sid: 1, op: 'close' })
  expect(t.onEvent).not.toHaveBeenCalled()
  expect(second.posted).toHaveLength(posted)
  expect(t.first.posted).toEqual([])
  expect(t.held()).toBe(1)
  expect(second.clears()).toBe(0)

  // the new page's own still go through
  fresh.event?.({ v: 1, kind: 'event', name: 'loaded' })
  expect(t.onEvent).toHaveBeenCalledWith({ v: 1, kind: 'event', name: 'loaded' })
})

test('the script and instrument routes answer only while chart sync has a setup for a page; a module never', async () => {
  const sync = fakeChartSync({ status: { kind: 'synced', asOf: null } })
  sync.modules = { openscript: { [SCRIPT]: 'x' }, indicator: { [SCRIPT]: 'y' } }
  const t = setup({ sync })
  const hook = await renderHook((p: Props) => useGridGateway(p), {
    initialProps: t.initial,
    wrapper: t.wrapper,
  })
  const route = (r: DomRequest) =>
    hook.result.current.handlers.request?.(r, new AbortController().signal)
  expect(await route(req(1, CHART_NATIVE_PATHS.script + SCRIPT))).toEqual({
    status: 200,
    body: 'x',
  })
  expect((await route(req(2, CHART_NATIVE_PATHS.module + SCRIPT)))?.status).toBe(403)
  const facts = { symbol: 'NIFTY', exchange: 'NSE_INDEX' }
  expect((await route(req(3, CHART_NATIVE_PATHS.instrument, undefined, facts)))?.status).toBe(200)
  for (const status of [
    { kind: 'off' },
    { kind: 'waiting', failed: true },
    { kind: 'update_app' },
    { kind: 'no_scope', message: null },
  ] as ChartSyncStatus[]) {
    await act(async () => sync.set({ status }))
    expect((await route(req(4, CHART_NATIVE_PATHS.script + SCRIPT)))?.status).toBe(403)
    expect((await route(req(5, CHART_NATIVE_PATHS.instrument, undefined, facts)))?.status).toBe(403)
  }
  expect(sync.readModuleCalls).toEqual([{ kind: 'openscript', sha256: SCRIPT }])
  expect(sync.factsCalls).toHaveLength(1)
})
