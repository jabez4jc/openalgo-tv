// A typed symbol search (Milestone 3, task 8; TV design 5.3 and 5.4), moved out of the TV's symbol
// search so the option chain's underlying picker searches as it does: OpenAlgo's `search` 400 ms
// after the last change of the words (the client adds the device token; the body holds the words
// only), the search before it aborted, and at most 50 rows, each exchange and symbol once. Words
// that are only spaces are nothing to search. A search that fails says the server's sentence (or
// the search's own) and can be tried again at once; one that finds nothing says so. Written for the
// TV: the phone's searches are its own screens' (TanStack Query there).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, userMessage } from '~/core/http/errors'
import { type Instrument, SearchSchema } from '~/core/http/schemas'
import { useServices } from '~/core/services/services'

/** How long after the last change of the words the search goes (Global Constraints). */
export const SEARCH_DEBOUNCE_MS = 400
/** The most rows a search offers. */
export const SEARCH_MAX_ROWS = 50
/** A search that failed with no sentence of the server's. */
export const SEARCH_FAILED = 'The search did not work. Try again.'

/** A search's answer for its words (`query`, trimmed). */
export type SearchAnswer =
  | { kind: 'found'; query: string; rows: Instrument[] }
  | { kind: 'none'; query: string }
  | { kind: 'failed'; query: string; message: string; retry(): void }

export type SymbolSearch =
  | { kind: 'idle' }
  /** Waiting for the words to rest, or for the answer; `now()` sends them at once. */
  | { kind: 'searching'; query: string; now(): void }
  | SearchAnswer

const IDLE: SymbolSearch = { kind: 'idle' }

/** The rows with each exchange and symbol once (a row's place in the list is its name). */
export function distinctRows<T extends { exchange: string; symbol: string }>(
  rows: readonly T[],
): T[] {
  const seen = new Set<string>()
  return rows.filter((r) => {
    const id = `${r.exchange}:${r.symbol}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError'

/**
 * The keyboard's Done (task 8b, as before task 8): the field's words are searched again at once
 * when they have no answer of their own yet (waiting for the words to rest, or out) or their last
 * answer failed. A found or empty answer for them is not asked for again; an empty field searches
 * nothing.
 */
export function submitSearch(search: SymbolSearch): void {
  if (search.kind === 'searching') search.now()
  else if (search.kind === 'failed') search.retry()
}

/** The search for `query`, as the trader types it. */
export function useSymbolSearch(query: string): SymbolSearch {
  const { api } = useServices()
  const q = query.trim()
  /** A search asked for at once (Retry, the keyboard's Done): each one a new number. */
  const [kick, setKick] = useState(0)
  /** The next search goes at once, not after the wait. */
  const immediate = useRef(false)
  const [answer, setAnswer] = useState<{ q: string; kick: number; value: SearchAnswer } | null>(
    null,
  )

  const again = useCallback(() => {
    immediate.current = true
    setKick((n) => n + 1)
  }, [])

  useEffect(() => {
    if (q === '') return
    const ctl = new AbortController()
    let current = true
    const wait = immediate.current ? 0 : SEARCH_DEBOUNCE_MS
    immediate.current = false
    const go = async () => {
      let value: SearchAnswer
      try {
        const rows = await api.call('search', { query: q }, SearchSchema, { signal: ctl.signal })
        value =
          rows.length === 0
            ? { kind: 'none', query: q }
            : { kind: 'found', query: q, rows: distinctRows(rows).slice(0, SEARCH_MAX_ROWS) }
      } catch (e) {
        if (!current || isAbort(e)) return
        const message = e instanceof ApiError ? userMessage(e) : SEARCH_FAILED
        value = { kind: 'failed', query: q, message, retry: again }
      }
      if (current) setAnswer({ q, kick, value })
    }
    // asked for at once (Retry, Done): sent now, not on the next timer
    const timer = wait === 0 ? null : setTimeout(() => void go(), wait)
    if (timer === null) void go()
    return () => {
      // newer words, the field cleared, or the screen gone: what is out is no one's
      current = false
      if (timer !== null) clearTimeout(timer)
      ctl.abort()
    }
  }, [api, q, kick, again])

  return useMemo<SymbolSearch>(() => {
    if (q === '') return IDLE
    if (answer !== null && answer.q === q && answer.kick === kick) return answer.value
    return { kind: 'searching', query: q, now: again }
  }, [q, answer, kick, again])
}
