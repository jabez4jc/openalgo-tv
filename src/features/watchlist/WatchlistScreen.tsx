// The watchlist (Milestone 3, task 4; TV design 5.2, the UX bar 5.0; written for the TV, it stands
// for the phone's screens/): the trader's OpenAlgo web watchlists as tabs, the shown list as live
// tiles three to a row, and the market depth panel beside them (task 6). `/watchlist`, pushed over
// the chart.
// - Top to bottom inside the safe area: the tabs, the line under them (where the lists came from, or
//   why they are not the web's), the tiles and the panel, and the hint line.
// - The tiles are windowed by hand, a row at a time: only the rows on screen and one either side are
//   mounted, so only they hold quotes, and each newly mounted row is seeded by one `multiquotes`
//   read. One ticker for the screen tells the tiles of their ticks together, at most four times a
//   second, so a screen of ticking tiles is one commit per 250 ms window.
// - The focus is kept as the focused tile's `EXCHANGE:SYMBOL` and its list. After a refresh of the
//   lists the window follows that tile to its new row; a tile, tab or button that a refresh took
//   away gives the focus to the first tile, the shown list's tab, or that tab (design 5.0: focus is
//   never lost). A focus is moved by making its element again, preferred (TopBar's pattern).
//   An ask is spent once the focus has moved after its element was made: a tile made again later
//   (its row scrolled back, its list shown again) or a tab a refresh brings back is not preferred,
//   so it never pulls the focus off where the remote left it.
// - The shown list follows the tab the focus rested on for 300 ms, so tabs the focus only passes
//   show nothing and hold no quote; OK on a tab shows its list at once and focuses its first tile.
// - The depth panel follows the tile the focus rested on for 300 ms (task 6), so tiles the focus
//   only passes acquire no depth; with no tile rested on it asks for one, or, the shown list empty,
//   says how to fill it (task 6b); the panel's quote ticks under the tiles' ticker, so a tick that
//   moves a tile and the panel is one commit. The ticker lives with the effect that owns it: a
//   cleanup and a setup again on the same screen (StrictMode, an Activity hidden and shown) make
//   it anew rather than leave every tile frozen (task 4's review).
// - OK on a tile opens that symbol in the chart's active pane (pickForChart) and goes back, once;
//   Back goes back with no pick. Nothing on this screen places an order (design 2).
// - Back is the screen's only while it is in front (Milestone 3, task 5, from task 4's review), and
//   never latches: with nothing beneath to go back to (a cold start straight onto /watchlist
//   through the `openalgo-tv` link), leaving replaces the route with the chart instead of being
//   swallowed for good, and a leave that did not take the screen away (it came back to the front)
//   lets Back and OK leave again.
// - The Menu key reaches the screen's header (ruling M3-R3, Claude's, task 9b), as it reaches the
//   top bar on the chart: the shown list's tab takes the focus, from any tile or Try again.
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, StyleSheet, type TVRemoteEvent, useTVEventHandler, View } from 'react-native'
import { createScreenTicker } from '~/core/realtime/ticker'
import { LIVE_EVERY_MS } from '~/core/realtime/useLive'
import { QuoteTickerContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import {
  EMPTY_WEB_LIST,
  useWatchlists,
  type WatchItem,
  type WatchlistsView,
  type WebList,
} from '~/core/watchlists/contract'
import { pickForChart } from '~/features/chart'
import { Text } from '~/ui/Text'
import { firstShownRow, mountedRows } from '~/ui/tv/rowWindow'
import { Screen } from '~/ui/tv/Screen'
import { useKeepAwake } from '~/ui/tv/useKeepAwake'
import { useRested } from '~/ui/tv/useRested'
import { WindowedRows, windowInset } from '~/ui/tv/WindowedRows'
import { listLine, showsRetry, tabsHint, tileHint, WATCHLIST_COPY, WATCHLIST_HINT } from './copy'
import { DepthPanel } from './DepthPanel'
import { ListTabs, type TabsAsk } from './ListTabs'
import { PANEL_GAP, TILE_GAP, WATCHLIST_ROWS, watchlistLayout } from './layout'
import {
  DEPTH_REST_MS,
  distinctItems,
  itemKey,
  TILE_COLUMNS,
  TILE_ROWS_SHOWN,
  tileRows,
  WATCHLIST_KEEP_AWAKE_TAG,
} from './model'
import { useSeedMounted } from './seed'
import { Tile, TileFrame } from './Tile'

const LAYOUT = watchlistLayout()
const INSET = windowInset(LAYOUT.tile.width, LAYOUT.tile.height)
const NO_LISTS: readonly WebList[] = []
const ONE_EMPTY_LIST: readonly WebList[] = [EMPTY_WEB_LIST]
const NO_ITEMS: readonly WatchItem[] = []
/** The 3 x 3 frames that stand for the tiles while the lists load. */
const FRAME_ROWS = [0, 1, 2]
/** The places in a row of tiles: a short last row fills the rest with spaces. */
const SPACES = Array.from({ length: TILE_COLUMNS }, (_, col) => `space-${col}`)

/** Where the focus is, for the hint line. */
type Spot = 'loading' | 'tab' | 'retry' | 'tile'
/** The focused tile: its key, its list, and the first row shown when it took the focus. */
type Anchor = { list: string; key: string; firstRow: number }
/**
 * The element made again, preferred, to take the focus: a tile of one list, or a tab. Each ask has
 * a new `n`, larger than every earlier one's.
 */
type Ask =
  | { kind: 'tile'; list: string; key: string; n: number }
  | { kind: 'tab'; id: string; n: number }
  | null

const listId = (l: WebList) => l.id

const shownOf = (view: WatchlistsView, shown: string | null): WebList | null => {
  if (view.kind !== 'lists') return null
  // the controller gives one empty list for an account with none; never a screen with no tab
  return view.lists.find((l) => l.id === shown) ?? view.lists[0] ?? EMPTY_WEB_LIST
}

/** Where the focus starts: the shown list's first tile, its tab when it is empty, or loading. */
function start(view: WatchlistsView, shown: string | null) {
  const list = shownOf(view, shown)
  const first = list?.items[0]
  if (list === null) return { ask: null, spot: 'loading' as Spot, anchor: null, tab: null }
  if (first === undefined) {
    return {
      ask: { kind: 'tab', id: list.id, n: 1 } as Ask,
      spot: 'tab' as Spot,
      anchor: null,
      tab: list,
    }
  }
  const key = itemKey(first)
  return {
    ask: { kind: 'tile', list: list.id, key, n: 1 } as Ask,
    spot: 'tile' as Spot,
    anchor: { list: list.id, key, firstRow: 0 } as Anchor,
    tab: null,
  }
}

export function WatchlistScreen() {
  const router = useRouter()
  const w = useWatchlists()
  const active = useScreenActive()
  useKeepAwake(WATCHLIST_KEEP_AWAKE_TAG, active)
  const [ticker] = useState(() => createScreenTicker(LIVE_EVERY_MS))
  useEffect(() => {
    ticker.revive()
    return () => ticker.dispose()
  }, [ticker])

  const view = w.view
  const lists =
    view.kind !== 'lists' ? NO_LISTS : view.lists.length > 0 ? view.lists : ONE_EMPTY_LIST
  const shown = shownOf(view, w.shown)
  const shownId = shown?.id ?? null
  const items = useMemo(() => (shown === null ? NO_ITEMS : distinctItems(shown.items)), [shown])
  const rows = useMemo(() => tileRows(items, TILE_COLUMNS), [items])
  const index = useMemo(() => new Map(items.map((i, n) => [itemKey(i), n])), [items])
  const retry = showsRetry(view)

  const [init] = useState(() => start(view, w.shown))
  const [ask, setAsk] = useState<Ask>(init.ask)
  const [spot, setSpot] = useState<Spot>(init.spot)
  const [anchor, setAnchor] = useState<Anchor | null>(init.anchor)
  /** The tab the focus is on (null off the tabs): its list shows once the focus rests there. */
  const [tab, setTab] = useState<WebList | null>(init.tab)
  // An ask is spent once the focus moves after its element was made (onto it, as asked, or
  // anywhere the remote took it since). A focus that lands before the asked element is made spends
  // only the asks before it, so the element is still made preferred.
  /** The `n` of the last ask whose element has been made. */
  const made = useRef(0)
  useLayoutEffect(() => {
    made.current = ask?.n ?? 0
  }, [ask])
  /** Every ask up to this `n` is spent: an element of it made from now on is not preferred. */
  const [spent, setSpent] = useState(0)
  const spend = useCallback(() => {
    const n = made.current
    setSpent((s) => Math.max(s, n))
  }, [])

  // The window follows the focused tile's row: after a refresh, from its new row, the least move;
  // a tile the list no longer has, or another list, starts at the top.
  const anchorAt = anchor !== null && anchor.list === shown?.id ? index.get(anchor.key) : undefined
  const firstRow =
    anchor === null || anchorAt === undefined
      ? 0
      : firstShownRow(
          Math.floor(anchorAt / TILE_COLUMNS),
          anchor.firstRow,
          TILE_ROWS_SHOWN,
          rows.length,
        )
  const { from, to } = mountedRows(firstRow, TILE_ROWS_SHOWN, rows.length)
  const mounted = useMemo(() => rows.slice(from, to).flat(), [rows, from, to])
  useSeedMounted(mounted, active)

  // What the stable handlers read: this render's list and window.
  const now = useRef({ shownId, index, rowCount: rows.length, firstRow })
  now.current = { shownId, index, rowCount: rows.length, firstRow }
  const watchlists = useRef(w)
  watchlists.current = w
  const routerRef = useRef(router)
  routerRef.current = router
  /** OK on a tile or Back was pressed: the screen is on its way back, once. */
  const leaving = useRef(false)
  /** Back to the chart: the screen beneath, or the chart's route when nothing is beneath. */
  const leave = useCallback(() => {
    const r = routerRef.current
    if (r.canGoBack()) r.back()
    else r.replace('/')
  }, [])

  const focusTile = useCallback((list: string, key: string) => {
    setAsk((a) => ({ kind: 'tile', list, key, n: (a?.n ?? 0) + 1 }))
    setAnchor({ list, key, firstRow: 0 })
    setSpot('tile')
    setTab(null)
  }, [])
  const focusTab = useCallback((list: WebList) => {
    setAsk((a) => ({ kind: 'tab', id: list.id, n: (a?.n ?? 0) + 1 }))
    setSpot('tab')
    setTab(list)
  }, [])
  /** The list's first tile takes the focus, or its tab when it has none. */
  const focusList = useCallback(
    (list: WebList) => {
      const first = list.items[0]
      if (first === undefined) focusTab(list)
      else focusTile(list.id, itemKey(first))
    },
    [focusTab, focusTile],
  )

  const onTileFocus = useCallback(
    (item: WatchItem) => {
      spend()
      const s = now.current
      const key = itemKey(item)
      const at = s.index.get(key)
      if (at === undefined || s.shownId === null) return
      const row = Math.floor(at / TILE_COLUMNS)
      setAnchor({
        list: s.shownId,
        key,
        firstRow: firstShownRow(row, s.firstRow, TILE_ROWS_SHOWN, s.rowCount),
      })
      setSpot('tile')
      setTab(null)
    },
    [spend],
  )
  const onTilePress = useCallback(
    (item: WatchItem) => {
      if (leaving.current) return
      leaving.current = true
      pickForChart({ exchange: item.exchange, symbol: item.symbol })
      leave()
    },
    [leave],
  )

  // Back, only while the screen is in front. Each time it comes to the front a leave asked for
  // before did not take it away, so Back and OK may leave again (never latched).
  useEffect(() => {
    if (!active) return
    leaving.current = false
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!leaving.current) {
        leaving.current = true
        leave()
      }
      // a second Back while it goes would leave the app: it is this screen's
      return true
    })
    return () => sub.remove()
  }, [active, leave])

  // Menu: the screen's header, the shown list's tab (ruling M3-R3); nothing while the lists load.
  const menuTab = useRef({ active, shown })
  menuTab.current = { active, shown }
  const onMenu = useCallback(
    (e: TVRemoteEvent) => {
      if (e.eventType !== 'menu') return
      if (e.eventKeyAction !== undefined && Number(e.eventKeyAction) === 1) return
      const m = menuTab.current
      if (!m.active || m.shown === null) return
      focusTab(m.shown)
    },
    [focusTab],
  )
  useTVEventHandler(onMenu)

  // The shown list follows the tab the focus rested on.
  const rested = useRested(tab, DEPTH_REST_MS, listId)
  const restedId = rested?.id ?? null
  useEffect(() => {
    if (restedId === null || restedId === now.current.shownId) return
    watchlists.current.setShown(restedId)
  }, [restedId])

  // A refresh of the lists: the focus never stays on something it took away.
  const spotRef = useRef(spot)
  spotRef.current = spot
  const tabRef = useRef(tab)
  tabRef.current = tab
  const anchorRef = useRef(anchor)
  anchorRef.current = anchor
  const before = useRef({ view, shownId, items })
  useEffect(() => {
    const was = before.current
    before.current = { view, shownId: shown?.id ?? null, items }
    if (was.view === view || view.kind !== 'lists' || shown === null) return
    const has = (id: string) => view.lists.some((l) => l.id === id)
    const where = spotRef.current
    const a = anchorRef.current
    const on = tabRef.current
    if (was.view.kind !== 'lists') {
      // the lists arrived: the first tile takes the focus from the loading tab
      focusList(shown)
    } else if (was.shownId !== null && !has(was.shownId)) {
      // the shown list went: the first list shows, and its tab takes the focus
      watchlists.current.setShown(shown.id)
      focusTab(shown)
    } else if (where === 'tile') {
      const at = a === null ? undefined : index.get(a.key)
      if (a === null || at === undefined) {
        // the focused symbol went: the first tile takes the focus
        focusList(shown)
      } else if (was.items.findIndex((i) => itemKey(i) === a.key) !== at) {
        // the same tile at another place is made again there, with the focus
        setAsk((x) => ({ kind: 'tile', list: shown.id, key: a.key, n: (x?.n ?? 0) + 1 }))
      }
    } else if (where === 'tab' && on !== null && !has(on.id)) {
      focusTab(shown)
    } else if (where === 'retry' && !showsRetry(view)) {
      // Try again went (a read worked): the shown list's tab takes the focus
      focusTab(shown)
    }
  }, [view, shown, items, index, focusList, focusTab])

  const onTabFocus = useCallback(
    (list: WebList) => {
      spend()
      setSpot('tab')
      setTab(list)
    },
    [spend],
  )
  const onLoadingFocus = useCallback(() => {
    spend()
    setSpot('loading')
  }, [spend])
  const onRetryFocus = useCallback(() => {
    spend()
    setSpot('retry')
    setTab(null)
  }, [spend])
  const onRetry = useCallback(() => watchlists.current.retry(), [])
  const tabAsk = useMemo<TabsAsk>(
    () => (ask?.kind === 'tab' ? { id: ask.id, n: ask.n, open: ask.n > spent } : null),
    [ask, spent],
  )
  const onTabPress = useCallback(
    (list: WebList) => {
      watchlists.current.setShown(list.id)
      if (list.items.length > 0) focusList(list)
    },
    [focusList],
  )

  // The asked tile keeps its `#n` key after the ask is spent, so spending it never makes the tile
  // again; only a tile made while the ask is open is preferred.
  const tileAsk = ask?.kind === 'tile' && ask.list === shownId ? ask : null
  const tileOpen = tileAsk !== null && tileAsk.n > spent
  const renderRow = useCallback(
    (r: number) => {
      const row = rows[r] ?? []
      return (
        <View style={styles.tileRow}>
          {row.map((item) => {
            const key = itemKey(item)
            const asked = tileAsk !== null && tileAsk.key === key
            return (
              <Tile
                key={asked ? `${key}#${tileAsk.n}` : key}
                item={item}
                preferred={asked && tileOpen}
                onFocus={onTileFocus}
                onPress={onTilePress}
              />
            )
          })}
          {SPACES.slice(row.length).map((space) => (
            // a short last row keeps its tiles at a tile's width
            <View key={space} style={styles.space} />
          ))}
        </View>
      )
    },
    [rows, tileAsk, tileOpen, onTileFocus, onTilePress],
  )

  // The depth panel's symbol: the focused tile's, once the focus has rested on it.
  const focusedItem = spot === 'tile' && anchorAt !== undefined ? (items[anchorAt] ?? null) : null
  const restedItem = useRested(focusedItem, DEPTH_REST_MS, itemKey)

  const line = listLine(view)
  const focusedRow = anchorAt === undefined ? 0 : Math.floor(anchorAt / TILE_COLUMNS)
  // the focused tab's list as the lists are now (a refresh may have filled or emptied it)
  const tabList = (tab === null ? null : (lists.find((l) => l.id === tab.id) ?? tab)) ?? shown
  const hint =
    spot === 'loading'
      ? tabsHint({ lists: 1, empty: true, retry: false })
      : spot === 'retry'
        ? WATCHLIST_HINT.retry
        : spot === 'tab'
          ? tabsHint({ lists: lists.length, empty: (tabList?.items.length ?? 0) === 0, retry })
          : tileHint(focusedRow)

  return (
    // laid out by arithmetic for 960 x 540: on Tizen's Monitor size, that design scaled to fill
    <Screen tvSize>
      <View testID="watchlist-screen" style={styles.column}>
        <View style={styles.tabsRow}>
          <ListTabs
            loading={view.kind === 'loading'}
            lists={lists}
            shownId={shownId}
            ask={tabAsk}
            retry={retry}
            onLoadingFocus={onLoadingFocus}
            onTabFocus={onTabFocus}
            onTabPress={onTabPress}
            onRetryFocus={onRetryFocus}
            onRetry={onRetry}
          />
        </View>
        <View style={styles.lineRow}>
          <Text testID="wl-line" variant="caption" tone="muted" numberOfLines={1}>
            {line ?? ''}
          </Text>
        </View>
        <QuoteTickerContext.Provider value={ticker}>
          <View style={styles.grid}>
            <View style={styles.tiles}>
              {view.kind === 'loading' ? (
                <View style={styles.frames}>
                  {FRAME_ROWS.map((r) => (
                    <View key={r} style={styles.frameRow}>
                      {FRAME_ROWS.map((col) => (
                        <TileFrame key={col} testID={`wl-frame-${r * TILE_COLUMNS + col}`} />
                      ))}
                    </View>
                  ))}
                </View>
              ) : items.length === 0 ? (
                <View style={styles.empty}>
                  <Text testID="wl-empty" tone="muted">
                    {WATCHLIST_COPY.empty}
                  </Text>
                </View>
              ) : (
                <WindowedRows
                  testID="wl-grid"
                  rowCount={rows.length}
                  rowsShown={TILE_ROWS_SHOWN}
                  firstRow={firstRow}
                  rowHeight={LAYOUT.tile.height}
                  itemWidth={LAYOUT.tile.width}
                  gap={TILE_GAP}
                  rowKey={rowKey}
                  renderRow={renderRow}
                />
              )}
            </View>
            <View style={styles.panel}>
              <DepthPanel
                item={view.kind === 'loading' ? null : restedItem}
                idle={
                  view.kind === 'loading' || focusedItem !== null
                    ? 'frame'
                    : items.length === 0
                      ? 'empty'
                      : 'none'
                }
              />
            </View>
          </View>
        </QuoteTickerContext.Provider>
        <View style={styles.hintRow}>
          <Text testID="wl-hint" variant="caption" tone="muted" numberOfLines={1}>
            {hint}
          </Text>
        </View>
      </View>
    </Screen>
  )
}

const rowKey = (r: number) => `row-${r}`

const styles = StyleSheet.create({
  column: { flex: 1, gap: WATCHLIST_ROWS.gap },
  tabsRow: { height: WATCHLIST_ROWS.tabs, justifyContent: 'center' },
  lineRow: { height: WATCHLIST_ROWS.line, justifyContent: 'center', paddingHorizontal: INSET.x },
  grid: { height: WATCHLIST_ROWS.grid, flexDirection: 'row', gap: PANEL_GAP },
  tiles: { flex: 2 },
  tileRow: { flex: 1, flexDirection: 'row', gap: TILE_GAP },
  space: { flex: 1, flexBasis: 0 },
  frames: { flex: 1, paddingHorizontal: INSET.x, paddingVertical: INSET.y, gap: TILE_GAP },
  frameRow: { height: LAYOUT.tile.height, flexDirection: 'row', gap: TILE_GAP },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: { flex: 1 },
  hintRow: { height: WATCHLIST_ROWS.hint, justifyContent: 'center', paddingHorizontal: INSET.x },
})
