// The snapshot that fills a tile before its first tick (Milestone 3, task 4; TV design 5.2): when
// rows mount, one batched `multiquotes` read seeds the newly mounted tiles, so a price shows before
// the first tick and after the close. A newer tick wins: the read's time is taken before it is sent,
// and the tick store keeps a quote newer than a seed. The seeded set starts again each time the
// screen comes to the front. Copied in part from the phone's `useSeedQuotes`
// (openalgo-mobile src/features/watchlist/api.ts, 77b8a83): its seed time and its `store.seed`.
// - Reads share the scheduler's 5 a second with the chart's history (design 7.5), so the seed never
//   queues reads no one will see: a move that comes soon after the one before waits for the window
//   to rest (a held Down sends one read, for the rows it stops on), and a read is dropped once none
//   of its rows is mounted, or the screen leaves the front or goes. A dropped read's rows are
//   unseeded again, so their next mount reads them.
import { useEffect, useRef } from 'react'
import { MultiQuotesSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { multiquoteToPatch, quoteKey } from '~/core/realtime/protocol'
import { monotonicNow } from '~/core/realtime/ticker'
import { useServices } from '~/core/services/services'
import type { WatchItem } from '~/core/watchlists/contract'

/**
 * How long the mounted rows must stay the same before they are read, when they changed within this
 * time of the change before. A first change after a rest is read at once.
 */
export const SEED_REST_MS = 200

/** A seed read queued or out: its abort, and the keys it reads. */
type Read = { ctrl: AbortController; keys: readonly string[] }

/**
 * Seeds the tick store for the `items` mounted that were not seeded since the screen came to the
 * front: one `multiquotes` read for them, once the window rests. A read that fails, or is dropped
 * because its rows went, leaves its keys unseeded, so their next mount reads again.
 */
export function useSeedMounted(items: readonly WatchItem[], active: boolean): void {
  const { api, store } = useServices()
  /** The keys seeded, or being seeded, since the screen came to the front. */
  const seeded = useRef(new Set<string>())
  /** The reads queued or out. */
  const reads = useRef(new Set<Read>())
  /** When the mounted rows last changed (a monotonic clock: a wall-clock step changes nothing). */
  const movedAt = useRef(Number.NEGATIVE_INFINITY)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // a new array with the same symbols must not read again
  const sig = items.map((i) => quoteKey(i.exchange, i.symbol)).join(',')

  // A read none of whose rows is mounted now is dropped: queued, it never goes out; out, it is
  // aborted.
  useEffect(() => {
    const on = new Set(sig.split(','))
    for (const r of reads.current) if (!r.keys.some((k) => on.has(k))) r.ctrl.abort()
  }, [sig])

  // Off the front, or gone: every read still queued or out is dropped.
  useEffect(() => {
    if (!active) return
    const all = reads.current
    return () => {
      for (const r of all) r.ctrl.abort()
    }
  }, [active])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `sig` stands for `items`
  useEffect(() => {
    if (!active) {
      // off the front: the next time it comes back, every mounted tile is read again, at once
      seeded.current = new Set()
      movedAt.current = Number.NEGATIVE_INFINITY
      return
    }
    const t = monotonicNow()
    const rested = t - movedAt.current >= SEED_REST_MS
    movedAt.current = t
    const seed = () => {
      const set = seeded.current
      const todo = items.filter((i) => !set.has(quoteKey(i.exchange, i.symbol)))
      if (todo.length === 0) return
      const keys = todo.map((i) => quoteKey(i.exchange, i.symbol))
      for (const k of keys) set.add(k)
      const read: Read = { ctrl: new AbortController(), keys }
      reads.current.add(read)
      // taken before the request: a tick that lands meanwhile is newer and wins
      const at = Date.now()
      const symbols = todo.map((i) => ({ symbol: i.symbol, exchange: i.exchange }))
      api
        .call('multiquotes', { symbols }, MultiQuotesSchema, { signal: read.ctrl.signal })
        .then((results) => {
          if (!mounted.current || seeded.current !== set) return
          for (const r of results) {
            if (r.data) store.seed(quoteKey(r.exchange, r.symbol), multiquoteToPatch(r.data), at)
          }
        })
        .catch((e: unknown) => {
          for (const k of keys) set.delete(k)
          // a read dropped on purpose, or one that failed after the screen went, is no one's
          if (!read.ctrl.signal.aborted && mounted.current) {
            log.warn('watchlist', 'could not seed quotes', e)
          }
        })
        .finally(() => {
          reads.current.delete(read)
        })
    }
    if (rested) {
      seed()
      return
    }
    // still moving: read the rows the window rests on
    const timer = setTimeout(seed, SEED_REST_MS)
    return () => clearTimeout(timer)
  }, [active, api, store, sig])
}
