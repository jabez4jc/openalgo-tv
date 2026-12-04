// Each pane's feed (TV design 6.1, 6.3): every pane reads history through the one shared bar cache;
// its live candles are the page's own (liveCandles.ts), as OpenAlgo web's /trading builds them.
import { type Bar, BarCache, type BarsRequest, type DataFeed } from 'openalgo-charts'
import { LOADING } from './gridOptions'
import { lookbackDays } from './lookback'
import { createPaneFeeds, firstLoadFrom } from './paneFeeds'

// A window the cache can answer again: its one bar closed long ago, and it ends before that bar's
// close (openalgo-charts cache.ts keeps an entry through the last close it holds).
const REQ: BarsRequest = { symbol: 'INFY', exchange: 'NSE', interval: '5m', from: 0, to: 599 }

/** A history feed under the shared cache that also offers live bars and a book, as a live one would. */
function source() {
  const feed: DataFeed = {
    getBars: jest.fn(async () => [{ time: 300, open: 1, high: 2, low: 1, close: 2, volume: 1 }]),
    subscribeBars: jest.fn(() => () => {}),
    subscribeDepth: jest.fn(() => () => {}),
    searchSymbols: jest.fn(async () => []),
  }
  return { feed, shared: new BarCache(feed) }
}

test('every pane reads through the one shared cache, each with one feed of its own', async () => {
  const { feed, shared } = source()
  const feeds = createPaneFeeds(shared)
  const p0 = feeds.forPane('p0')
  const p1 = feeds.forPane('p1')
  // one feed per pane, the same one each time it is asked for
  expect(feeds.forPane('p0')).toBe(p0)
  // every pane's history goes through the one shared cache: the second read of a window is a hit
  await p0.getBars(REQ)
  await p1.getBars(REQ)
  expect(feed.getBars).toHaveBeenCalledTimes(1)
  expect(shared.stats().hits).toBe(1)
  await p1.searchSymbols?.({ query: 'INF' })
  expect(feed.searchSymbols).toHaveBeenCalledTimes(1)
})

// OpenAlgo web's /trading gives its data owner a history-only feed (terminal.ts:8004-8055,
// openalgo-rest.ts:191-194) and pushes the bars its own builder made (liveCandles.ts): a pane's
// feed offers no live bars and no book, so the library never streams or reseeds on its own.
test('a pane feed is history only: no live bars and no book, even over a cache that offers them', () => {
  const { shared } = source()
  expect(typeof shared.subscribeBars).toBe('function')
  const p0 = createPaneFeeds(shared).forPane('p0')
  expect(p0.subscribeBars).toBeUndefined()
  expect(p0.subscribeDepth).toBeUndefined()
  expect(typeof p0.searchSymbols).toBe('function')
})

test('a pane feed offers what the shared cache offers, and nothing more', () => {
  const history: DataFeed = { getBars: async () => [] }
  const feeds = createPaneFeeds(new BarCache(history))
  const p0 = feeds.forPane('p0')
  expect(p0.subscribeBars).toBeUndefined()
  expect(p0.searchSymbols).toBeUndefined()
  expect(p0.getBarsPage).toBeUndefined()
  expect(typeof p0.getCachedBars).toBe('function')
})

test('forget lets a pane go: a pane made later under its id starts afresh', () => {
  const { shared } = source()
  const feeds = createPaneFeeds(shared)
  const p2 = feeds.forPane('p2')
  feeds.forget('p2')
  expect(feeds.forPane('p2')).not.toBe(p2)
})

test('a pane keeps the request of its last refresh or load that came back empty; an older page does not count', async () => {
  let reply: Bar[] = []
  const history: DataFeed = { getBars: async () => reply }
  const feeds = createPaneFeeds(new BarCache(history))
  const p0 = feeds.forPane('p0')
  expect(feeds.emptyReply('p0')).toBeNull()
  const tail = { ...REQ, noCache: true }
  await p0.getBars(tail)
  expect(feeds.emptyReply('p0')).toBe(tail)
  // another pane's reply is its own
  expect(feeds.emptyReply('p1')).toBeNull()
  reply = [{ time: 300, open: 1, high: 2, low: 1, close: 2 }]
  await p0.getBars({ ...REQ, noCache: true })
  expect(feeds.emptyReply('p0')).toBeNull()
  // an older page (no noCache) says nothing of the tail
  reply = []
  await p0.getBars({ ...REQ, from: 0, to: 299 })
  expect(feeds.emptyReply('p0')).toBeNull()
  // a failed request is not an empty one
  const failing = createPaneFeeds(
    new BarCache({
      getBars: async () => {
        throw new Error('history request failed (502)')
      },
    }),
  )
  await expect(failing.forPane('p0').getBars({ ...REQ, noCache: true })).rejects.toThrow('502')
  expect(failing.emptyReply('p0')).toBeNull()
})

// Task 7c: the first load reaches back as the web does; the cache is used only when it reaches too.
describe('the first load of a pane', () => {
  const DAY = 86_400
  const TO = 100 * DAY
  const LOAD: BarsRequest = { ...REQ, from: TO - 1_000, to: TO }
  const bar = (time: number): Bar => ({ time, open: 1, high: 2, low: 1, close: 2, volume: 1 })

  test('asks the web window once; a later request of the same window is the library own', async () => {
    const getBars = jest.fn(async (_req: BarsRequest) => [bar(TO - 60 * DAY)])
    const feeds = createPaneFeeds(new BarCache({ getBars }))
    const pane = feeds.forPane('p0')
    await pane.getCachedBars?.(LOAD)
    await pane.getBars({ ...LOAD, noCache: true })
    expect(getBars.mock.calls[0]?.[0]).toMatchObject({ from: TO - 30 * DAY, to: TO })
    // the next ask (a refresh with the same dates, say) is not widened again
    await pane.getBars({ ...LOAD, noCache: true, to: TO + 1 })
    expect(getBars.mock.calls[1]?.[0]).toMatchObject({ from: LOAD.from })
  })

  // Final review, finding 3: lookbackDays gives any seconds interval 2 calendar days, which a 1s
  // pane on MCX is about 104,000 rows, every one parsed and checked on native's JS thread (the
  // remote's), sent over the bridge and parsed again, for a pane that keeps the last 10,000. The
  // first load reaches no further back than the bars a pane keeps would fill if the market never
  // closed (maxBars times the interval in clock time, as the library's own scroll-back reach); a
  // coarser interval keeps the web's window.
  test.each([
    ['1s', 10_000],
    ['5s', 50_000],
    ['2m', 1_200_000],
    ['3m', 1_800_000],
  ])(
    'reaches back no further than a pane keeps on %s: maxBars of clock time (final review, finding 3)',
    async (interval, reach) => {
      expect(LOADING.maxBars).toBe(10_000)
      const getBars = jest.fn(async (_req: BarsRequest) => [] as Bar[])
      const pane = createPaneFeeds(new BarCache({ getBars })).forPane('p0')
      const load = { ...REQ, interval, from: TO - 500, to: TO }
      await pane.getCachedBars?.(load)
      await pane.getBars({ ...load, noCache: true })
      expect(getBars.mock.calls[0]?.[0]).toMatchObject({ from: TO - reach, to: TO })
      expect(reach).toBeLessThan(lookbackDays(interval) * DAY)
    },
  )

  test.each([
    ['1m', 7],
    ['5m', 30],
    ['15m', 60],
    ['1h', 180],
    ['D', 3 * 365],
  ])('keeps the web window on %s: %i days (final review, finding 3)', async (interval, days) => {
    const getBars = jest.fn(async (_req: BarsRequest) => [] as Bar[])
    const pane = createPaneFeeds(new BarCache({ getBars })).forPane('p0')
    // a minute's 10,000 bars of clock time is 6.9 days: the web's 7 stand within a day's slack
    const load = { ...REQ, interval, from: TO - 500, to: TO }
    await pane.getCachedBars?.(load)
    await pane.getBars({ ...load, noCache: true })
    const from = getBars.mock.calls[0]?.[0]?.from ?? 0
    expect(TO - from).toBeGreaterThan((days - 1) * DAY)
    expect(TO - from).toBeLessThanOrEqual(days * DAY)
  })

  // Task 11a (the final review's re-review): the frames the reach cap shortens, as paneFeeds.ts's
  // comment lists them. 10,000 bars of clock time against the web's window: the seconds frames up
  // to 15s (2 days), 1m by 80 minutes of its 7 days, 2m to 4m (30 days), 6m to 8m (60 days) and 16m
  // and 17m (120 days). Every other frame keeps the web's window.
  test('the frames the reach cap shortens are the ones its comment names (task 11a)', () => {
    const frames = [
      ...['1s', '5s', '10s', '15s', '20s', '30s', '45s'],
      ...['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '10m', '15m'],
      ...['16m', '17m', '18m', '20m', '25m', '30m', '45m'],
      ...['1h', '2h', '4h', 'D', 'W', 'M'],
    ]
    const capped = frames.filter((iv) => firstLoadFrom(iv, TO, TO) > TO - lookbackDays(iv) * DAY)
    expect(capped).toEqual([
      ...['1s', '5s', '10s', '15s', '1m', '2m', '3m', '4m'],
      ...['6m', '7m', '8m', '16m', '17m'],
    ])
    // 1m loses 4,800 s (80 minutes) of the web's 7 days
    expect(firstLoadFrom('1m', TO, TO) - (TO - 7 * DAY)).toBe(4_800)
  })

  test('is not served from a cache that holds only a narrower window', async () => {
    const getBars = jest.fn(async (_req: BarsRequest) => [bar(TO - 900), bar(TO - 600)])
    const shared = new BarCache({ getBars })
    const feeds = createPaneFeeds(shared)
    const pane = feeds.forPane('p0')
    // an earlier narrow read left only the last 1000 s in the cache
    await shared.getBars({ ...LOAD, noCache: true })
    // the cache does hold those bars for the library's own window
    expect(await shared.getCachedBars(LOAD)).toHaveLength(2)
    expect(await pane.getCachedBars?.(LOAD)).toBeUndefined()
  })
})
