// The phone's useQuote cases (openalgo-mobile 77b8a83), and the TV's throttle (Milestone 3, task 3a;
// Review Focus 3): with `everyMs`, a row re-renders at most once per window, with a trailing render
// that shows the last value, and a parent re-render neither resets the window nor drops it.
import { act, render } from '@testing-library/react-native'
import { Profiler, useEffect } from 'react'
import { Text } from 'react-native'
import { createQuoteTicker } from './ticker'
import { createTickStore } from './tickStore'
import {
  QuoteTickerContext,
  TickStoreContext,
  useDepth,
  useFeedStale,
  useQuote,
  useQuoteFrom,
} from './useQuote'

// Unmounting starts the store's eviction timer; fake timers keep it from holding jest open.
beforeEach(() => jest.useFakeTimers())
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

let renders = 0

const Row = ({ active }: { active: boolean }) => {
  const q = useQuote('NSE:A', active)
  renders++
  return <Text testID="v">{q?.ltp ?? 'none'}</Text>
}

const DepthView = () => {
  const d = useDepth('k', true)
  const stale = useFeedStale()
  return (
    <Text testID="v">{`${d ? `${d.buy.length}/${d.sell.length}/${d.levels}` : 'none'} ${stale}`}</Text>
  )
}

const setup = () => {
  let pending: (() => void) | null = null
  const store = createTickStore((fn) => {
    pending = fn
  })
  const flush = () =>
    act(() => {
      const f = pending
      pending = null
      f?.()
    })
  return { store, flush }
}

describe('hooks', () => {
  test('an inactive useQuote does not re-render, and catches up when active', async () => {
    const { store, flush } = setup()
    renders = 0
    const ui = (active: boolean) => (
      <TickStoreContext.Provider value={store}>
        <Row active={active} />
      </TickStoreContext.Provider>
    )
    const r = await render(ui(false))
    const base = renders
    await act(() => store.put('NSE:A', { ltp: 1 }, 'ws'))
    await flush()
    await act(() => store.put('NSE:A', { ltp: 2 }, 'ws'))
    await flush()
    expect(renders).toBe(base)
    await r.rerender(ui(true))
    expect(r.getByTestId('v').props.children).toBe(2)
    await act(() => store.put('NSE:A', { ltp: 3 }, 'ws'))
    await flush()
    expect(r.getByTestId('v').props.children).toBe(3)
  })

  test('useDepth and useFeedStale', async () => {
    const { store, flush } = setup()
    const r = await render(
      <TickStoreContext.Provider value={store}>
        <DepthView />
      </TickStoreContext.Provider>,
    )
    expect(r.getByTestId('v').props.children).toBe('none false')
    await act(() =>
      store.put('k', { depth: { buy: [{ price: 1, quantity: 1 }], sell: [], levels: 1 } }, 'ws'),
    )
    await flush()
    await act(() => store.setStale(true))
    expect(r.getByTestId('v').props.children).toBe('1/0/1 true')
  })
})

// --- The TV's throttle (task 3a) -----------------------------------------------------------------

/** Tuesday 2026-12-01 10:42:13 IST (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)

type Commit = { at: number; ltp: number | 'none'; label: string }

/** A tile: what it shows, and when each commit happened (an effect with no deps runs on each). */
function Tile(props: {
  store: ReturnType<typeof createTickStore>
  everyMs: number
  label: string
  commits: Commit[]
}) {
  const q = useQuoteFrom(props.store, 'NSE:A', true, props.everyMs)
  const ltp = q?.ltp ?? 'none'
  useEffect(() => {
    props.commits.push({ at: Date.now(), ltp, label: props.label })
  })
  return <Text testID="v">{`${props.label} ${ltp}`}</Text>
}

/** A row whose key its parent changes; `seen` is each commit's key and value. */
function Keyed(props: { store: ReturnType<typeof createTickStore>; k: string; seen: string[] }) {
  const q = useQuoteFrom(props.store, props.k, true, 250)
  useEffect(() => {
    props.seen.push(`${props.k}=${q?.ltp ?? 'none'}`)
  })
  return null
}

/** A store whose flush runs at once, so a tick reaches its listeners in the same act. */
const syncStore = () => createTickStore((fn) => fn())

const tick = (store: ReturnType<typeof syncStore>, ltp: number) =>
  act(() => store.put('NSE:A', { ltp }, 'ws'))
const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms))

describe('with everyMs (the TV, at most four renders a second)', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }))

  test("with everyMs 250, 20 ticks in 1,000 ms: no two renders closer than 250 ms, and the last tick's ltp shows within 250 ms of it", async () => {
    const store = syncStore()
    const commits: Commit[] = []
    await render(<Tile store={store} everyMs={250} label="a" commits={commits} />)
    expect(commits).toEqual([{ at: NOW, ltp: 'none', label: 'a' }])
    // a quiet moment, then a tick every 50 ms for a second
    await advance(1_000)
    const start = Date.now()
    for (let i = 0; i < 20; i++) {
      await tick(store, 100 + i)
      await advance(50)
    }
    // the last tick was at start + 950; give the trailing render its window
    await advance(250)
    const byTicks = commits.slice(1)
    for (let i = 1; i < byTicks.length; i++) {
      expect((byTicks[i] as Commit).at - (byTicks[i - 1] as Commit).at).toBeGreaterThanOrEqual(250)
    }
    // the first tick shows at once (no wait after a quiet moment)
    expect(byTicks[0]).toEqual({ at: start, ltp: 100, label: 'a' })
    const last = byTicks[byTicks.length - 1] as Commit
    expect(last.ltp).toBe(119)
    expect(last.at - (start + 950)).toBeLessThanOrEqual(250)
    // 20 ticks were at most five renders: one at once, then one per 250 ms
    expect(byTicks.length).toBeLessThanOrEqual(5)
  })

  test('a parent re-render between ticks neither resets the 250 ms window nor drops the trailing update', async () => {
    const store = syncStore()
    const subscribe = jest.spyOn(store, 'subscribe')
    const commits: Commit[] = []
    const r = await render(<Tile store={store} everyMs={250} label="a" commits={commits} />)
    await advance(1_000)
    const start = Date.now()
    // t 0: shows at once, and the window starts
    await tick(store, 1)
    expect(commits.at(-1)).toEqual({ at: start, ltp: 1, label: 'a' })
    // t 50: within the window, so it waits for the trailing render at t 250
    await advance(50)
    await tick(store, 2)
    expect(commits.at(-1)?.ltp).toBe(1)
    // t 100: the parent re-renders the tile (a new label)
    await advance(50)
    await r.rerender(<Tile store={store} everyMs={250} label="b" commits={commits} />)
    expect(commits.at(-1)?.label).toBe('b')
    const afterParent = commits.length
    // the subscription is the same one: nothing re-subscribed, so the window and its timer stand
    expect(subscribe).toHaveBeenCalledTimes(1)
    // t 150: still within the window that started at t 0: no render now
    await advance(50)
    await tick(store, 3)
    expect(commits.length).toBe(afterParent)
    // t 249: still waiting
    await advance(99)
    expect(commits.length).toBe(afterParent)
    // t 250: the trailing render shows the last tick
    await advance(1)
    expect(commits.length).toBe(afterParent + 1)
    expect(commits.at(-1)).toEqual({ at: start + 250, ltp: 3, label: 'b' })
    expect(r.getByTestId('v').props.children).toBe('b 3')
  })

  /** The timers armed with `delay` since `since` calls, from a setTimeout spy. */
  const armed = (set: jest.SpyInstance, since: number, delay: number) =>
    set.mock.calls
      .map((c, i) => ({ delay: c[1] as number, id: set.mock.results[i]?.value as unknown }))
      .slice(since)
      .filter((t) => t.delay === delay)
      .map((t) => t.id)

  test('unmounting with a trailing render pending clears its timer', async () => {
    const store = syncStore()
    const commits: Commit[] = []
    const r = await render(<Tile store={store} everyMs={250} label="a" commits={commits} />)
    await advance(1_000)
    await tick(store, 1)
    await advance(50)
    const set = jest.spyOn(global, 'setTimeout')
    const clear = jest.spyOn(global, 'clearTimeout')
    await tick(store, 2)
    // t 50: the trailing render waits the rest of the window, 200 ms
    const trailing = armed(set, 0, 200)
    expect(trailing).toHaveLength(1)
    await r.unmount()
    expect(clear).toHaveBeenCalledWith(trailing[0])
  })

  test("a new key drops the old key's pending trailing render", async () => {
    const store = syncStore()
    const seen: string[] = []
    const r = await render(<Keyed store={store} k="NSE:A" seen={seen} />)
    await advance(1_000)
    await act(() => store.put('NSE:A', { ltp: 1 }, 'ws'))
    await advance(50)
    const set = jest.spyOn(global, 'setTimeout')
    const clear = jest.spyOn(global, 'clearTimeout')
    await act(() => store.put('NSE:A', { ltp: 2 }, 'ws'))
    const trailing = armed(set, 0, 200)
    expect(trailing).toHaveLength(1)
    // the key changes before NSE:A's trailing render: its timer goes
    await r.rerender(<Keyed store={store} k="NSE:B" seen={seen} />)
    expect(clear).toHaveBeenCalledWith(trailing[0])
    expect(seen.at(-1)).toBe('NSE:B=none')
    const at = seen.length
    await advance(1_000)
    expect(seen.length).toBe(at)
  })

  test("everyMs 0 is the phone's hook: every flush renders", async () => {
    const store = syncStore()
    const commits: Commit[] = []
    await render(<Tile store={store} everyMs={0} label="a" commits={commits} />)
    for (let i = 0; i < 4; i++) {
      await tick(store, i + 1)
      await advance(10)
    }
    expect(commits.map((c) => c.ltp)).toEqual(['none', 1, 2, 3, 4])
  })
})

// --- Carried from tasks 3a to 3c's review into task 4 ----------------------------------------------

/** A tile of its own key under the screen's ticker; `seen` gets each commit's key and value. */
function Keyed250(props: { store: ReturnType<typeof createTickStore>; k: string; seen: string[] }) {
  const q = useQuoteFrom(props.store, props.k, true, 250)
  useEffect(() => {
    props.seen.push(`${props.k}=${q?.ltp ?? 'none'}`)
  })
  return null
}

describe('the throttle on a monotonic clock, and one ticker per screen (Milestone 3, task 4)', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }))

  test("a wall clock set back a minute between two ticks does not freeze a throttled tile: the second shows at the window's end", async () => {
    const store = syncStore()
    const commits: Commit[] = []
    await render(<Tile store={store} everyMs={250} label="a" commits={commits} />)
    await advance(1_000)
    await tick(store, 1)
    expect(commits.at(-1)?.ltp).toBe(1)
    await advance(50)
    // the TV's clock is corrected backwards (NTP) while the window is open
    jest.setSystemTime(Date.now() - 60_000)
    const corrected = Date.now()
    await tick(store, 2)
    await advance(199)
    expect(commits.at(-1)?.ltp).toBe(1)
    await advance(1)
    expect(commits.at(-1)).toEqual({ at: corrected + 200, ltp: 2, label: 'a' })
  })

  test('under one screen ticker, three tiles ticking at their own moments commit together, once per 250 ms window, and each shows its last tick within 250 ms', async () => {
    const store = syncStore()
    const ticker = createQuoteTicker(250)
    const commits: number[] = []
    const seen: string[] = []
    await render(
      <QuoteTickerContext.Provider value={ticker}>
        <Profiler id="screen" onRender={() => commits.push(Date.now())}>
          <Keyed250 store={store} k="NSE:A" seen={seen} />
          <Keyed250 store={store} k="NSE:B" seen={seen} />
          <Keyed250 store={store} k="NSE:C" seen={seen} />
        </Profiler>
      </QuoteTickerContext.Provider>,
    )
    await advance(1_000)
    commits.length = 0
    seen.length = 0
    const start = Date.now()
    const put = (k: string, ltp: number) =>
      act(async () => {
        store.put(k, { ltp }, 'ws')
      })
    // A, B and C each tick every 50 ms, 10 ms apart, for a second
    for (let step = 0; step < 20; step++) {
      await put('NSE:A', 100 + step)
      await advance(10)
      await put('NSE:B', 200 + step)
      await advance(10)
      await put('NSE:C', 300 + step)
      await advance(30)
    }
    await advance(300)
    // per tile, a 250 ms window would be one commit per tile per window: here it is one per window
    expect(commits.length).toBeGreaterThan(1)
    expect(commits.length).toBeLessThanOrEqual(6)
    for (let i = 1; i < commits.length; i++) {
      expect((commits[i] ?? 0) - (commits[i - 1] ?? 0)).toBeGreaterThanOrEqual(250)
    }
    // the first tick after a quiet moment shows at once
    expect(commits[0]).toBe(start)
    // and every tile ends on its last tick, within 250 ms of it (C's was at start + 970)
    expect(seen.filter((x) => x.startsWith('NSE:A')).at(-1)).toBe('NSE:A=119')
    expect(seen.filter((x) => x.startsWith('NSE:B')).at(-1)).toBe('NSE:B=219')
    expect(seen.filter((x) => x.startsWith('NSE:C')).at(-1)).toBe('NSE:C=319')
    expect((commits.at(-1) ?? 0) - (start + 970)).toBeLessThanOrEqual(250)
  })

  test("a tile that leaves while the screen's window is open is not told after it went", async () => {
    const store = syncStore()
    const ticker = createQuoteTicker(250)
    const seen: string[] = []
    const ui = (both: boolean) => (
      <QuoteTickerContext.Provider value={ticker}>
        <Keyed250 store={store} k="NSE:A" seen={seen} />
        {both ? <Keyed250 store={store} k="NSE:B" seen={seen} /> : null}
      </QuoteTickerContext.Provider>
    )
    const r = await render(ui(true))
    await advance(1_000)
    await act(async () => {
      store.put('NSE:A', { ltp: 1 }, 'ws')
    })
    await advance(50)
    await act(async () => {
      store.put('NSE:B', { ltp: 2 }, 'ws')
    })
    await r.rerender(ui(false))
    const at = seen.length
    await advance(500)
    expect(seen.slice(at)).toEqual([])
  })
})
