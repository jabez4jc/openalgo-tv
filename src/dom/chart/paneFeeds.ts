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
import type {
  Bar,
  BarCache,
  BarsRequest,
  DataFeed,
  LiveBarMeta,
  UnsubscribeFn,
} from 'openalgo-charts'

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
type Pane = { live: boolean; held: Set<Held>; feed: DataFeed | null; empty: BarsRequest | null }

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
      pane = { live: all, held: new Set(), feed: null, empty: null }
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
        getBars: async (req) => {
          if (req.noCache !== true) return shared.getBars(req)
          pane.empty = null
          const bars = await shared.getBars(req)
          pane.empty = bars.length === 0 ? req : null
          return bars
        },
        getCachedBars: (req) => shared.getCachedBars(req),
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
