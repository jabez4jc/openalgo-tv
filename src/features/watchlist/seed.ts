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
// - Milestone 3, task 6 (from task 4's review): only a move with something to read is a move, so
//   the empty window while the lists load does not hold back their first read by 200 ms. A read
//   dropped by a cleanup has its rows unseeded at once, so a setup that follows on the same screen
//   (StrictMode, an Activity hidden and shown) reads them again; one that lands late unseeds
//   nothing a later read holds.
// - Final review: a seeded key whose quote the store let go (60 s after its last tile unmounted) and
//   that no read holds is read again when its row mounts again.
// - Task 9a: a key that multiquotes answered with no data (its `data` null or left out) gets no
//   quote in the store, so it looked unread at every move and each move read it again. It counts as
//   read while its tile is mounted and until it has been off screen as long as the store keeps a
//   quote whose tiles went (SEED_NO_DATA_MS, the store's 60 s); then, mounted again, it is read
//   again, in case it has data now. Back at the front, it is read again with every mounted tile.
// - Task 9a: after the close a volume or OI of 0 is no answer (multiquoteToPatch's `closed`, by the
//   result's own exchange, as the quotes poll takes it): a screen that comes back to the front after
//   the close re-seeds its tiles and must not write 0 over the day's Volume.
import { useEffect, useRef } from 'react'
import { MultiQuotesSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { multiquoteToPatch, quoteKey } from '~/core/realtime/protocol'
import { monotonicNow } from '~/core/realtime/ticker'
import { useServices } from '~/core/services/services'
import type { WatchItem } from '~/core/watchlists/contract'

/**
 * How long the mounted rows must stay the same before they are read, when they changed within this
 * time of the change before. A first change after a rest is read at once.
 */
export const SEED_REST_MS = 200

/**
 * How long a key read with no data stays read once its tile is off screen: the tick store's
 * `evictAfterMs`, the time it keeps a quote whose tiles went.
 */
export const SEED_NO_DATA_MS = 60_000

/**
 * A seed read queued or out: its abort, the keys it reads and the seeded set they are in, and
 * whether its keys were unseeded already (it was dropped, or it failed).
 */
type Read = {
  ctrl: AbortController
  keys: readonly string[]
  set: Set<string>
  released: boolean
}

/** A read's keys are unseeded, once: their next mount reads them again. */
function release(r: Read): void {
  if (r.released) return
  r.released = true
  for (const k of r.keys) r.set.delete(k)
}

/** A read no one will see: aborted, and its keys unseeded now rather than when it lands. */
function drop(r: Read): void {
  r.ctrl.abort()
  release(r)
}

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
  /**
   * The keys read with no data, each with when its tile went off screen (a monotonic time), or null
   * while it is mounted.
   */
  const noData = useRef(new Map<string, number | null>())
  /** The keys mounted now. */
  const mountedKeys = useRef(new Set<string>())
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
  // aborted. A key read with no data starts its time off screen as its tile goes, and back on
  // screen after SEED_NO_DATA_MS it is unread again.
  useEffect(() => {
    const on = new Set(sig.split(','))
    mountedKeys.current = on
    for (const r of reads.current) if (!r.keys.some((k) => on.has(k))) drop(r)
    const t = monotonicNow()
    for (const [k, goneAt] of noData.current) {
      if (!on.has(k)) {
        if (goneAt === null) noData.current.set(k, t)
      } else if (goneAt !== null) {
        if (t - goneAt >= SEED_NO_DATA_MS) noData.current.delete(k)
        else noData.current.set(k, null)
      }
    }
  }, [sig])

  // Off the front, or gone: every read still queued or out is dropped.
  useEffect(() => {
    if (!active) return
    const all = reads.current
    return () => {
      for (const r of all) drop(r)
    }
  }, [active])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `sig` stands for `items`
  useEffect(() => {
    if (!active) {
      // off the front: the next time it comes back, every mounted tile is read again, at once
      seeded.current = new Set()
      noData.current = new Map()
      movedAt.current = Number.NEGATIVE_INFINITY
      return
    }
    // A key is seeded while the store still holds its quote or a read for it is out: the store
    // lets a quote go 60 s after its last tile unmounts, and with no tick on subscribe (after the
    // close) the row that comes back must be read again (final review, finding 1).
    // A key read with no data is seeded too, until its time off screen is up (task 9a).
    const needs = (set: Set<string>, k: string) => {
      if (!set.has(k)) return true
      if (store.get(k) !== undefined || noData.current.has(k)) return false
      for (const r of reads.current) if (r.keys.includes(k)) return false
      return true
    }
    // nothing to read (the empty window while the lists load, or rows read already): no move
    if (items.every((i) => !needs(seeded.current, quoteKey(i.exchange, i.symbol)))) return
    const t = monotonicNow()
    const rested = t - movedAt.current >= SEED_REST_MS
    movedAt.current = t
    const seed = () => {
      const set = seeded.current
      const todo = items.filter((i) => needs(set, quoteKey(i.exchange, i.symbol)))
      if (todo.length === 0) return
      const keys = todo.map((i) => quoteKey(i.exchange, i.symbol))
      for (const k of keys) set.add(k)
      const read: Read = { ctrl: new AbortController(), keys, set, released: false }
      reads.current.add(read)
      // taken before the request: a tick that lands meanwhile is newer and wins
      const at = Date.now()
      const symbols = todo.map((i) => ({ symbol: i.symbol, exchange: i.exchange }))
      api
        .call('multiquotes', { symbols }, MultiQuotesSchema, { signal: read.ctrl.signal })
        .then((results) => {
          if (!mounted.current || seeded.current !== set) return
          const now = Date.now()
          const answered = new Set<string>()
          for (const r of results) {
            if (!r.data) continue
            const k = quoteKey(r.exchange, r.symbol)
            answered.add(k)
            // after the close a 0 volume or OI is no answer (task 9a, as the quotes poll)
            const closed = !isExchangeOpen(r.exchange, now)
            store.seed(k, multiquoteToPatch(r.data, { closed }), at)
          }
          // read, with no data: not read again at each move (task 9a)
          const t = monotonicNow()
          for (const k of keys) {
            if (!answered.has(k)) noData.current.set(k, mountedKeys.current.has(k) ? null : t)
          }
        })
        .catch((e: unknown) => {
          release(read)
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
