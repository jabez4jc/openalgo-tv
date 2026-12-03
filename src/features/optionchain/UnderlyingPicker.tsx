// The underlying picker (Milestone 3, task 8; TV design 5.4; written for the TV, it stands for the
// phone's components/UnderlyingPicker.tsx): not a menu, a side panel over the chain's right with a
// search field over a windowed list of at most 50 rows: the index underlyings, then the shown web
// watchlist's (each underlying once, none listed above it, none without options), under their
// headings. Typing searches as the symbol search does (useSymbolSearch), and lists the chains its
// rows open; words that find nothing say so, and a search that fails says its sentence with Retry.
// The keyboard's Done searches again at once after a failed search (`submitSearch`, task 8b).
// - The panel is a focus guide that keeps the focus in it while it is open; the field has the first
//   focus (a framed field, which takes it as it is made), and Down goes to the rows.
// - An answer that takes away what had the focus (Retry, or the rows) gives it to the first row
//   found, or to the field when nothing is found, as the symbol search does.
// - The rows are a WindowedRows list, a row at a time, so a long watchlist mounts a screenful.
// - Back closes the picker (the screen's Back); OK on a row opens its chain.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, TVFocusGuideView, View } from 'react-native'
import {
  distinctRows,
  SEARCH_MAX_ROWS,
  type SearchAnswer,
  submitSearch,
  useSymbolSearch,
} from '~/market/instruments/useSymbolSearch'
import { type ChainTarget, chainTargetOf } from '~/market/options/target'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { firstShownAround } from '~/ui/tv/rowWindow'
import { TvButton } from '~/ui/tv/TvButton'
import { TvTextField } from '~/ui/tv/TvTextField'
import { WindowedRows } from '~/ui/tv/WindowedRows'
import { CHAIN_COPY, CHAIN_HINT } from './copy'
import { PICKER } from './layout'

/** A target's key, as the picker and the screen tell targets apart. */
export const targetKey = (t: ChainTarget) => `${t.optionsExchange}:${t.underlying}`

/** A row of the picker's list: a heading, or a chain to open (its place among the rows: `n`). */
type Item =
  | { kind: 'heading'; id: 'indices' | 'watchlist'; words: string }
  | { kind: 'row'; target: ChainTarget; n: number }

/** The chains a search's rows open, each once, at most SEARCH_MAX_ROWS. */
function foundTargets(answer: SearchAnswer | null): ChainTarget[] {
  if (answer?.kind !== 'found') return []
  const seen = new Set<string>()
  const out: ChainTarget[] = []
  for (const r of distinctRows(answer.rows)) {
    const t = chainTargetOf(r.exchange, r.symbol)
    if (t === null || seen.has(targetKey(t))) continue
    seen.add(targetKey(t))
    out.push(t)
  }
  return out.slice(0, SEARCH_MAX_ROWS)
}

/** The answer on screen: the search's last, numbered, and whether its first row takes the focus. */
type Shown = { answer: SearchAnswer; n: number; focusFirst: boolean }
/** Where the focus is in the picker. */
type Spot = 'field' | 'row' | 'retry'

export const UnderlyingPicker = memo(function UnderlyingPicker({
  indices,
  watchlist,
  onPick,
  onHint,
}: {
  /** The index underlyings, in the phone's order. */
  indices: readonly ChainTarget[]
  /** The shown watchlist's underlyings not among the indices. */
  watchlist: readonly ChainTarget[]
  onPick: (t: ChainTarget) => void
  /** What the keys do where the focus is in the picker. */
  onHint: (hint: string) => void
}) {
  const { c } = useTheme()
  const [query, setQuery] = useState('')
  const search = useSymbolSearch(query)
  const [spot, setSpot] = useState<Spot>('field')
  /** The field's TV keyboard is up (final review (g)). */
  const [typing, setTyping] = useState(false)
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** The field made again, to take the focus an answer took away. */
  const [fieldFocus, setFieldFocus] = useState(0)
  const [shown, setShown] = useState<Shown | null>(null)
  if (search.kind === 'idle') {
    if (shown !== null) setShown(null)
  } else if (search.kind !== 'searching' && shown?.answer !== search) {
    const away = spotRef.current !== 'field'
    const found = foundTargets(search).length > 0
    setShown({ answer: search, n: (shown?.n ?? 0) + 1, focusFirst: away && found })
    if (away && !found && search.kind !== 'failed') setFieldFocus((k) => k + 1)
  }
  const typed = query.trim() !== ''
  const answer = typed ? (shown?.answer ?? null) : null

  const items = useMemo<Item[]>(() => {
    if (typed) return foundTargets(answer).map((target, n) => ({ kind: 'row', target, n }))
    const room = Math.max(0, SEARCH_MAX_ROWS - indices.length)
    const mine = watchlist.slice(0, room)
    const out: Item[] = [{ kind: 'heading', id: 'indices', words: CHAIN_COPY.indices }]
    for (const [n, target] of indices.entries()) out.push({ kind: 'row', target, n })
    if (mine.length > 0) {
      out.push({ kind: 'heading', id: 'watchlist', words: CHAIN_COPY.fromWatchlist })
      for (const [i, target] of mine.entries()) {
        out.push({ kind: 'row', target, n: indices.length + i })
      }
    }
    return out
  }, [typed, answer, indices, watchlist])
  const rowCount = items.filter((i) => i.kind === 'row').length
  const listKey = typed ? `found:${shown?.n ?? 0}` : 'start'

  // The window follows the focused row; a new list starts at its top.
  const [win, setWin] = useState({ key: listKey, first: 0 })
  const first = win.key === listKey ? win.first : 0
  const now = useRef({ first, items, listKey })
  now.current = { first, items, listKey }
  const onRowFocus = useCallback((item: number) => {
    const s = now.current
    // a heading beside the focused row is shown with it, so Up or Down reaches the row past it
    const heading = (r: number) => s.items[r]?.kind === 'heading'
    const first = firstShownAround(item, s.first, PICKER.rowsShown, s.items.length, heading)
    setSpot('row')
    setWin({ key: s.listKey, first })
  }, [])

  const focusFirst = typed && shown?.focusFirst === true
  const renderRow = useCallback(
    (r: number) => {
      const item = items[r]
      if (item === undefined) return null
      if (item.kind === 'heading') {
        return (
          <View style={styles.heading}>
            <Text
              testID={`oc-picker-heading-${item.id}`}
              variant="caption"
              tone="muted"
              numberOfLines={1}
            >
              {item.words}
            </Text>
          </View>
        )
      }
      return (
        <PickerRow
          key={`${listKey}:${targetKey(item.target)}`}
          target={item.target}
          n={item.n}
          item={r}
          preferred={focusFirst && item.n === 0}
          onFocus={onRowFocus}
          onPress={onPick}
        />
      )
    },
    [items, listKey, focusFirst, onRowFocus, onPick],
  )

  const failed = typed && answer?.kind === 'failed' ? answer : null
  const none = typed && answer?.kind === 'none' ? answer : null
  const line =
    failed !== null ? failed.message : none !== null ? CHAIN_COPY.pickerNone(none.query) : ''

  // the hint, true for where the focus is
  const hint =
    spot === 'row'
      ? CHAIN_HINT.picker
      : spot === 'retry'
        ? CHAIN_HINT.pickerRetry
        : typing
          ? CHAIN_HINT.pickerTyping
          : rowCount > 0
            ? CHAIN_HINT.pickerField
            : CHAIN_HINT.pickerFieldEmpty
  useEffect(() => onHint(hint), [hint, onHint])

  return (
    <TVFocusGuideView
      testID="oc-picker"
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={[styles.panel, { backgroundColor: c.popover, borderColor: c.border }]}
    >
      <TvTextField
        key={`field:${fieldFocus}`}
        testID="oc-picker-field"
        label={CHAIN_COPY.search}
        value={query}
        capitals
        framed
        preferred
        onFocus={() => setSpot('field')}
        onTyping={setTyping}
        onChangeText={setQuery}
        onSubmit={() => submitSearch(search)}
      />
      {items.length > 0 ? (
        <WindowedRows
          testID="oc-picker-list"
          rowCount={items.length}
          rowsShown={PICKER.rowsShown}
          firstRow={first}
          rowHeight={PICKER.rowHeight}
          itemWidth={PICKER.width - 2 * spacing.md}
          gap={PICKER.rowGap}
          rowKey={(r) => {
            const item = items[r]
            return item === undefined
              ? `gone-${r}`
              : item.kind === 'heading'
                ? `h:${item.id}`
                : `${listKey}:${targetKey(item.target)}`
          }}
          renderRow={renderRow}
        />
      ) : null}
      {line === '' ? null : (
        <View style={styles.problem}>
          <Text testID="oc-picker-line" accessibilityRole="alert" numberOfLines={2}>
            {line}
          </Text>
          {failed !== null ? (
            <TvButton
              testID="oc-picker-retry"
              label={CHAIN_COPY.pickerRetry}
              onFocus={() => setSpot('retry')}
              onPress={failed.retry}
            />
          ) : null}
        </View>
      )}
    </TVFocusGuideView>
  )
})

/** One chain to open: `NIFTY · NFO`. Preferred or not as it is made, never after. */
function PickerRow({
  target,
  n,
  item,
  preferred,
  onFocus,
  onPress,
}: {
  target: ChainTarget
  n: number
  item: number
  preferred: boolean
  onFocus: (item: number) => void
  onPress: (t: ChainTarget) => void
}) {
  const { c } = useTheme()
  const [pref] = useState(preferred)
  return (
    <Focusable
      testID={`oc-picker-row-${n}`}
      preferred={pref}
      onFocus={() => onFocus(item)}
      onPress={() => onPress(target)}
      style={[styles.row, { backgroundColor: c.card }]}
    >
      <Text numberOfLines={1}>{`${target.underlying} · ${target.optionsExchange}`}</Text>
    </Focusable>
  )
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: PICKER.width,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: 12,
    borderWidth: 1,
  },
  heading: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: spacing.md },
  row: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.md },
  problem: { gap: spacing.sm, alignItems: 'flex-start' },
})
