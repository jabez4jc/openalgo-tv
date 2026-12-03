// The chart, the signed-in TV's landing screen (TV design 5.3, 6): the top bar (44 dp) over the
// grid page, inside the TV safe area. The page runs in one WebView (DomHost) fed over the bridge
// (useGridPage, useGridGateway); transparent overlays over it, one on each cell the page reports,
// hold the focus, since the WebView never takes it. While the page loads, a cover hides it; a page
// that cannot be shown gives its message and Reload, which has the focus. The active pane's problem
// (a load that failed, candles that may be behind, none at all) is one line over the chart's top
// edge with Reload (PaneNotice, task 7b), in place of the widget's own toasts. The top bar's Layout
// opens the Layout menu over the chart. The screen holds chart sync's chartMounted while it is
// mounted, so a newer revision a late fetch finds is held while the TV's changes are on screen.
//
// Task 8 (rulings M2-R16, M2-R17): the remote (useRemote) enters a pane on Select, where the arrows
// scroll and zoom it, and Back always goes one step back. Under the chart, the chart tools (Zoom in,
// Zoom out, Reset view, Grid lines) act on the active pane, and under them one hint line says what
// the keys do where the focus is. Up from the tools goes to the home pane's overlay (the pane the
// focus came from), which each tool names as its native Up (fix round 1).
//
// Task 9a (rulings M2-R14, M2-R16, M2-R18):
// - The top bar is the active pane's controls (TopBar): its symbol opens the symbol search for it,
//   its interval, chart type and Indicators open the pane menu at that panel. OK or Menu inside a
//   pane opens the pane menu (PaneMenu). While a menu is open the remote is the menu's; when it
//   closes, the focus goes back where it came from: inside the pane, or the top bar's button.
// - Chart sync says something only when it applies, in one line over the chart's top edge in the
//   pane notice's place (SyncNote); a pane's notice takes its place while it shows. Neither is in
//   the layout's flow, so the chart (the WebView and its cells) never changes size as they come and
//   go, and the pane overlays start under whichever shows (fix round 1). Like the notice, the line
//   shows only once the chart is ready (fix round 2).
// - The hint line is true for where the focus is: the loading cover, a pane by its place in the
//   grid (a full-screen pane, inside and out, by what Back does there: task 9d), the notice's
//   Reload, Sync now, and a page that cannot be shown (Reload, and the top bar over it, from which
//   Back returns to Reload).
// - Reload takes the focus only when the chart is in front, no menu is open and the focus is on a
//   pane or nowhere, and never because the remote moved onto a pane already in trouble.
//
// Fix round 1 (finding 3): while a menu is open the focus is the menu's. A view the menu takes
// away while it has the focus leaves it to Android for a moment, which gives it to the first
// focusable on screen (the top bar's symbol); that focus is not the remote's, so focus reports
// from outside the menu change nothing while it is open (the pane stays entered, and no pane
// overlay is made to take the focus out of the menu). A pane menu closes in two steps: the place
// it was opened from is made again as the preferred view while the menu is still on screen, so
// the focus moves straight from the menu to it and nothing focused is taken away; the menu goes
// when that place reports the focus (or after MENU_CLOSE_WAIT_MS, should it never come).
//
// Task 9b (design 5.3):
// - The top bar's symbol and the pane menu's Symbol open the symbol search for that pane (its id
//   encoded). The remote's search and microphone keys are nothing to the chart: in-app voice search
//   was removed at the owner's request (task 11a, ruling M2-R21).
// - A symbol picked there (`gridStore.pick`) goes into that pane (the active one if it is gone)
//   once the chart is in front and ready; the grid stays as it was, and the focus goes to that
//   pane, in the grid (ruling M2-R22, task 11b: the owner sets up a 2 x 2 with the remote and
//   stays in the grid; it used to open the pane full screen). The pick is the TV's change once the
//   page shows it. Back from the search with no pick gives the focus back where the search was
//   opened from: the top bar's symbol, or the pane. Never nowhere.
// - A change the page refused is one line over the chart's bottom edge for REFUSED_MS (C5).
//
// Task 10 (TV design 5.3.1; rulings M2-R12, M2-R13, M2-R18):
// - While the chart is in front and the app is active the screen stays awake (useChartKeepAwake),
//   only while a chart shows (loading or ready): never over a page that cannot be shown.
// - The TV keeps its changes across app opens (useGridPage, tvDesk.ts): a change the TV made goes
//   through the page (`markTvChange`), and Sync now and Web layout let the TV's desk go.
// - Picking the symbol a pane already shows opens that pane, and is no change (C9).
// - A quick double press on the symbol opens one search (C6): a second open within
//   SEARCH_OPEN_GUARD_MS, while the search has not come to the front, is nothing.
//
// Milestone 3, task 5 (rulings M3-R1, M3-R2; TV design 5.3):
// - The bottom row starts with Watchlist (ChartToolbar's `opens`; task 8 adds Option chain beside
//   it). It opens `/watchlist` over the chart through `openAway`, which every screen the chart
//   opens goes through, with the search's double press guard (SEARCH_OPEN_GUARD_MS). Back from it
//   with no pick gives the focus back to Watchlist (asked as it is since task 9b, below), as Back
//   from the search gives it to the symbol or the pane.
// - A symbol picked on the watchlist (`pickForChart`, no pane named) goes into the active pane by
//   the search's own path: the grid stays as it was, the focus on that pane, and it is the TV's
//   change once shown (ruling M3-R2, as ruling M2-R22 for the search).
// - The hint line is true on the row: "OK: open" on Watchlist, "OK: apply" on the tools, both with
//   Left/Right; and in the top bar "OK: open" on Layout and Settings, "OK: change" on the rest.
//
// Milestone 3, task 8 (rulings M3-R1, M3-R2; TV design 5.4):
// - Option chain sits beside Watchlist on the bottom row. It opens `/optionchain` for the active
//   pane's instrument (away.ts), through `openAway`; Back from it with no pick gives it the focus,
//   and a leg picked there goes into the active pane by the same path, the grid kept.
// - Settings is opened through `openAway` too (from task 5's review: a quick double OK pushed two),
//   so every screen the chart opens has the guard; Back from it with no change gives the top bar's
//   Settings the focus.
// - The row's hint offers Left/Right only while another button in the row can take the focus (the
//   tools are passed by while the chart loads); the grid's says Down reaches Watchlist and the
//   tools; inside a pane the hint is in the app's own form (from the owner's TV).
//
// Milestone 3, task 9b (the owner's TV, build 08ffe70: every return to the chart left no view
// focused, and a leg pick left it on Option chain):
// - Back to the chart, the place asked for (the button the screen was opened from, the pane a pick
//   went into, Reload over a page that cannot be shown) is asked as it is, never made again:
//   `requestTVFocus` on its view, at once and again every FOCUS_ASK_EVERY_MS until it reports the
//   focus (focusAsk.ts says why once is not enough there). The view keeps its place, so Android's
//   own restore finds it too. A remote key after the place had the focus, or Back (or any other
//   ask on the chart), ends the ask: the remote moves on from there.
// - With no focus at the place by FOCUS_ASK_BOUND_MS and no view of the chart focused, the active
//   pane's overlay is asked (Reload over a page that cannot be shown): never no view focused.
// - The hint line follows the focus reports, not the asks: from the moment a screen covers the
//   chart until a view of the chart reports the focus again, it names no place.
// - Each focus report is kept with its blur (`focused`): a focus Android clears as it puts the
//   chart back is a blur with no focus after it, which is no focus.
//
// 0.1.1 (the owner's TV, 3 Dec: with the bottom-left pane active, Down from Indicators took the
// focus to the top-right pane under it and made that one active): Down from any top bar button
// returns the focus to the active pane, as Back does. Each button names the home pane's overlay as
// its native Down (TopBar `down`), so the focus engine moves there on the key down, and the screen
// asks that overlay for the focus as it is (`askPane`: task 9b's ask, at once and again every
// FOCUS_ASK_EVERY_MS until it reports the focus, up to FOCUS_ASK_BOUND_MS), never making the
// overlays again. The hint "Down: chart" stays true.
// While the line under the top bar shows a button (the active pane's notice's Reload, or Sync now),
// Down from the top bar stops on it first, so the remote still reaches it (0.1.1 review: going
// straight to the pane left a bottom-row pane's Reload out of reach), and the top bar's hint says
// "Down: reload" or "Down: sync now". That button names the home pane's overlay as its own Down, so
// Down from it never makes the pane under it active either. Only Down from the top bar is asked
// for in JS: the line's button shares the top bar's mode, and a Down from the top bar whose focus
// report came first would look like one from the line, so from there the focus engine moves alone.
import { type Href, useRouter } from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  type HostInstance,
  type LayoutChangeEvent,
  StyleSheet,
  type TVRemoteEvent,
  useTVEventHandler,
  View,
} from 'react-native'
import { useChartSync } from '~/core/chartsync/contract'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { DomHost } from '~/dom/bridge/DomHost'
import type { GridDomProps } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing, type as textSize } from '~/ui/tokens'
import { startFocusAsk } from '~/ui/tv/focusAsk'
import { requestTVFocus } from '~/ui/tv/requestTVFocus'
import { Screen } from '~/ui/tv/Screen'
import { TvButton } from '~/ui/tv/TvButton'
import { optionChainHref, settingsHref, watchlistHref } from './away'
import { ChartToolbar, type OpenButton, type ToolItem, type ToolOpen } from './ChartToolbar'
import { whenShown } from './changes'
import { type GridControls, GridControlsContext } from './controls'
import {
  CHART_COPY,
  gridHint,
  HINT_COPY,
  paneHint,
  REFUSED_COPY,
  TIMEOUT_COPY,
  toolHint,
  topBarHint,
} from './copy'
import { GridDom } from './entry'
import { type GridState, homePane, targetPane, useGridStore } from './gridStore'
import { LayoutMenu } from './LayoutMenu'
import { PaneMenu, type PanePanel } from './PaneMenu'
import { PANE_NOTICE_HEIGHT, PaneNotice, usePaneProblem } from './PaneNotice'
import { PaneOverlay, type PaneViewListener } from './PaneOverlay'
import { keyOf, type RemoteEffect } from './remote'
import { searchHref } from './SearchScreen'
import { SyncNote, useSyncLine } from './SyncNote'
import { TopBar, type TopItem } from './TopBar'
import { useChartKeepAwake } from './useChartKeepAwake'
import { useGridPage } from './useGridPage'
import { useRemote } from './useRemote'

// The wrapper gives the WebView no size without a style, and a new object each render would render
// the page again (DomHost): one constant.
const WEBVIEW = { style: { flex: 1 }, containerStyle: { flex: 1 } }

/**
 * A menu over the chart: the Layout menu, or the pane menu for a pane, opened from `from`. A pane
 * menu `closing` stays on screen until the focus is back where it was opened from; `n` counts the
 * openings, so a menu opened again before the last one went is a new one.
 */
type Menu =
  | { kind: 'layout' }
  | {
      kind: 'pane'
      pane: string
      start: PanePanel
      from: TopItem | 'pane'
      n: number
      closing?: true
    }

/**
 * How long a closing pane menu waits for the place it gave the focus to to report it, before it
 * goes anyway. On the TV the report comes within a frame or two.
 */
export const MENU_CLOSE_WAIT_MS = 300

/** How long the line that says a change was refused stays (task 9b, C5). */
export const REFUSED_MS = 4_000

/**
 * How long a screen just asked for holds off another (task 10, C6): long enough for a quick double
 * press, short enough that a push that never brought the screen to the front costs nothing. Every
 * screen the chart opens over itself has it (Milestone 3, task 5).
 */
export const SEARCH_OPEN_GUARD_MS = 1_000

/**
 * Where a screen over the chart was opened from: the focus goes back there when it closes with no
 * pick. The symbol search from the top bar's symbol or a pane's menu; the watchlist and the option
 * chain from their buttons on the bottom row (ruling M3-R1); Settings from the top bar's.
 */
type AwayFrom = 'symbol' | 'pane' | 'settings' | ToolOpen

/**
 * Where the focus is, besides what the remote tracks: the hint line says what each one does.
 * `open` is a button that opens something: the top bar's Layout and Settings, the row's Watchlist.
 */
type Spot = 'cover' | 'reload' | 'syncNow' | 'failedReload' | 'open' | null

/**
 * A place of the chart that takes the focus, as the focus reports and the asks name it: a top bar
 * button (`top:symbol`), a bottom row button (`tool:watchlist`), a pane's overlay (`pane:p1`), the
 * loading cover, the Reload of a page that cannot be shown, the notice's Reload, Sync now.
 */
type Place =
  | `top:${TopItem}`
  | `tool:${ToolItem}`
  | `pane:${string}`
  | 'cover'
  | 'reload'
  | 'noticeReload'
  | 'syncNow'

/** A focus ask running for `place`: it held the focus once (`held`), and a key came since (`moved`). */
type Asking = { place: Place; held: boolean; moved: boolean; stop: () => void }

/** The button of the line under the top bar: the active pane's notice's Reload, or Sync now. */
type Above = 'noticeReload' | 'syncNow'

/** The hint line's height in dp: one caption line (design 5.0, `ceil(1.2 x size)`), with or without words. */
export const HINT_LINE = Math.ceil(1.2 * textSize.caption)

/** The top bar's buttons that open a menu or a screen, rather than change what the pane shows. */
const TOP_OPENS: ReadonlySet<TopItem> = new Set<TopItem>(['layout', 'settings'])
/** The bottom row's buttons that open a screen over the chart. */
const TOOL_OPENS: ReadonlySet<ToolItem> = new Set<ToolItem>(['watchlist', 'optionChain'])

/** A pane's place in the grid: the top row, the bottom row (a single row is both). */
function rowOf(s: Pick<GridState, 'cells' | 'maximized'>, pane: string | null) {
  const cell = s.cells.find((c) => c.id === pane)
  if (s.maximized !== null || cell === undefined || s.cells.length === 0) {
    return { top: true, bottom: true }
  }
  const top = Math.min(...s.cells.map((c) => c.y))
  const bottom = Math.max(...s.cells.map((c) => c.y + c.h))
  return { top: cell.y <= top + 1, bottom: cell.y + cell.h >= bottom - 1 }
}

export function ChartScreen(): JSX.Element {
  const router = useRouter()
  const sync = useChartSync()
  const { scheme, c } = useTheme()
  const page = useGridPage()
  const active = useScreenActive()
  /** The chart area's size in dp, which the page's cells are scaled to. */
  const [host, setHost] = useState<{ width: number; height: number } | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const menuRef = useRef(menu)
  menuRef.current = menu
  /** The pane menu's openings, for each one's key. */
  const opened = useRef(0)
  /** What the pane menu says the keys do where the focus is in it. */
  const [menuHint, setMenuHint] = useState<string | null>(null)
  // ── the focus asks back to the chart (task 9b) ──
  /** The place that has the focus as the reports say (a focus, and no blur since), else null. */
  const focused = useRef<Place | null>(null)
  /** The focus ask running back to the chart, if any. */
  const asking = useRef<Asking | null>(null)
  /** Any other ask on the chart, or the remote's Back, ends a focus ask: it moves on from there. */
  const stopAsk = useCallback(() => {
    asking.current?.stop()
    asking.current = null
  }, [])
  /** Each place's view on screen (the panes' are `paneViews`): what a focus ask asks. */
  const views = useRef(new Map<Place, HostInstance>())
  const setView = useCallback((place: Place, view: HostInstance | null) => {
    if (view !== null) {
      views.current.set(place, view)
      return
    }
    views.current.delete(place)
    // a view that went with the focus reports no blur: it has the focus no more
    if (focused.current === place) focused.current = null
  }, [])
  /**
   * The hint line names a place: false from the moment a screen of the chart's covers it until a
   * view of the chart reports the focus again (the hint follows the reports, not the asks).
   */
  const [placed, setPlaced] = useState(true)

  /** A top bar button takes the focus (a menu closed, or Menu asked for the top bar). */
  const [topFocus, setTopFocus] = useState<{ item: TopItem; n: number }>({
    item: 'layout',
    n: 0,
  })
  const focusTop = useCallback(
    (item: TopItem) => {
      stopAsk()
      setTopFocus((f) => ({ item, n: f.n + 1 }))
    },
    [stopAsk],
  )
  /**
   * The pane notice went while its Reload had the focus, or Up or Back from the top bar or the
   * chart tools, or the pane menu closed: the active pane (or the entered one) takes it back.
   */
  const [paneFocus, setPaneFocus] = useState(0)
  const paneFocusBack = useCallback(() => {
    stopAsk()
    setPaneFocus((n) => n + 1)
  }, [stopAsk])
  /** Back from the top bar over a page that cannot be shown: Reload takes the focus. */
  const [reloadFocus, setReloadFocus] = useState(0)
  const [spot, setSpot] = useState<Spot>(null)
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** Each pane overlay's view on screen, by pane: the chart tools name the home pane's as Up. */
  const [paneViews, setPaneViews] = useState<Readonly<Record<string, HostInstance>>>({})
  /** The same, as the asks read it at their next look. */
  const paneViewsNow = useRef(new Map<string, HostInstance>())
  const onPaneView = useCallback<PaneViewListener>((pane, view, mounted) => {
    const now = paneViewsNow.current
    if (mounted) now.set(pane, view)
    else if (now.get(pane) === view) {
      now.delete(pane)
      if (focused.current === `pane:${pane}`) focused.current = null
    }
    setPaneViews((v) => {
      if (mounted) return v[pane] === view ? v : { ...v, [pane]: view }
      if (v[pane] !== view) return v
      const { [pane]: _gone, ...rest } = v
      return rest
    })
  }, [])
  const home = useGridStore(homePane)
  const ready = page.phase === 'ready'
  /** The active pane's notice shows: the pane overlays start under it. */
  const notice = usePaneProblem() !== null && ready
  /**
   * Chart sync's line, in the notice's place when no notice shows, and like the notice only over
   * a chart that is shown (fix round 2): never over the loading cover or a page that cannot be
   * shown, where its Sync now would stand between them and the top bar their hints name.
   */
  const syncLine = useSyncLine()
  const lineShown = ready && !notice && syncLine !== null
  /** The line's button on screen, by place: Down from the top bar goes to it first (0.1.1). */
  const [aboveViews, setAboveViews] = useState<Readonly<Partial<Record<Above, HostInstance>>>>({})
  const setAbove = useCallback(
    (place: Above, view: HostInstance | null) => {
      setView(place, view)
      setAboveViews((v) => {
        if (view !== null) return v[place] === view ? v : { ...v, [place]: view }
        if (v[place] === undefined) return v
        const { [place]: _gone, ...rest } = v
        return rest
      })
    },
    [setView],
  )
  const onNoticeReloadView = useCallback(
    (view: HostInstance | null) => setAbove('noticeReload', view),
    [setAbove],
  )
  const onSyncNowView = useCallback(
    (view: HostInstance | null) => setAbove('syncNow', view),
    [setAbove],
  )
  /** The line under the top bar shows a button: the place Down from the top bar goes to first. */
  const above: Above | null =
    notice && aboveViews.noticeReload !== undefined
      ? 'noticeReload'
      : lineShown && aboveViews.syncNow !== undefined
        ? 'syncNow'
        : null
  const aboveRef = useRef(above)
  aboveRef.current = above
  /** The home pane's overlay: Down from the line's button goes there, and Up from the tools. */
  const homeView = home === null ? null : (paneViews[home] ?? null)
  const shown = page.phase === 'loading' || ready
  const shownRef = useRef(shown)
  shownRef.current = shown
  // A TV left on all day: no screensaver over the chart while it is in front (task 10), and only
  // while a chart shows: over a page that cannot be shown the screensaver and sleep may come
  // (final review, task 10 carry).
  useChartKeepAwake(active && shown)

  /** A place's view now: a pane's overlay, or the loading cover while it stands for the panes. */
  const viewOf = useCallback((place: Place): HostInstance | undefined => {
    if (!place.startsWith('pane:')) return views.current.get(place)
    return paneViewsNow.current.get(place.slice('pane:'.length)) ?? views.current.get('cover')
  }, [])
  /** The place holds the focus now; a pane's while the cover stands for it and has it too. */
  const holds = useCallback((place: Place): boolean => {
    const at = focused.current
    if (at === place) return true
    return place.startsWith('pane:') && at === 'cover' && views.current.has('cover')
  }, [])
  /**
   * Asks `place` for the focus, as it is, until it reports it (task 9b). With no focus at it by the
   * bound and no view of the chart focused (and no menu open), the safety net (`net`) asks the
   * active pane's overlay, or Reload over a page that cannot be shown.
   */
  const askFocus = useCallback(
    function ask(place: Place, net = true) {
      asking.current?.stop()
      const run: Asking = { place, held: false, moved: false, stop: () => {} }
      asking.current = run
      run.stop = startFocusAsk({
        ask: () => {
          requestTVFocus(viewOf(place))
        },
        holds: () => holds(place),
        done: () => run.held && run.moved,
        onBound: () => {
          if (asking.current === run) asking.current = null
          if (!net || focused.current !== null || menuRef.current !== null) return
          const home = homePane(useGridStore.getState())
          ask(!shownRef.current ? 'reload' : home !== null ? `pane:${home}` : 'cover', false)
        },
      })
    },
    [viewOf, holds],
  )
  /** A focus report: the place has it; a running ask's place took what it asked for. */
  const reportFocus = useCallback(
    (place: Place) => {
      focused.current = place
      const run = asking.current
      if (run !== null && holds(run.place)) run.held = true
      setPlaced(true)
    },
    [holds],
  )
  /** A blur report: the place has the focus no more (unless another has reported it since). */
  const reportBlur = useCallback((place: Place) => {
    if (focused.current === place) focused.current = null
  }, [])
  // A key of the remote after the asked place had the focus: the remote moves on from there.
  const activeNow = useRef(active)
  activeNow.current = active
  const onAnyKey = useCallback((e: TVRemoteEvent) => {
    if (!activeNow.current || keyOf(e) === null) return
    const run = asking.current
    if (run?.held) run.moved = true
  }, [])
  useTVEventHandler(onAnyKey)
  useEffect(() => stopAsk, [stopAsk])

  /** The pane the remote is inside, as the screen last drew it (the pane menu's pane). */
  const enteredRef = useRef<string | null>(null)
  const onEffect = useCallback(
    (e: Exclude<RemoteEffect, null>) => {
      if (e === 'focusTopBar') focusTop('layout')
      else if (e === 'focusPane') paneFocusBack()
      else if (e === 'askPane') {
        // Down from a top bar button (0.1.1): the line's button while one shows, else the home
        // pane's overlay (the cover while it stands for the panes), which the button names as its
        // native Down, asked as it is (task 9b). From the line's button nothing is asked (it shares
        // the top bar's mode): its own native Down, the home pane's overlay, moves the focus.
        if (!focused.current?.startsWith('top:')) return
        const home = homePane(useGridStore.getState())
        askFocus(aboveRef.current ?? (home === null ? 'cover' : `pane:${home}`))
      } else if (e === 'openMenu') {
        const pane = enteredRef.current
        if (pane !== null) {
          setMenu({ kind: 'pane', pane, start: 'root', from: 'pane', n: ++opened.current })
        }
      }
      // 'leaveApp' is Android's own Back.
    },
    [focusTop, paneFocusBack, askFocus],
  )
  // With the chart not shown (its message and Reload) there is no pane: Back leaves the app. While
  // a menu is open (or closing) the keys are the menu's.
  const remote = useRemote({ enabled: active && shown && menu === null, post: page.post, onEffect })
  const mode = remote.state.mode
  const entered = mode.kind === 'pane' ? mode.pane : null
  enteredRef.current = entered
  // The pane the remote is in is gone (a new page, a layout without it): the grid again.
  const order = useGridStore((s) => s.order)
  const { leavePane } = remote
  useEffect(() => {
    if (entered !== null && (page.phase !== 'ready' || !order.includes(entered))) leavePane()
  }, [entered, order, page.phase, leavePane])
  // A pane menu whose pane or page is gone closes.
  const menuPane = menu?.kind === 'pane' ? menu.pane : null
  useEffect(() => {
    if (menuPane !== null && (!ready || !order.includes(menuPane))) {
      setMenu(null)
      setMenuHint(null)
    }
  }, [menuPane, order, ready])
  // A closing pane menu whose place never reported the focus goes anyway.
  const closing = menu?.kind === 'pane' && menu.closing === true
  useEffect(() => {
    if (!closing) return
    const timer = setTimeout(
      () => setMenu((m) => (m?.kind === 'pane' && m.closing ? null : m)),
      MENU_CLOSE_WAIT_MS,
    )
    return () => clearTimeout(timer)
  }, [closing])

  useEffect(() => (sync ? sync.chartMounted() : undefined), [sync])

  // ── the screens over the chart: the symbol search (task 9b), the watchlist (Milestone 3) ──
  /** A screen is over the chart, opened from here; null otherwise. */
  const awayFrom = useRef<AwayFrom | null>(null)
  /** When a screen was last asked for, until the chart leaves the front for it (C6). */
  const awayAsked = useRef(Number.NEGATIVE_INFINITY)
  const openAway = useCallback(
    (href: Href, from: AwayFrom) => {
      const now = Date.now()
      if (now - awayAsked.current < SEARCH_OPEN_GUARD_MS) return
      awayAsked.current = now
      awayFrom.current = from
      router.push(href)
    },
    [router],
  )
  // A screen in front: the next press opens one again once the chart is back. While a screen the
  // chart opened covers it, no place of the chart has the focus, and the hint names none until one
  // reports it again (task 9b).
  useEffect(() => {
    if (active) return
    awayAsked.current = Number.NEGATIVE_INFINITY
    if (awayFrom.current === null) return
    stopAsk()
    focused.current = null
    setPlaced(false)
  }, [active, stopAsk])
  /** The bottom row's buttons that open a screen, left to right (ruling M3-R1). */
  const opens = useMemo<readonly OpenButton[]>(
    () => [
      {
        item: 'watchlist',
        testID: 'tool-watchlist',
        label: CHART_COPY.watchlist,
        onPress: () => openAway(watchlistHref, 'watchlist'),
      },
      {
        item: 'optionChain',
        testID: 'tool-optionchain',
        label: CHART_COPY.optionChain,
        // the active pane's instrument as the chart knows it now (none before the chart is ready)
        onPress: () => {
          const s = useGridStore.getState()
          const id = targetPane(s)
          const p = id === null ? undefined : s.panes[id]
          const inst = p === undefined ? null : { exchange: p.exchange, symbol: p.symbol }
          openAway(optionChainHref(inst), 'optionChain')
        },
      },
    ],
    [openAway],
  )
  // A symbol picked in the search or on the watchlist: into its pane (the active one when it names
  // none) once the chart is in front and ready.
  const pick = useGridStore((s) => s.pick)
  const post = page.post
  const markTvChange = page.markTvChange
  useEffect(() => {
    if (pick === null || !active || !ready) return
    const s = useGridStore.getState()
    s.setPick(null)
    awayFrom.current = null
    const pane = pick.pane !== null && s.order.includes(pick.pane) ? pick.pane : targetPane(s)
    if (pane === null) return
    const { inst } = pick
    const shows = (p: { symbol: string; exchange: string }) =>
      p.symbol === inst.symbol && p.exchange === inst.exchange
    if (homePane(s) !== pane) {
      s.ask(pane)
      post({ op: 'focus', pane })
    }
    // the symbol the pane shows already: it opens, and that is no change (task 10, C9)
    const already = s.panes[pane] !== undefined && shows(s.panes[pane])
    if (!already) post({ op: 'symbol', pane, inst })
    if (!already) whenShown(pane, shows, markTvChange, REFUSED_COPY.symbol)
    // the grid as it was, the focus on that pane (ruling M2-R22), asked as it is (task 9b: not
    // the button the screen was opened from, which Android would put back)
    leavePane()
    askFocus(`pane:${pane}`)
  }, [pick, active, ready, post, markTvChange, leavePane, askFocus])
  // Back from a screen with no pick: the focus where it was opened from, asked as it is (task 9b).
  // The row's buttons are there while a chart shows; over a page that cannot be shown, Reload. A
  // pick that waits for the chart (not ready yet) asks its pane, or the cover standing for it.
  const wasActive = useRef(active)
  useEffect(() => {
    const was = wasActive.current
    wasActive.current = active
    if (was || !active) return
    const from = awayFrom.current
    awayFrom.current = null
    if (from === null) return
    const s = useGridStore.getState()
    const paneAsk = (pane: string | null): Place => (pane === null ? 'cover' : `pane:${pane}`)
    if (s.pick !== null) {
      const p = s.pick.pane
      askFocus(paneAsk(p !== null && s.order.includes(p) ? p : targetPane(s)))
    } else if (from === 'symbol' || from === 'settings') askFocus(`top:${from}`)
    else if (from === 'pane') askFocus(paneAsk(enteredRef.current ?? homePane(s)))
    else askFocus(shownRef.current ? `tool:${from}` : 'reload')
  }, [active, askFocus])
  const said = useGridStore((s) => s.said)

  // A page that cannot be shown: Back from the top bar returns to Reload; from Reload it is the
  // app's, as from the chart.
  useEffect(() => {
    if (shown || !active) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (spotRef.current === 'failedReload') return false
      stopAsk()
      setReloadFocus((n) => n + 1)
      return true
    })
    return () => sub.remove()
  }, [shown, active, stopAsk])

  // Reload takes the focus only for a problem that came on the pane already active: not one the
  // remote moved onto (the page's `active` and the pane's notice arrive together then).
  const activeId = useGridStore((s) => s.active)
  const seen = useRef<{ active: string | null; notice: boolean }>({ active: null, notice: false })
  const movedOnto =
    notice &&
    !seen.current.notice &&
    seen.current.active !== null &&
    seen.current.active !== activeId
  useEffect(() => {
    seen.current = { active: activeId, notice }
  })

  const props = useMemo<GridDomProps>(() => ({ scheme }), [scheme])
  const controls = useMemo<GridControls>(
    () => ({
      post: page.post,
      reload: page.reload,
      redraw: page.redraw,
      ready: page.phase === 'ready',
      markTvChange: page.markTvChange,
      syncNow: page.syncNow,
      webLayout: page.webLayout,
    }),
    [
      page.post,
      page.reload,
      page.redraw,
      page.phase,
      page.markTvChange,
      page.syncNow,
      page.webLayout,
    ],
  )
  const openLayout = useCallback(() => setMenu({ kind: 'layout' }), [])
  const closeLayout = useCallback(() => {
    setMenu(null)
    focusTop('layout')
  }, [focusTop])
  // Two steps (fix round 1): the place the menu was opened from is made again as the preferred
  // view while the menu stays, so the focus moves from the menu to it; the menu goes when that
  // place reports the focus (`outside`). A pane the remote is no longer inside cannot take it so:
  // the menu goes at once and the active pane's overlay takes the focus.
  const closePaneMenu = useCallback(() => {
    const m = menuRef.current
    if (m?.kind !== 'pane' || m.closing) return
    setMenuHint(null)
    if (m.from === 'pane' && enteredRef.current !== m.pane) {
      setMenu(null)
      paneFocusBack()
      return
    }
    setMenu({ ...m, closing: true })
    if (m.from === 'pane') paneFocusBack()
    else focusTop(m.from)
  }, [paneFocusBack, focusTop])
  const onArea = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setHost((h) => (h?.width === width && h.height === height ? h : { width, height }))
  }, [])

  /**
   * A focus report from outside the menus counts: none is open, or a closing pane menu's focus
   * has arrived where it sent it (then the menu goes). While a menu is open, the focus is the
   * menu's: a report from outside is Android's for a moment (a view the menu took away while it
   * had the focus), and changes nothing.
   */
  const outside = useCallback((): boolean => {
    const m = menuRef.current
    if (m === null) return true
    if (m.kind !== 'pane' || m.closing !== true) return false
    menuRef.current = null
    setMenu(null)
    return true
  }, [])
  // Where the focus went: the remote's mode, and the spot the hint line names. Every report is
  // kept, menu or not, for the focus asks (task 9b).
  const { topBarFocus, paneFocus: onPaneFocus, toolbarFocus, coverFocus } = remote
  const onTopFocus = useCallback(
    (item: TopItem) => {
      reportFocus(`top:${item}`)
      if (!outside()) return
      setSpot(TOP_OPENS.has(item) ? 'open' : null)
      topBarFocus()
    },
    [reportFocus, outside, topBarFocus],
  )
  const onTopBlur = useCallback((item: TopItem) => reportBlur(`top:${item}`), [reportBlur])
  const onTopView = useCallback(
    (item: TopItem, view: HostInstance | null) => setView(`top:${item}`, view),
    [setView],
  )
  const onPaneFocused = useCallback(
    (pane: string) => {
      reportFocus(`pane:${pane}`)
      if (!outside()) return
      setSpot(null)
      onPaneFocus(pane)
    },
    [reportFocus, outside, onPaneFocus],
  )
  const onPaneBlur = useCallback((pane: string) => reportBlur(`pane:${pane}`), [reportBlur])
  const onToolbarFocus = useCallback(
    (item: ToolItem) => {
      reportFocus(`tool:${item}`)
      if (!outside()) return
      setSpot(TOOL_OPENS.has(item) ? 'open' : null)
      toolbarFocus()
    },
    [reportFocus, outside, toolbarFocus],
  )
  const onToolbarBlur = useCallback((item: ToolItem) => reportBlur(`tool:${item}`), [reportBlur])
  const onOpenView = useCallback(
    (item: ToolOpen, view: HostInstance | null) => setView(`tool:${item}`, view),
    [setView],
  )
  const onCoverFocus = useCallback(() => {
    reportFocus('cover')
    if (!outside()) return
    setSpot('cover')
    coverFocus()
  }, [reportFocus, outside, coverFocus])
  const onCoverBlur = useCallback(() => reportBlur('cover'), [reportBlur])
  const onCoverView = useCallback((view: HostInstance | null) => setView('cover', view), [setView])
  const onReloadView = useCallback(
    (view: HostInstance | null) => setView('reload', view),
    [setView],
  )
  const onAboveFocus = (which: 'reload' | 'syncNow') => () => {
    reportFocus(which === 'reload' ? 'noticeReload' : 'syncNow')
    if (!outside()) return
    setSpot(which)
    topBarFocus()
  }

  const cells = useGridStore((s) => s.cells)
  const maximized = useGridStore((s) => s.maximized)
  const row = rowOf({ cells, maximized }, remote.state.focused ?? home)
  // The focused pane is full screen: maximized in a grid of more than one (a grid of one has no
  // full screen). Back then leaves the pane with it still full screen, and from the grid brings
  // the other panes back, so both hints say so (task 9d, from the owner's TV).
  const full =
    maximized !== null &&
    maximized === (entered ?? remote.state.focused ?? home) &&
    order.length > 1
  const hint = (() => {
    if (menu?.kind === 'pane' && !menu.closing) return menuHint ?? HINT_COPY.menu
    if (menu?.kind === 'layout') return HINT_COPY.menu
    // back from a screen over the chart, until a place reports the focus: no place (task 9b)
    if (!placed) return HINT_COPY.none
    // a page that cannot be shown: Reload, or the top bar over it
    if (!shown) {
      return spot !== 'failedReload' && mode.kind === 'topBar'
        ? HINT_COPY.topBarFailed
        : HINT_COPY.failed
    }
    if (spot === 'cover' || spot === 'reload' || spot === 'syncNow') return HINT_COPY[spot]
    if (mode.kind === 'grid') return gridHint({ ...row, full })
    if (mode.kind === 'pane') return paneHint({ full })
    // the bottom row: OK opens a screen or applies a tool, and Left/Right only while another of
    // its buttons can take the focus (the tools are passed by until the chart is ready)
    if (mode.kind === 'toolbar') {
      return toolHint({ open: spot === 'open', others: opens.length + (ready ? 4 : 0) > 1 })
    }
    // the top bar: a button that opens something (Layout and Settings) says "OK: open", and Down
    // names the line's button while one shows (0.1.1)
    return topBarHint(spot === 'open', above)
  })()

  return (
    <View testID="chart-screen" style={styles.fill}>
      <GridControlsContext.Provider value={controls}>
        <Screen>
          <TopBar
            ready={ready}
            focus={topFocus}
            onFocus={onTopFocus}
            onBlur={onTopBlur}
            onView={onTopView}
            onSymbol={(pane) => openAway(searchHref(pane), 'symbol')}
            onPanel={(pane, start, from) =>
              setMenu({ kind: 'pane', pane, start, from, n: ++opened.current })
            }
            onLayout={openLayout}
            onSettings={() => openAway(settingsHref, 'settings')}
            down={shown ? ((above === null ? null : aboveViews[above]) ?? homeView) : null}
          />
          <View testID="chart-area" style={styles.chart} onLayout={onArea}>
            {shown ? (
              <>
                <DomHost
                  key={page.key}
                  Dom={GridDom}
                  props={props}
                  handlers={page.handlers}
                  outbox={page.outbox}
                  webview={WEBVIEW}
                  testID="chart-dom"
                  onGone={page.onGone}
                />
                {page.phase === 'loading' ? (
                  <View style={[styles.cover, { backgroundColor: c.background }]}>
                    <Text testID="chart-loading" tone="muted">
                      {CHART_COPY.loading}
                    </Text>
                  </View>
                ) : null}
                <PaneOverlay
                  host={host}
                  focusKey={paneFocus}
                  insetTop={notice || lineShown ? PANE_NOTICE_HEIGHT : 0}
                  entered={entered}
                  onEnter={remote.enter}
                  onEnteredPress={() => remote.press('select')}
                  onPaneFocus={onPaneFocused}
                  onPaneBlur={onPaneBlur}
                  onPaneView={onPaneView}
                  onCoverFocus={onCoverFocus}
                  onCoverBlur={onCoverBlur}
                  onCoverView={onCoverView}
                />
                {notice ? (
                  <PaneNotice
                    onLeave={paneFocusBack}
                    onFocus={onAboveFocus('reload')}
                    onBlur={() => reportBlur('noticeReload')}
                    onView={onNoticeReloadView}
                    down={homeView}
                    takeFocus={active && menu === null && mode.kind === 'grid' && !movedOnto}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.failed}>
                <Text testID="chart-failed" accessibilityRole="alert">
                  {page.message ?? TIMEOUT_COPY}
                </Text>
                {/* a pill, as every button is (final review, finding 2); made again to take the focus */}
                <TvButton
                  key={`reload:${reloadFocus}`}
                  ref={onReloadView}
                  testID="chart-reload"
                  label={CHART_COPY.reload}
                  preferred
                  onFocus={() => {
                    reportFocus('reload')
                    setSpot('failedReload')
                  }}
                  onBlur={() => reportBlur('reload')}
                  onPress={page.reload}
                />
              </View>
            )}
            {lineShown ? (
              <SyncNote
                line={syncLine}
                onFocus={onAboveFocus('syncNow')}
                onBlur={() => reportBlur('syncNow')}
                onLeave={paneFocusBack}
                onView={onSyncNowView}
                down={homeView}
              />
            ) : null}
            {menu?.kind === 'layout' ? <LayoutMenu onClose={closeLayout} /> : null}
            {menu?.kind === 'pane' ? (
              <PaneMenu
                key={menu.n}
                pane={menu.pane}
                start={menu.start}
                closing={menu.closing === true}
                onClose={closePaneMenu}
                onHint={setMenuHint}
                onSearch={(pane) => openAway(searchHref(pane), 'pane')}
              />
            ) : null}
            {said === null ? null : <Refused key={said.n} line={said.line} n={said.n} />}
          </View>
          {shown ? (
            <ChartToolbar
              opens={opens}
              onFocus={onToolbarFocus}
              onBlur={onToolbarBlur}
              onOpenView={onOpenView}
              up={homeView}
            />
          ) : null}
          <Text
            testID="chart-hint"
            variant="caption"
            tone="muted"
            numberOfLines={1}
            style={styles.hint}
          >
            {hint}
          </Text>
        </Screen>
      </GridControlsContext.Provider>
    </View>
  )
}

/**
 * A change the page refused (task 9b, C5): one line over the chart's bottom edge for REFUSED_MS,
 * never focusable, so the remote is never sent to it.
 */
function Refused({ line, n }: { line: string; n: number }) {
  const { c } = useTheme()
  useEffect(() => {
    const t = setTimeout(() => {
      const s = useGridStore.getState()
      if (s.said?.n === n) s.say(null)
    }, REFUSED_MS)
    return () => clearTimeout(t)
  }, [n])
  return (
    <View
      testID="chart-refused"
      accessibilityRole="alert"
      pointerEvents="none"
      style={[styles.refused, { backgroundColor: c.card, borderColor: c.border }]}
    >
      <Text variant="caption" numberOfLines={1}>
        {line}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  refused: {
    position: 'absolute',
    left: spacing.md,
    bottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 8,
    borderWidth: 1,
  },
  chart: { flex: 1 },
  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  // one caption line, as tall with no words (back from a screen, task 9b): the chart never moves
  hint: { marginTop: spacing.xs, height: HINT_LINE, lineHeight: HINT_LINE },
})
