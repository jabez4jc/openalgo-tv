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
// - Chart sync says something only when it applies, in one line between the top bar and the chart
//   (SyncNote); a pane's notice takes its place while it shows.
// - The hint line is true for where the focus is: the loading cover, a pane by its place in the
//   grid, the notice's Reload, Sync now, and a page that cannot be shown (Reload, and the top bar
//   over it, from which Back returns to Reload).
// - Reload takes the focus only when the chart is in front, no menu is open and the focus is on a
//   pane or nowhere, and never because the remote moved onto a pane already in trouble.
import { useRouter } from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  type HostInstance,
  type LayoutChangeEvent,
  StyleSheet,
  View,
} from 'react-native'
import { useChartSync } from '~/core/chartsync/contract'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { DomHost } from '~/dom/bridge/DomHost'
import type { GridDomProps } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { ChartToolbar } from './ChartToolbar'
import { type GridControls, GridControlsContext } from './controls'
import { CHART_COPY, gridHint, HINT_COPY, TIMEOUT_COPY } from './copy'
import { GridDom } from './entry'
import { type GridState, homePane, useGridStore } from './gridStore'
import { LayoutMenu } from './LayoutMenu'
import { PaneMenu, type PanePanel } from './PaneMenu'
import { PANE_NOTICE_HEIGHT, PaneNotice, usePaneProblem } from './PaneNotice'
import { PaneOverlay, type PaneViewListener } from './PaneOverlay'
import type { RemoteEffect } from './remote'
import { SyncNote } from './SyncNote'
import { TopBar, type TopItem } from './TopBar'
import { useGridPage } from './useGridPage'
import { useRemote } from './useRemote'

// The wrapper gives the WebView no size without a style, and a new object each render would render
// the page again (DomHost): one constant.
const WEBVIEW = { style: { flex: 1 }, containerStyle: { flex: 1 } }

/** A menu over the chart: the Layout menu, or the pane menu for a pane, opened from `from`. */
type Menu =
  | { kind: 'layout' }
  | { kind: 'pane'; pane: string; start: PanePanel; from: TopItem | 'pane' }

/** Where the focus is, besides what the remote tracks: the hint line says what each one does. */
type Spot = 'cover' | 'reload' | 'syncNow' | 'failedReload' | null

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
  /** What the pane menu says the keys do where the focus is in it. */
  const [menuHint, setMenuHint] = useState<string | null>(null)
  /** A top bar button takes the focus (a menu closed, or Menu asked for the top bar). */
  const [topFocus, setTopFocus] = useState<{ item: TopItem; n: number }>({
    item: 'layout',
    n: 0,
  })
  const focusTop = useCallback((item: TopItem) => setTopFocus((f) => ({ item, n: f.n + 1 })), [])
  /**
   * The pane notice went while its Reload had the focus, or Up or Back from the top bar or the
   * chart tools, or the pane menu closed: the active pane (or the entered one) takes it back.
   */
  const [paneFocus, setPaneFocus] = useState(0)
  const paneFocusBack = useCallback(() => setPaneFocus((n) => n + 1), [])
  /** Back from the top bar over a page that cannot be shown: Reload takes the focus. */
  const [reloadFocus, setReloadFocus] = useState(0)
  const [spot, setSpot] = useState<Spot>(null)
  const spotRef = useRef(spot)
  spotRef.current = spot
  /** Each pane overlay's view on screen, by pane: the chart tools name the home pane's as Up. */
  const [paneViews, setPaneViews] = useState<Readonly<Record<string, HostInstance>>>({})
  const onPaneView = useCallback<PaneViewListener>(
    (pane, view, mounted) =>
      setPaneViews((v) => {
        if (mounted) return v[pane] === view ? v : { ...v, [pane]: view }
        if (v[pane] !== view) return v
        const { [pane]: _gone, ...rest } = v
        return rest
      }),
    [],
  )
  const home = useGridStore(homePane)
  const ready = page.phase === 'ready'
  /** The active pane's notice shows: the pane overlays start under it. */
  const notice = usePaneProblem() !== null && ready
  const shown = page.phase === 'loading' || ready

  /** The pane the remote is inside, as the screen last drew it (the pane menu's pane). */
  const enteredRef = useRef<string | null>(null)
  const onEffect = useCallback(
    (e: Exclude<RemoteEffect, null>) => {
      if (e === 'focusTopBar') focusTop('layout')
      else if (e === 'focusPane') paneFocusBack()
      else if (e === 'openMenu') {
        const pane = enteredRef.current
        if (pane !== null) setMenu({ kind: 'pane', pane, start: 'root', from: 'pane' })
      }
      // 'leaveApp' is Android's own Back.
    },
    [focusTop, paneFocusBack],
  )
  // With the chart not shown (its message and Reload) there is no pane: Back leaves the app. While
  // a menu is open the keys are the menu's.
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

  useEffect(() => (sync ? sync.chartMounted() : undefined), [sync])

  // A page that cannot be shown: Back from the top bar returns to Reload; from Reload it is the
  // app's, as from the chart.
  useEffect(() => {
    if (shown || !active) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (spotRef.current === 'failedReload') return false
      setReloadFocus((n) => n + 1)
      return true
    })
    return () => sub.remove()
  }, [shown, active])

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
    }),
    [page.post, page.reload, page.redraw, page.phase],
  )
  const openLayout = useCallback(() => setMenu({ kind: 'layout' }), [])
  const closeLayout = useCallback(() => {
    setMenu(null)
    focusTop('layout')
  }, [focusTop])
  const closePaneMenu = useCallback(() => {
    const from = menu?.kind === 'pane' ? menu.from : 'pane'
    setMenu(null)
    setMenuHint(null)
    if (from === 'pane') paneFocusBack()
    else focusTop(from)
  }, [menu, paneFocusBack, focusTop])
  const onArea = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setHost((h) => (h?.width === width && h.height === height ? h : { width, height }))
  }, [])

  // Where the focus went: the remote's mode, and the spot the hint line names.
  const { topBarFocus, paneFocus: onPaneFocus, toolbarFocus, coverFocus } = remote
  const onTopFocus = useCallback(() => {
    setSpot(null)
    topBarFocus()
  }, [topBarFocus])
  const onPaneFocused = useCallback(
    (pane: string) => {
      setSpot(null)
      onPaneFocus(pane)
    },
    [onPaneFocus],
  )
  const onToolbarFocus = useCallback(() => {
    setSpot(null)
    toolbarFocus()
  }, [toolbarFocus])
  const onCoverFocus = useCallback(() => {
    setSpot('cover')
    coverFocus()
  }, [coverFocus])
  const onAboveFocus = (which: 'reload' | 'syncNow') => () => {
    setSpot(which)
    topBarFocus()
  }

  const cells = useGridStore((s) => s.cells)
  const maximized = useGridStore((s) => s.maximized)
  const row = rowOf({ cells, maximized }, remote.state.focused ?? home)
  const hint = (() => {
    if (menu?.kind === 'pane') return menuHint ?? HINT_COPY.menu
    if (menu?.kind === 'layout') return HINT_COPY.menu
    // a page that cannot be shown: Reload, or the top bar over it
    if (!shown) {
      return spot !== 'failedReload' && mode.kind === 'topBar'
        ? HINT_COPY.topBarFailed
        : HINT_COPY.failed
    }
    if (spot === 'cover' || spot === 'reload' || spot === 'syncNow') return HINT_COPY[spot]
    if (mode.kind === 'grid') return gridHint(row)
    return HINT_COPY[mode.kind]
  })()

  return (
    <View testID="chart-screen" style={styles.fill}>
      <GridControlsContext.Provider value={controls}>
        <Screen>
          <TopBar
            ready={ready}
            focus={topFocus}
            onFocus={onTopFocus}
            onSymbol={(pane) => router.push(`/search?pane=${pane}`)}
            onPanel={(pane, start, from) => setMenu({ kind: 'pane', pane, start, from })}
            onLayout={openLayout}
            onSettings={() => router.push('/settings')}
          />
          {notice ? null : <SyncNote onFocus={onAboveFocus('syncNow')} onLeave={paneFocusBack} />}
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
                  insetTop={notice ? PANE_NOTICE_HEIGHT : 0}
                  entered={entered}
                  onEnter={remote.enter}
                  onEnteredPress={() => remote.press('select')}
                  onPaneFocus={onPaneFocused}
                  onPaneView={onPaneView}
                  onCoverFocus={onCoverFocus}
                />
                {notice ? (
                  <PaneNotice
                    onLeave={paneFocusBack}
                    onFocus={onAboveFocus('reload')}
                    takeFocus={active && menu === null && mode.kind === 'grid' && !movedOnto}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.failed}>
                <Text testID="chart-failed" accessibilityRole="alert">
                  {page.message ?? TIMEOUT_COPY}
                </Text>
                <Focusable
                  key={`reload:${reloadFocus}`}
                  testID="chart-reload"
                  preferred
                  onFocus={() => setSpot('failedReload')}
                  onPress={page.reload}
                >
                  <Text style={styles.button}>{CHART_COPY.reload}</Text>
                </Focusable>
              </View>
            )}
            {menu?.kind === 'layout' ? <LayoutMenu onClose={closeLayout} /> : null}
            {menu?.kind === 'pane' ? (
              <PaneMenu
                key={`${menu.pane}:${menu.start}`}
                pane={menu.pane}
                start={menu.start}
                onClose={closePaneMenu}
                onHint={setMenuHint}
              />
            ) : null}
          </View>
          {shown ? (
            <ChartToolbar
              onFocus={onToolbarFocus}
              up={home === null ? null : (paneViews[home] ?? null)}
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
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
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  hint: { marginTop: spacing.xs },
})
