// What the TV takes from the device lists route (OpenAlgo 2.0.3.9, TV design 8), and how it keeps
// it. The reply is `{version: 1, lists: [{id, name, items: [{symbol, exchange}]}]}`; anything the TV
// cannot read in it is left out rather than refused whole, as long as the envelope is version 1.
import { z } from 'zod'
import { isRecord } from '~/core/http/errors'
import { MAX_ITEM_CHARS, WATCHLIST_LIMITS, type WatchItem, type WebList } from './contract'

/** The reply's version this build reads; any other is no lists. */
const LISTS_VERSION = 1
/** A list whose name is empty or missing. */
const UNNAMED = 'Watchlist'

/** A trimmed, non-empty string of at most MAX_ITEM_CHARS characters, or null. */
function part(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t !== '' && t.length <= MAX_ITEM_CHARS ? t : null
}

/** The web's id as a string: an integer or a non-empty string; null for anything else. */
function idOf(v: unknown): string | null {
  if (typeof v === 'number' && Number.isSafeInteger(v)) return String(v)
  if (typeof v === 'string' && v.trim() !== '') return v.trim()
  return null
}

/**
 * A list's items in the web's order: only records with a symbol and an exchange the TV can keep,
 * each `exchange:symbol` once (the first stays), at most WATCHLIST_LIMITS.items.
 */
function itemsOf(raw: unknown[]): WatchItem[] {
  const seen = new Set<string>()
  const out: WatchItem[] = []
  for (const it of raw) {
    if (out.length >= WATCHLIST_LIMITS.items) break
    if (!isRecord(it)) continue
    const exchange = part(it.exchange)
    const symbol = part(it.symbol)
    if (exchange === null || symbol === null) continue
    const key = `${exchange}:${symbol}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ exchange, symbol })
  }
  return out
}

/**
 * The lists in a reply, or null for anything but `version: 1` with a `lists` array. A list with no
 * usable id (or one already seen), or no items array, is left out; a name is trimmed, and an empty
 * or missing one is "Watchlist"; at most WATCHLIST_LIMITS.lists lists.
 */
export function parseLists(json: unknown): WebList[] | null {
  if (!isRecord(json) || json.version !== LISTS_VERSION || !Array.isArray(json.lists)) return null
  const ids = new Set<string>()
  const out: WebList[] = []
  for (const l of json.lists) {
    if (out.length >= WATCHLIST_LIMITS.lists) break
    if (!isRecord(l) || !Array.isArray(l.items)) continue
    const id = idOf(l.id)
    if (id === null || ids.has(id)) continue
    ids.add(id)
    const name = typeof l.name === 'string' && l.name.trim() !== '' ? l.name.trim() : UNNAMED
    out.push({ id, name, items: itemsOf(l.items) })
  }
  return out
}

const WatchItemSchema = z.object({ exchange: z.string(), symbol: z.string() })
const WebListSchema = z.object({
  id: z.string(),
  name: z.string(),
  items: z.array(WatchItemSchema),
})

/**
 * The copy kept as `oa.<pid>.webWatchlists`: the lists, their ETag and when they were confirmed,
 * under the sign-in they were fetched with (the profile's `signedInAt`). Never a token, never the
 * server's address: a copy of another sign-in is deleted when read.
 */
export const StoredWatchlistsSchema = z.object({
  v: z.literal(1),
  signIn: z.number().nullable(),
  etag: z.string().nullable(),
  lists: z.array(WebListSchema),
  /** When the server last answered with these lists (a 200 or a 304), on the wall clock. */
  fetchedAt: z.number(),
})
export type StoredWatchlists = z.infer<typeof StoredWatchlistsSchema>
