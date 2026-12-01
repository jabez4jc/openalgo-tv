// The snapshot that fills a tile before its first tick (Milestone 3, task 4; TV design 5.2): when
// rows mount, one batched `multiquotes` read seeds the newly mounted tiles, so a price shows before
// the first tick and after the close. A newer tick wins: the read's time is taken before it is sent,
// and the tick store keeps a quote newer than a seed. The seeded set starts again each time the
// screen comes to the front. Copied in part from the phone's `useSeedQuotes`
// (openalgo-mobile src/features/watchlist/api.ts, 77b8a83): its seed time and its `store.seed`.
import { useEffect, useRef } from 'react'
import { MultiQuotesSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { multiquoteToPatch, quoteKey } from '~/core/realtime/protocol'
import { useServices } from '~/core/services/services'
import type { WatchItem } from '~/core/watchlists/contract'

/**
 * Seeds the tick store for the `items` mounted that were not seeded since the screen came to the
 * front: one `multiquotes` read for them. A read that fails leaves its keys unseeded, so their next
 * mount reads again.
 */
export function useSeedMounted(items: readonly WatchItem[], active: boolean): void {
  const { api, store } = useServices()
  /** The keys seeded, or being seeded, since the screen came to the front. */
  const seeded = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // a new array with the same symbols must not read again
  const sig = items.map((i) => quoteKey(i.exchange, i.symbol)).join(',')
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sig` stands for `items`
  useEffect(() => {
    if (!active) {
      // off the front: the next time it comes back, every mounted tile is read again
      seeded.current = new Set()
      return
    }
    const set = seeded.current
    const todo = items.filter((i) => !set.has(quoteKey(i.exchange, i.symbol)))
    if (todo.length === 0) return
    for (const i of todo) set.add(quoteKey(i.exchange, i.symbol))
    // taken before the request: a tick that lands meanwhile is newer and wins
    const at = Date.now()
    const symbols = todo.map((i) => ({ symbol: i.symbol, exchange: i.exchange }))
    api
      .call('multiquotes', { symbols }, MultiQuotesSchema)
      .then((results) => {
        if (!mounted.current || seeded.current !== set) return
        for (const r of results) {
          if (r.data) store.seed(quoteKey(r.exchange, r.symbol), multiquoteToPatch(r.data), at)
        }
      })
      .catch((e: unknown) => {
        for (const i of todo) set.delete(quoteKey(i.exchange, i.symbol))
        // a read that failed after the screen went is no one's
        if (mounted.current) log.warn('watchlist', 'could not seed quotes', e)
      })
  }, [active, api, store, sig])
}
