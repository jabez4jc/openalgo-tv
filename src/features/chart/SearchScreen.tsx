// The symbol search (task 9b; TV design 5.3; rulings M2-R16, M2-R21): `/search?pane=<id>`, from the
// top bar's symbol and the pane menu's Symbol.
// - Top to bottom: the field (the first focus) and the rows found. Down goes from one to the next,
//   as the hint line says.
// - Typing searches OpenAlgo 400 ms after the last key (`api.call('search', {query})`: the client
//   adds the device token; the body holds no key), and lists at most 50 rows as `symbol · exchange
//   · name`. A search that fails says its sentence with Retry (design 5.0 item 7); one that finds
//   nothing says so.
// - Select on a row picks it for the pane (`gridStore.setPick`) and goes back to the chart, which
//   puts it in that pane, the grid as it was (ChartScreen; ruling M2-R22). A search never picks for
//   the trader: one symbol named exactly is a row to select too.
//
// Task 10 (carried from task 9b's review, design 5.0):
// - C1: an answer that takes away what had the focus (Retry, or the rows) gives the focus to the
//   first row found, or to the field when nothing is found.
// - C8: the route's pane is used as expo-router hands it, decoded once.
// - C11: the field's hint offers "Down: results" only while there are results.
//
// Task 11a (ruling M2-R21, owner 2026-12-01): in-app voice search was removed at the owner's
// request. Symbols are typed with the TV keyboard; its own dictation, if it has one, only fills the
// field. The TV's Google Assistant (the remote's microphone key) is the system's, not the app's.
//
// Milestone 3, task 5 (TV design 5.3, "The watchlist in the search"): with nothing typed, the rows
// are the shown web watchlist's first SEARCH_MAX_ROWS symbols (useWatchlists: the list the trader
// last showed, else the first) under "From your watchlist: <name>", drawn and picked as the rows
// found are, and the field's hint says Down reaches them. Typing replaces them at once; clearing
// the field brings them back. No search is sent for them. While the lists load, or with the shown
// list empty, there is no heading and no row.
import { type Href, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { ApiError, userMessage } from '~/core/http/errors'
import { type Instrument, SearchSchema } from '~/core/http/schemas'
import { useServices } from '~/core/services/services'
import { useWatchlists, type WatchlistsState, type WebList } from '~/core/watchlists/contract'
import { Text } from '~/ui/Text'
import { focus, spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { TvButton } from '~/ui/tv/TvButton'
import { TvTextField } from '~/ui/tv/TvTextField'
import { SEARCH_COPY, SEARCH_HINT, searchRow } from './copy'
import { useGridStore } from './gridStore'

/** How long after the last key the search goes (Global Constraints). */
export const SEARCH_DEBOUNCE_MS = 400
/** The most rows the list shows. */
export const SEARCH_MAX_ROWS = 50
/** Rows are inset so a focused row's grow (1.05) is never cut by the list. */
const ROW_INSET = 24

/** The search for `pane`, as the chart opens it. */
export function searchHref(pane: string): Href {
  return `/search?pane=${encodeURIComponent(pane)}` as Href
}

/**
 * The route's `pane` as expo-router hands it: already decoded, so used as it comes (task 10, C8:
 * decoding it again would read a `%` in a pane's id as an escape); null for none.
 */
export function paneParam(raw: string | string[] | undefined): string | null {
  const one = Array.isArray(raw) ? raw[0] : raw
  return one === undefined || one === '' ? null : one
}

/** The rows with each exchange and symbol once (a row's place in the list is its name). */
function distinct<T extends { exchange: string; symbol: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>()
  return rows.filter((r) => {
    const id = `${r.exchange}:${r.symbol}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

type Found =
  | { kind: 'idle' }
  | { kind: 'rows'; rows: Instrument[]; n: number; focusFirst: boolean }
  | { kind: 'empty'; query: string }
  | { kind: 'error'; message: string; query: string }

/** Where the focus is, for the hint line. */
type Spot = 'field' | 'list' | 'retry'

/** A row of the search: one found, or one of the watchlist's (its symbol and exchange). */
type Row = { exchange: string; symbol: string; name?: string | null }

const NO_ROWS: readonly Row[] = []

/** The web watchlist the trader last showed, else the first; null while the lists load. */
function shownList({ view, shown }: WatchlistsState): WebList | null {
  if (view.kind !== 'lists') return null
  return view.lists.find((l) => l.id === shown) ?? view.lists[0] ?? null
}

export function SearchScreen({ pane }: { pane: string | null }) {
  const router = useRouter()
  const { api } = useServices()
  const watchlists = useWatchlists()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found>({ kind: 'idle' })
  const [spot, setSpot] = useState<Spot>('field')
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** The field is made again as the preferred view: an answer took the focus's place away (C1). */
  const [fieldFocus, setFieldFocus] = useState(0)
  /** The latest search: an answer to an older one is dropped. */
  const seq = useRef(0)
  const inFlight = useRef<AbortController | null>(null)
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** A row was picked: the screen is on its way back. */
  const picked = useRef(false)

  const pick = useCallback(
    (r: Row) => {
      if (picked.current) return
      picked.current = true
      useGridStore.getState().setPick({ exchange: r.exchange, symbol: r.symbol }, pane)
      router.back()
    },
    [pane, router],
  )

  const search = useCallback(
    async (text: string) => {
      const n = ++seq.current
      inFlight.current?.abort()
      inFlight.current = null
      const q = text.trim()
      if (q === '') {
        setFound({ kind: 'idle' })
        return
      }
      const ctl = new AbortController()
      inFlight.current = ctl
      try {
        const rows = await api.call('search', { query: q }, SearchSchema, { signal: ctl.signal })
        if (n !== seq.current) return
        // the answer takes away what has the focus (Retry, or the rows): the first row takes it,
        // or the field when nothing is found (C1)
        const away = spotRef.current === 'retry' || spotRef.current === 'list'
        if (rows.length === 0 && away) setFieldFocus((k) => k + 1)
        setFound(
          rows.length === 0
            ? { kind: 'empty', query: q }
            : {
                kind: 'rows',
                rows: distinct(rows).slice(0, SEARCH_MAX_ROWS),
                n,
                focusFirst: away,
              },
        )
      } catch (e) {
        if (n !== seq.current) return
        const message = e instanceof ApiError ? userMessage(e) : SEARCH_COPY.failed
        setFound({ kind: 'error', message, query: q })
      }
    },
    [api],
  )

  const stopTyping = () => {
    if (typing.current !== null) clearTimeout(typing.current)
    typing.current = null
  }
  const onType = (text: string) => {
    setQuery(text)
    stopTyping()
    typing.current = setTimeout(() => {
      typing.current = null
      void search(text)
    }, SEARCH_DEBOUNCE_MS)
  }

  useEffect(
    () => () => {
      if (typing.current !== null) clearTimeout(typing.current)
      // an answer that lands after the screen went is no one's
      seq.current += 1
      inFlight.current?.abort()
    },
    [],
  )

  // Nothing typed: the shown watchlist's first rows (Milestone 3, task 5), never a search.
  const typed = query.trim() !== ''
  const list = shownList(watchlists)
  const listRows = useMemo<readonly Row[]>(
    () => (list === null ? NO_ROWS : distinct(list.items).slice(0, SEARCH_MAX_ROWS)),
    [list],
  )
  const watchRows = typed ? NO_ROWS : listRows
  const fieldHint = !typed
    ? watchRows.length > 0
      ? SEARCH_HINT.fieldWatchlist
      : SEARCH_HINT.field
    : found.kind === 'rows'
      ? SEARCH_HINT.fieldResults
      : SEARCH_HINT.field

  return (
    <Screen>
      <View style={styles.top}>
        <TvTextField
          key={`field:${fieldFocus}`}
          testID="search-field"
          label={SEARCH_COPY.field}
          value={query}
          capitals
          preferred
          onFocus={() => setSpot('field')}
          onChangeText={onType}
          onSubmit={() => {
            stopTyping()
            void search(query)
          }}
        />
      </View>
      <View style={styles.body}>
        {watchRows.length > 0 && list !== null ? (
          <>
            <Text testID="search-watchlist" tone="muted" numberOfLines={1} style={styles.heading}>
              {SEARCH_COPY.fromWatchlist(list.name)}
            </Text>
            <ScrollView
              testID="search-watchlist-list"
              style={styles.list}
              contentContainerStyle={styles.listInset}
            >
              {watchRows.map((r) => (
                <SearchRow
                  key={`${r.exchange}:${r.symbol}`}
                  row={r}
                  preferred={false}
                  onFocus={() => setSpot('list')}
                  onPress={() => pick(r)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}
        {typed && found.kind === 'rows' ? (
          <ScrollView
            testID="search-list"
            style={styles.list}
            contentContainerStyle={styles.listInset}
          >
            {found.rows.map((r, i) => (
              <SearchRow
                key={`${found.n}:${r.exchange}:${r.symbol}`}
                row={r}
                preferred={found.focusFirst && i === 0}
                onFocus={() => setSpot('list')}
                onPress={() => pick(r)}
              />
            ))}
          </ScrollView>
        ) : null}
        {typed && found.kind === 'empty' ? (
          <Text testID="search-empty" tone="muted" style={styles.note}>
            {SEARCH_COPY.empty(found.query)}
          </Text>
        ) : null}
        {typed && found.kind === 'error' ? (
          <View style={styles.problem}>
            <Text testID="search-error" accessibilityRole="alert" numberOfLines={2}>
              {found.message}
            </Text>
            <TvButton
              testID="search-retry"
              label={SEARCH_COPY.retry}
              onFocus={() => setSpot('retry')}
              onPress={() => void search(found.query)}
            />
          </View>
        ) : null}
      </View>
      <Text testID="search-hint" variant="caption" tone="muted" numberOfLines={1}>
        {spot === 'field' ? fieldHint : SEARCH_HINT[spot]}
      </Text>
    </Screen>
  )
}

/** One row found: Select picks it. Preferred or not as it is made, never after. */
function SearchRow({
  row,
  preferred,
  onFocus,
  onPress,
}: {
  row: Row
  preferred: boolean
  onFocus: () => void
  onPress: () => void
}) {
  const [pref] = useState(preferred)
  return (
    <Focusable
      testID={`search-row-${row.exchange}-${row.symbol}`}
      preferred={pref}
      onFocus={onFocus}
      onPress={onPress}
      style={styles.row}
    >
      <Text numberOfLines={1}>{searchRow(row)}</Text>
    </Focusable>
  )
}

const styles = StyleSheet.create({
  top: { gap: spacing.sm },
  body: { flex: 1, marginTop: spacing.md },
  list: { flexGrow: 0, flexShrink: 1 },
  // the grow adds (scale - 1) / 2 of a row's width on each side: 864 dp at most
  listInset: {
    paddingHorizontal: Math.max(ROW_INSET, Math.ceil((864 * (focus.scale - 1)) / 2)),
    paddingVertical: spacing.sm,
  },
  row: { marginVertical: 2, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  note: { marginTop: spacing.sm },
  // in line with the rows' words: the list's inset and a row's own padding
  heading: {
    paddingHorizontal: Math.max(ROW_INSET, Math.ceil((864 * (focus.scale - 1)) / 2)) + spacing.md,
  },
  problem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
})
