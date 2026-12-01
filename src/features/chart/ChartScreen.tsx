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
import { useRouter } from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useState } from 'react'
import { type HostInstance, type LayoutChangeEvent, StyleSheet, View } from 'react-native'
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
import { CHART_COPY, HINT_COPY, TIMEOUT_COPY } from './copy'
import { GridDom } from './entry'
import { homePane, useGridStore } from './gridStore'
import { LayoutMenu } from './LayoutMenu'
import { PANE_NOTICE_HEIGHT, PaneNotice, usePaneProblem } from './PaneNotice'
import { PaneOverlay, type PaneViewListener } from './PaneOverlay'
import type { RemoteEffect } from './remote'
import { TopBar } from './TopBar'
import { useGridPage } from './useGridPage'
import { useRemote } from './useRemote'

// The wrapper gives the WebView no size without a style, and a new object each render would render
// the page again (DomHost): one constant.
const WEBVIEW = { style: { flex: 1 }, containerStyle: { flex: 1 } }

export function ChartScreen(): JSX.Element {
  const router = useRouter()
  const sync = useChartSync()
  const { scheme, c } = useTheme()
  const page = useGridPage()
  const active = useScreenActive()
  /** The chart area's size in dp, which the page's cells are scaled to. */
  const [host, setHost] = useState<{ width: number; height: number } | null>(null)
  const [menu, setMenu] = useState(false)
  /** The Layout menu closed, or Menu asked for the top bar: Layout takes the focus. */
  const [topFocus, setTopFocus] = useState(0)
  /**
   * The pane notice went while its Reload had the focus, or Up or Back from the top bar or the
   * chart tools: the active pane takes the focus back.
   */
  const [paneFocus, setPaneFocus] = useState(0)
  const paneFocusBack = useCallback(() => setPaneFocus((n) => n + 1), [])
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
  /** The active pane's notice shows: the pane overlays start under it. */
  const notice = usePaneProblem() !== null && page.phase === 'ready'
  const shown = page.phase === 'loading' || page.phase === 'ready'

  const onEffect = useCallback(
    (e: Exclude<RemoteEffect, null>) => {
      if (e === 'focusTopBar') setTopFocus((n) => n + 1)
      else if (e === 'focusPane') paneFocusBack()
      // 'openMenu' is the pane menu's (task 9); 'leaveApp' is Android's own Back.
    },
    [paneFocusBack],
  )
  // With the chart not shown (its message and Reload) there is no pane: Back leaves the app.
  const remote = useRemote({ enabled: active && shown, post: page.post, onEffect })
  const mode = remote.state.mode
  const entered = mode.kind === 'pane' ? mode.pane : null
  // The pane the remote is in is gone (a new page, a layout without it): the grid again.
  const order = useGridStore((s) => s.order)
  const { leavePane } = remote
  useEffect(() => {
    if (entered !== null && (page.phase !== 'ready' || !order.includes(entered))) leavePane()
  }, [entered, order, page.phase, leavePane])

  useEffect(() => (sync ? sync.chartMounted() : undefined), [sync])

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
  const openMenu = useCallback(() => setMenu(true), [])
  const closeMenu = useCallback(() => {
    setMenu(false)
    setTopFocus((n) => n + 1)
  }, [])
  const onArea = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setHost((h) => (h?.width === width && h.height === height ? h : { width, height }))
  }, [])
  const hint = !shown ? HINT_COPY.failed : menu ? HINT_COPY.menu : HINT_COPY[mode.kind]

  return (
    <View testID="chart-screen" style={styles.fill}>
      <GridControlsContext.Provider value={controls}>
        <Screen>
          <TopBar
            onLayout={openMenu}
            focusKey={topFocus}
            onFocus={remote.topBarFocus}
            onSettings={() => router.push('/settings')}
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
                  insetTop={notice ? PANE_NOTICE_HEIGHT : 0}
                  entered={entered}
                  onEnter={remote.enter}
                  onEnteredPress={() => remote.press('select')}
                  onPaneFocus={remote.paneFocus}
                  onPaneView={onPaneView}
                />
                {notice ? (
                  <PaneNotice
                    onLeave={paneFocusBack}
                    onFocus={remote.topBarFocus}
                    takeFocus={active && !menu && mode.kind === 'grid'}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.failed}>
                <Text testID="chart-failed" accessibilityRole="alert">
                  {page.message ?? TIMEOUT_COPY}
                </Text>
                <Focusable testID="chart-reload" preferred onPress={page.reload}>
                  <Text style={styles.button}>{CHART_COPY.reload}</Text>
                </Focusable>
              </View>
            )}
            {menu ? <LayoutMenu onClose={closeMenu} /> : null}
          </View>
          {shown ? (
            <ChartToolbar
              onFocus={remote.toolbarFocus}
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
