// What the depth panel shows (Milestone 3, task 6; TV design 5.2): the rested symbol's quote, its
// last book with a priced level and that book's time, and the panel's one sentence.
// - Depth is the socket's mode 3 at 5 levels, held for the rested symbol (never an index) whatever
//   the feed's state, so the socket carries it again as soon as it is back. One symbol at a time:
//   the next rest releases it, and so do the focus resting on a tab and the screen leaving the
//   front.
// - Feed live: once 2,000 ms pass with no priced book, one REST depth read; none while one has
//   come. The read gives the book and the day's totals only: the socket's price is newer than the
//   read's, so a reply that lands after a tick never takes the tile back. Any other feed state
//   (polling, reconnecting): the polling engine's depth consumer for the symbol (the engine skips a
//   symbol whose depth the socket carries). Back to live, the consumer goes, and the wait with its
//   one read begins again.
// - "No depth" is an answer: a read or a poll that gave no priced level. A padded tick (five price-0
//   levels a side) is not one, so the read still goes. A failed read says so until the focus rests
//   on a tile again. Neither is said over a book: the book's time says how old it is.
// - "Market closed" is the server's calendars (useMarketOpen), and comes before "no depth": closed,
//   the panel never blames the broker.
// - At most four renders a second: the quote is throttled as the tiles' are, under the screen's
//   ticker, so a tick that moves a tile and the panel is one commit. The feed's state is read where
//   it acts, in an effect that follows the connection store, never in a render, so a feed that
//   flips between live and polling does not re-render the panel (task 6b).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DepthSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import {
  type DepthBook,
  depthRestToPatch,
  type Quote,
  type QuotePatch,
  quoteKey,
} from '~/core/realtime/protocol'
import { LIVE_EVERY_MS } from '~/core/realtime/useLive'
import { useQuoteFrom } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import type { WatchItem } from '~/core/watchlists/contract'
import { useMarketOpen } from '~/market/chart/marketOpen'
import {
  DEPTH_LEVELS,
  DEPTH_STREAM_WAIT_MS,
  type DepthLine,
  depthLine,
  hasPricedLevel,
  isIndex,
} from './depth'

export type DepthPanelState = {
  quote: Quote | undefined
  line: DepthLine
  /** The last book with a priced level since the focus rested here; null before one. */
  book: DepthBook | null
  /** When that book came. */
  at: number | null
}

/** One rest of the focus on a symbol, while the screen is in front: what it learns is its own. */
type Rest = { key: string | null }

/** What a rest has seen of its symbol's book. */
type Seen = {
  rest: Rest
  /** The last book looked at: another object is another answer. */
  last: DepthBook | undefined
  book: DepthBook | null
  at: number | null
  /** How many priced books came: the live wait reads only when none came since it began. */
  books: number
}

/** What a rest heard that the panel says: an answer with no priced level, or a failed read. */
type Heard = { rest: Rest; empty: boolean; failed: boolean }

const fresh = (rest: Rest): Seen => ({ rest, last: undefined, book: null, at: null, books: 0 })

/** A depth read's book and the day's totals, the keys it has: the rest is the socket's. */
function bookOf(p: QuotePatch): QuotePatch {
  const out: QuotePatch = {}
  if (p.depth !== undefined) out.depth = p.depth
  if (p.totalBuyQty !== undefined) out.totalBuyQty = p.totalBuyQty
  if (p.totalSellQty !== undefined) out.totalSellQty = p.totalSellQty
  return out
}

/**
 * Notes a quote's book in `s`: a priced one is the book shown, from now. True when it is an answer
 * with no priced level (a read's or a poll's; a tick's padding is not one).
 */
function observe(s: Seen, q: Quote | undefined): boolean {
  const book = q?.depth
  if (q === undefined || book === undefined || book === s.last) return false
  s.last = book
  if (!hasPricedLevel(book)) return q.source === 'poll'
  s.book = book
  s.at = q.ts
  s.books++
  return false
}

/** The depth panel's data for `item`, the symbol the focus rested on (null: none). */
export function useDepthPanel(item: WatchItem | null): DepthPanelState {
  const { api, realtime, polling, store } = useServices()
  const active = useScreenActive()
  const exchange = item?.exchange ?? null
  const symbol = item?.symbol ?? null
  const key = exchange === null || symbol === null ? null : quoteKey(exchange, symbol)
  const index = exchange !== null && isIndex(exchange)
  const open = useMarketOpen(exchange)
  /** Read when a REST book lands, so a change of hours does not restart the read's wait. */
  const openNow = useRef(open)
  openNow.current = open
  const wants = active && key !== null && !index
  const quote = useQuoteFrom(store, key ?? '', active && key !== null, LIVE_EVERY_MS)

  // A new rest for a new symbol, and each time the screen comes back to the front.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `active` starts a new rest
  const rest = useMemo<Rest>(() => ({ key }), [key, active])
  const seen = useRef<Seen>(fresh(rest))
  if (seen.current.rest !== rest) seen.current = fresh(rest)
  // the book as this render sees it (a book already in the store shows at once, with its time)
  if (!index) observe(seen.current, quote)

  const [heard, setHeard] = useState<Heard | null>(null)
  const hear = useCallback((r: Rest, what: 'empty' | 'failed') => {
    setHeard((h) => {
      const was = h?.rest === r ? h : { rest: r, empty: false, failed: false }
      return was[what] ? was : { ...was, [what]: true }
    })
  }, [])

  // The socket's mode 3 for the rested symbol, whatever the feed's state.
  useEffect(() => {
    if (!wants || exchange === null || symbol === null) return
    return realtime.acquire({ exchange, symbol, mode: 3, depth: DEPTH_LEVELS })
  }, [wants, realtime, exchange, symbol])

  // Every book as it lands, not only those a throttled render sees: a priced one ends the wait.
  useEffect(() => {
    if (!wants || key === null) return
    return store.subscribe(key, () => {
      if (seen.current.rest === rest && observe(seen.current, store.get(key))) hear(rest, 'empty')
    })
  }, [wants, store, key, rest, hear])

  // The feed's state as it changes, followed here and not in a render (task 6b). Not live: the
  // polling engine reads the book. Live: one REST read when no priced book has come 2,000 ms after
  // the wait began; each return to live begins the wait again.
  useEffect(() => {
    if (!wants || key === null || exchange === null || symbol === null) return
    const poll = () => polling.register({ kind: 'depth', key: () => key }, true)
    const wait = () => {
      const from = seen.current.books
      const ctrl = new AbortController()
      const timer = setTimeout(() => {
        if (seen.current.rest !== rest || seen.current.books > from) return
        api
          .call('depth', { symbol, exchange }, DepthSchema, { signal: ctrl.signal })
          .then((data) => {
            // closed, a 0 total is no answer, side by side (final review (b))
            const patch = bookOf(depthRestToPatch(data, { closed: !openNow.current }))
            store.put(key, patch, 'poll')
            if (!hasPricedLevel(patch.depth)) hear(rest, 'empty')
          })
          .catch((e: unknown) => {
            // dropped on purpose (the rest or the feed changed, the screen went): no one's
            if (ctrl.signal.aborted) return
            log.warn('watchlist', 'could not read market depth', e)
            hear(rest, 'failed')
          })
      }, DEPTH_STREAM_WAIT_MS)
      return () => {
        clearTimeout(timer)
        ctrl.abort()
      }
    }
    let live: boolean | null = null
    let stop: (() => void) | null = null
    const follow = (now: boolean) => {
      if (now === live) return
      stop?.()
      live = now
      stop = now ? wait() : poll()
    }
    follow(useConnection.getState().feed === 'live')
    const unsubscribe = useConnection.subscribe((c) => follow(c.feed === 'live'))
    return () => {
      unsubscribe()
      stop?.()
    }
  }, [wants, api, polling, store, key, exchange, symbol, rest, hear])

  const book = index ? null : seen.current.book
  const mine = heard?.rest === rest ? heard : null
  const line =
    item === null
      ? null
      : depthLine({
          index,
          closed: !open,
          noDepth: book === null && (mine?.empty ?? false),
          readFailed: book === null && (mine?.failed ?? false),
        })
  return { quote, line, book, at: book === null ? null : seen.current.at }
}
