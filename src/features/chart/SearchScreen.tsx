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
//
// Milestone 3, task 8: the search itself is useSymbolSearch (src/market/instruments), which the
// option chain's underlying picker shares; what the screen shows is unchanged. The last answer
// stays on screen while newer words are searched (the old rows stay until the new ones come).
// Task 8b: the keyboard's Done searches the words again at once when their last answer failed or
// they have none yet (`submitSearch`), as it did before task 8.
// Task 9a: while the TV keyboard is up over the field (TvTextField's `onTyping`: OK on the field
// raises it; Done, the field's blur, or a D-pad key or OK that reaches the app say it went), the
// hint says what its keys do: "Done: search · Back: hide the keyboard then return to chart". Back
// hides it and leaves the focus in the field, and the next Back returns to the chart. The owner's TV
// tells the app nothing when its keyboard goes (no keyboardDidHide: Gboard for TV floats over the
// app), so the typing hint stays up from that Back until the next D-pad key or OK, and names both of
// Back's steps to stay true meanwhile (fix round 1; design 5.0 item 2); the field's own hint comes
// back at that key.
import { type Href, useRouter } from 'expo-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useWatchlists, type WatchlistsState, type WebList } from '~/core/watchlists/contract'
import {
  distinctRows,
  SEARCH_MAX_ROWS,
  type SearchAnswer,
  submitSearch,
  useSymbolSearch,
} from '~/market/instruments/useSymbolSearch'
import { Text } from '~/ui/Text'
import { focus, spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { TvButton } from '~/ui/tv/TvButton'
import { TvTextField } from '~/ui/tv/TvTextField'
import { SEARCH_COPY, SEARCH_HINT, searchRow } from './copy'
import { useGridStore } from './gridStore'

// Moved to useSymbolSearch (Milestone 3, task 8); the search's own names for them stay.
export { SEARCH_DEBOUNCE_MS, SEARCH_MAX_ROWS } from '~/market/instruments/useSymbolSearch'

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

/**
 * The answer on screen: the search's last, numbered (its rows are made anew for each), and whether
 * its first row takes the focus (C1: the answer took away what had it).
 */
type Shown = { answer: SearchAnswer; n: number; focusFirst: boolean }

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
  const watchlists = useWatchlists()
  const [query, setQuery] = useState('')
  const search = useSymbolSearch(query)
  const [spot, setSpot] = useState<Spot>('field')
  /** The TV keyboard is up over the field. */
  const [typing, setTyping] = useState(false)
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** The field is made again as the preferred view: an answer took the focus's place away (C1). */
  const [fieldFocus, setFieldFocus] = useState(0)
  /** A row was picked: the screen is on its way back. */
  const picked = useRef(false)
  // The answer on screen follows the search's: a new answer replaces it (taking the focus from
  // Retry or the rows to the first row, or to the field when nothing is found: C1), the field
  // cleared lets it go, and newer words being searched leave it as it is.
  const [shown, setShown] = useState<Shown | null>(null)
  if (search.kind === 'idle') {
    if (shown !== null) setShown(null)
  } else if (search.kind !== 'searching' && shown?.answer !== search) {
    const away = spotRef.current === 'retry' || spotRef.current === 'list'
    setShown({
      answer: search,
      n: (shown?.n ?? 0) + 1,
      focusFirst: away && search.kind === 'found',
    })
    if (search.kind === 'none' && away) setFieldFocus((k) => k + 1)
  }
  const found = shown?.answer ?? null

  const pick = useCallback(
    (r: Row) => {
      if (picked.current) return
      picked.current = true
      useGridStore.getState().setPick({ exchange: r.exchange, symbol: r.symbol }, pane)
      router.back()
    },
    [pane, router],
  )

  // Nothing typed: the shown watchlist's first rows (Milestone 3, task 5), never a search.
  const typed = query.trim() !== ''
  const list = shownList(watchlists)
  const listRows = useMemo<readonly Row[]>(
    () => (list === null ? NO_ROWS : distinctRows(list.items).slice(0, SEARCH_MAX_ROWS)),
    [list],
  )
  const watchRows = typed ? NO_ROWS : listRows
  const fieldHint = !typed
    ? watchRows.length > 0
      ? SEARCH_HINT.fieldWatchlist
      : SEARCH_HINT.field
    : found?.kind === 'found'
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
          onTyping={setTyping}
          onChangeText={setQuery}
          onSubmit={() => submitSearch(search)}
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
        {typed && shown !== null && shown.answer.kind === 'found' ? (
          <ScrollView
            testID="search-list"
            style={styles.list}
            contentContainerStyle={styles.listInset}
          >
            {shown.answer.rows.map((r, i) => (
              <SearchRow
                key={`${shown.n}:${r.exchange}:${r.symbol}`}
                row={r}
                preferred={shown.focusFirst && i === 0}
                onFocus={() => setSpot('list')}
                onPress={() => pick(r)}
              />
            ))}
          </ScrollView>
        ) : null}
        {typed && found?.kind === 'none' ? (
          <Text testID="search-empty" tone="muted" style={styles.note}>
            {SEARCH_COPY.empty(found.query)}
          </Text>
        ) : null}
        {typed && found?.kind === 'failed' ? (
          <View style={styles.problem}>
            <Text testID="search-error" accessibilityRole="alert" numberOfLines={2}>
              {found.message}
            </Text>
            <TvButton
              testID="search-retry"
              label={SEARCH_COPY.retry}
              onFocus={() => setSpot('retry')}
              onPress={found.retry}
            />
          </View>
        ) : null}
      </View>
      <Text testID="search-hint" variant="caption" tone="muted" numberOfLines={1}>
        {spot !== 'field' ? SEARCH_HINT[spot] : typing ? SEARCH_HINT.fieldTyping : fieldHint}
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
