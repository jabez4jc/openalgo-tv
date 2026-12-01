// Each pane's feed (TV design 6.1, 6.3): every pane reads through the one shared bar cache over the
// one live feed (one emulated socket), and its live subscriptions can be switched off and on. A
// pane that is not shown (another one maximized, or the chart screen hidden) gives up its live
// subscription: the chart keeps the unsubscribe it was given, and the subscription is held here,
// unsubscribed, until the pane is live again, when it subscribes once more as it was asked.
import type { BarCache, DataFeed, UnsubscribeFn } from 'openalgo-charts'

export type PaneFeeds = {
  /** The pane's feed: the same one each time it is asked for. */
  forPane(id: string): DataFeed
  setLive(id: string, on: boolean): void
  /** Every pane, and each pane made after: the chart screen shown or hidden. */
  setAllLive(on: boolean): void
  /** A pane the grid no longer has: its subscriptions are released and its id is free again. */
  forget(id: string): void
  /** Releases every subscription for good. */
  close(): void
}

/** A subscription a pane's chart holds: what it asked, and the live one while the pane is live. */
type Held = { start: () => UnsubscribeFn; off: UnsubscribeFn | null }
type Pane = { live: boolean; held: Set<Held>; feed: DataFeed | null }

const release = (h: Held) => {
  const off = h.off
  h.off = null
  try {
    off?.()
  } catch {
    // a provider's cleanup cannot keep the others from going
  }
}

export function createPaneFeeds(shared: BarCache): PaneFeeds {
  const panes = new Map<string, Pane>()
  let all = true
  let closed = false

  const paneOf = (id: string): Pane => {
    let pane = panes.get(id)
    if (pane === undefined) {
      pane = { live: all, held: new Set(), feed: null }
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
        getBars: (req) => shared.getBars(req),
        getCachedBars: (req) => shared.getCachedBars(req),
      }
      if (shared.getBarsPage) feed.getBarsPage = shared.getBarsPage.bind(shared)
      if (shared.dataVariants) feed.dataVariants = shared.dataVariants.bind(shared)
      if (shared.searchSymbols) feed.searchSymbols = shared.searchSymbols.bind(shared)
      if (shared.subscribeBars)
        feed.subscribeBars = holding(pane, shared.subscribeBars.bind(shared))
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
