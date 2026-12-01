// Each pane's feed (TV design 6.1, 6.3): every pane reads through the one shared bar cache over the
// one live feed (one emulated socket), and its live subscriptions can be switched off and on. A
// pane that is not shown (another one maximized, or the chart screen hidden) gives up its live
// subscription: the chart keeps the unsubscribe it was given, and the subscription is held here,
// unsubscribed, until the pane is live again, when it subscribes once more as it was asked.
//
// Task 7b: a live bar outside the pane's session (a broker's pre-open snapshot, bucketed at the
// clock) never reaches its chart, and each pane keeps its last tail read that came back empty,
// which the page does not count as a problem while the market is closed or before the session's
// first bar has closed. The page hears of a bar in session just before the chart does, so it can
// turn on a pane whose market it still had closed (the first tick of the day).
//
// Task 7c (ruling M2-R15): a pane's first history load, and only that, reaches back as OpenAlgo web
// does (`lookbackDays`), where the library's own window is `lookbackBars` times the interval in
// clock time: 78 bars of 15m at 09:50, too few for HalfTrend's ATR 100 or an EMA 200. The library
// reads the cache for a load (`getCachedBars`, never for a refresh or an older page) and then asks
// `getBars` for the same window: the cache read marks the load, and its `getBars` is widened.
//
// M2 final review (finding 3): the widened load reaches back no further than the bars a pane keeps
// (PANE_MAX_BARS) would fill if its market never closed: maxBars times the interval, in clock
// time, as the library's own scroll-back reach. Clock time is never less than trading time, so the
// load holds about what the pane keeps: a 1s pane asked 2 calendar days (about 104,000 rows on
// MCX), all parsed and checked on native's JS thread, which also hears the remote, and sent over
// the bridge, to keep the last 10,000. History is asked by whole dates, so a load can still bring
// the rest of its first day. Capped against the web's window: the seconds frames up to 15s (2
// days), 1m by 80 minutes of its 7 days, 2m to 4m (30 days), 6m to 8m (60 days), and 16m and 17m
// (120 days); every other frame keeps the web's window (paneFeeds.test.ts lists them, task 11a).
import {
  type Bar,
  type BarCache,
  type BarsRequest,
  type DataFeed,
  intervalToSeconds,
  type LiveBarMeta,
  type UnsubscribeFn,
} from 'openalgo-charts'
import { PANE_MAX_BARS } from './gridOptions'
import { lookbackDays } from './lookback'

export type PaneFeeds = {
  /** The pane's feed: the same one each time it is asked for. */
  forPane(id: string): DataFeed
  setLive(id: string, on: boolean): void
  /** Every pane, and each pane made after: the chart screen shown or hidden. */
  setAllLive(on: boolean): void
  /**
   * The pane's last load or refresh (a `noCache` read: never an older page) when it came back with
   * no bars, else null: before any, and after one that had bars or failed.
   */
  emptyReply(id: string): Readonly<BarsRequest> | null
  /** A pane the grid no longer has: its subscriptions are released and its id is free again. */
  forget(id: string): void
  /** Releases every subscription for good. */
  close(): void
}

export type PaneFeedOptions = {
  /** Whether a live bar of the pane's request, opening at `time` (UTC s), lies in a session. */
  inSession?: (req: BarsRequest, time: number) => boolean
  /** A live bar in session is about to reach the pane's chart. */
  onLiveBar?: (id: string) => void
}

/** A live bar's callback, as the chart gives it. */
type OnBar = (bar: Bar, meta?: LiveBarMeta) => void

/** A subscription a pane's chart holds: what it asked, and the live one while the pane is live. */
type Held = { start: () => UnsubscribeFn; off: UnsubscribeFn | null }
/** A load the library has begun and the window the web would have asked for it. */
type Load = { req: BarsRequest; from: number }
type Pane = {
  live: boolean
  held: Set<Held>
  feed: DataFeed | null
  empty: BarsRequest | null
  load: Load | null
}

/**
 * A cached read counts as the web's window when it begins within this long of it: a weekend and
 * a holiday or two. A cache that holds less (a narrower window an earlier load left) would have
 * the library fetch only the tail, so it is not used and the widened `getBars` runs instead.
 */
const CACHE_REACH_SLACK_S = 5 * 86_400

/**
 * Where a pane's first load begins, for a load the library asks from `start` to `to`: the web's
 * window (`lookbackDays`), but no further back than maxBars bars of the interval in clock time;
 * never later than the library's own `start`. An interval with no fixed length (a calendar code)
 * keeps the web's window.
 */
export function firstLoadFrom(interval: string, start: number, to: number): number {
  const web = to - lookbackDays(interval) * 86_400
  let reach = Number.NEGATIVE_INFINITY
  try {
    reach = to - PANE_MAX_BARS * intervalToSeconds(interval)
  } catch {
    // no seconds to give: the web's window alone
  }
  return Math.min(start, Math.max(web, reach))
}

const sameSeries = (a: BarsRequest, b: BarsRequest) =>
  a.symbol === b.symbol &&
  a.exchange === b.exchange &&
  a.interval === b.interval &&
  JSON.stringify(a.variant ?? null) === JSON.stringify(b.variant ?? null)

const release = (h: Held) => {
  const off = h.off
  h.off = null
  try {
    off?.()
  } catch {
    // a provider's cleanup cannot keep the others from going
  }
}

export function createPaneFeeds(shared: BarCache, o: PaneFeedOptions = {}): PaneFeeds {
  const panes = new Map<string, Pane>()
  let all = true
  let closed = false

  const paneOf = (id: string): Pane => {
    let pane = panes.get(id)
    if (pane === undefined) {
      pane = { live: all, held: new Set(), feed: null, empty: null, load: null }
      panes.set(id, pane)
    }
    return pane
  }

  /** A live subscription method of the shared cache, held per pane. */
  const holding =
    <A extends unknown[]>(pane: Pane, subscribe: (...args: A) => UnsubscribeFn) =>
    (...args: A): UnsubscribeFn => {
      const h: Held = { start: () => subscribe(...args), off: null }
      pane.held.add(h)
      if (pane.live && !closed) h.off = h.start()
      return () => {
        pane.held.delete(h)
        release(h)
      }
    }

  const setLive = (id: string, on: boolean) => {
    const pane = paneOf(id)
    pane.live = on
    for (const h of pane.held) {
      if (!on) release(h)
      else if (h.off === null && !closed) h.off = h.start()
    }
  }

  return {
    forPane(id) {
      const pane = paneOf(id)
      if (pane.feed !== null) return pane.feed
      // Only what the shared cache offers: the library tells a history-only feed from a live one
      // by `subscribeBars`.
      const feed: DataFeed = {
        getBars: async (asked) => {
          let req = asked
          const load = pane.load
          if (load !== null && sameSeries(load.req, req)) {
            pane.load = null
            if (req.from === load.req.from && req.to === load.req.to) {
              req = { ...req, from: load.from }
            }
          }
          if (req.noCache !== true) return shared.getBars(req)
          pane.empty = null
          const bars = await shared.getBars(req)
          pane.empty = bars.length === 0 ? req : null
          return bars
        },
        getCachedBars: async (req) => {
          const { from: start, to } = req
          if (start === undefined || to === undefined) return shared.getCachedBars(req)
          const from = firstLoadFrom(req.interval, start, to)
          pane.load = { req, from }
          const bars = await shared.getCachedBars({ ...req, from })
          const first = bars?.[0]
          return first !== undefined && first.time <= from + CACHE_REACH_SLACK_S ? bars : undefined
        },
      }
      if (shared.getBarsPage) feed.getBarsPage = shared.getBarsPage.bind(shared)
      if (shared.dataVariants) feed.dataVariants = shared.dataVariants.bind(shared)
      if (shared.searchSymbols) feed.searchSymbols = shared.searchSymbols.bind(shared)
      const subscribeBars = shared.subscribeBars?.bind(shared)
      if (subscribeBars) {
        const { inSession, onLiveBar } = o
        feed.subscribeBars = holding(pane, (req: BarsRequest, onBar: OnBar, ...rest: unknown[]) =>
          subscribeBars(
            req,
            inSession || onLiveBar
              ? (bar, meta) => {
                  if (inSession && !inSession(req, bar.time)) return
                  onLiveBar?.(id)
                  onBar(bar, meta)
                }
              : onBar,
            ...rest,
          ),
        )
      }
      if (shared.subscribeDepth) {
        feed.subscribeDepth = holding(pane, shared.subscribeDepth.bind(shared))
      }
      pane.feed = feed
      return feed
    },
    setLive,
    setAllLive(on) {
      all = on
      for (const id of panes.keys()) setLive(id, on)
    },
    emptyReply: (id) => panes.get(id)?.empty ?? null,
    forget(id) {
      const pane = panes.get(id)
      if (pane === undefined) return
      panes.delete(id)
      pane.live = false
      for (const h of pane.held) release(h)
    },
    close() {
      closed = true
      for (const pane of panes.values()) for (const h of pane.held) release(h)
    },
  }
}
