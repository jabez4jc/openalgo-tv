// Each pane's live feed (TV design 6.1, 6.3): every pane reads through the one shared bar cache
// over the one live feed, and its live subscription can be switched off, as when another pane is
// maximized or the chart screen is hidden, and on again.
import { type Bar, BarCache, type BarsRequest, type DataFeed } from 'openalgo-charts'
import { createPaneFeeds } from './paneFeeds'

// A window the cache can answer again: its one bar closed long ago, and it ends before that bar's
// close (openalgo-charts cache.ts keeps an entry through the last close it holds).
const REQ: BarsRequest = { symbol: 'INFY', exchange: 'NSE', interval: '5m', from: 0, to: 599 }

/** The one live feed under the shared cache, counting what each pane asks of it. */
function source() {
  const live: Array<{ req: BarsRequest; opts: unknown; on: (b: Bar) => void; off: jest.Mock }> = []
  const feed: DataFeed = {
    getBars: jest.fn(async () => [{ time: 300, open: 1, high: 2, low: 1, close: 2, volume: 1 }]),
    subscribeBars: jest.fn((req, on, opts) => {
      const off = jest.fn()
      live.push({ req, opts, on, off })
      return off
    }),
    searchSymbols: jest.fn(async () => []),
  }
  return { feed, live, shared: new BarCache(feed) }
}
const active = (live: ReturnType<typeof source>['live']) =>
  live.filter((s) => s.off.mock.calls.length === 0).length

test('a pane not live holds no subscription until it is; going live subscribes once; every pane reads through the one shared cache', async () => {
  const { feed, live, shared } = source()
  const feeds = createPaneFeeds(shared)
  const p0 = feeds.forPane('p0')
  const p1 = feeds.forPane('p1')
  // one feed per pane, the same one each time it is asked for
  expect(feeds.forPane('p0')).toBe(p0)

  feeds.setLive('p1', false)
  const bars: Bar[] = []
  const opts = { seedFrom: { time: 300, open: 1, high: 2, low: 1, close: 2 } }
  const offP1 = p1.subscribeBars?.(REQ, (b) => bars.push(b), opts)
  expect(live).toHaveLength(0)

  feeds.setLive('p1', true)
  feeds.setLive('p1', true)
  expect(live).toHaveLength(1)
  // the request, the callback and the library's options reach the live feed as they were asked
  expect(live[0]?.req).toBe(REQ)
  expect(live[0]?.opts).toBe(opts)
  live[0]?.on({ time: 600, open: 2, high: 3, low: 2, close: 3 })
  expect(bars).toHaveLength(1)

  // a live pane subscribes at once
  const offP0 = p0.subscribeBars?.(REQ, () => {})
  expect(active(live)).toBe(2)

  // off: released, and held for when it comes back
  feeds.setLive('p1', false)
  expect(active(live)).toBe(1)
  expect(live[0]?.off).toHaveBeenCalledTimes(1)
  feeds.setLive('p1', true)
  expect(active(live)).toBe(2)
  expect(live).toHaveLength(3)

  // the chart's own unsubscribe releases it for good: going live again subscribes nothing
  offP1?.()
  expect(active(live)).toBe(1)
  feeds.setLive('p1', false)
  feeds.setLive('p1', true)
  expect(live).toHaveLength(3)

  // every pane's history goes through the one shared cache: the second read of a window is a hit
  await p0.getBars(REQ)
  await p1.getBars(REQ)
  expect(feed.getBars).toHaveBeenCalledTimes(1)
  expect(shared.stats().hits).toBe(1)
  await p1.searchSymbols?.({ query: 'INF' })
  expect(feed.searchSymbols).toHaveBeenCalledTimes(1)

  // every pane at once (the chart screen hidden), and back
  feeds.setAllLive(false)
  expect(active(live)).toBe(0)
  // a pane made while every pane is off starts off
  feeds.forPane('p2').subscribeBars?.(REQ, () => {})
  expect(active(live)).toBe(0)
  feeds.setAllLive(true)
  expect(active(live)).toBe(2)

  offP0?.()
  feeds.close()
  expect(active(live)).toBe(0)
  // closed: nothing subscribes again
  feeds.setAllLive(true)
  feeds.forPane('p3').subscribeBars?.(REQ, () => {})
  expect(active(live)).toBe(0)
})

test('a pane feed offers what the shared cache offers, and nothing more', () => {
  const history: DataFeed = { getBars: async () => [] }
  const feeds = createPaneFeeds(new BarCache(history))
  const p0 = feeds.forPane('p0')
  // the library tells a history-only feed from a live one by `subscribeBars`
  expect(p0.subscribeBars).toBeUndefined()
  expect(p0.searchSymbols).toBeUndefined()
  expect(p0.getBarsPage).toBeUndefined()
  expect(typeof p0.getCachedBars).toBe('function')
})

test('forget lets a pane go for good: its subscriptions are released, nothing turns them on again, and a pane made later under its id starts afresh', () => {
  const { live, shared } = source()
  const feeds = createPaneFeeds(shared)
  const p2 = feeds.forPane('p2')
  const off = p2.subscribeBars?.(REQ, () => {})
  expect(active(live)).toBe(1)
  feeds.forget('p2')
  expect(active(live)).toBe(0)
  feeds.setAllLive(false)
  feeds.setAllLive(true)
  expect(active(live)).toBe(0)
  // the chart's own unsubscribe, late, is harmless
  off?.()
  expect(live[0]?.off).toHaveBeenCalledTimes(1)
  expect(feeds.forPane('p2')).not.toBe(p2)
})
