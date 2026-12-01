// The chart, the signed-in TV's landing screen (TV design 5.3, 6): the top bar (44 dp) over the
// grid page, inside the TV safe area. The page runs in one WebView (DomHost) fed over the bridge
// (useGridPage, useGridGateway); transparent overlays over it, one on each cell the page reports,
// hold the focus, since the WebView never takes it. While the page loads, a cover hides it; a page
// that cannot be shown gives its message and Reload, which has the focus. The active pane's problem
// (a load that failed, candles that may be behind, none at all) is one line over the chart's top
// edge with Reload (PaneNotice, task 7b), in place of the widget's own toasts. The top bar's Layout
// opens the Layout menu over the chart. The screen holds chart sync's chartMounted while it is
// mounted, so a newer revision a late fetch finds is held while the TV's changes are on screen.
import { useRouter } from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useState } from 'react'
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native'
import { useChartSync } from '~/core/chartsync/contract'
import { DomHost } from '~/dom/bridge/DomHost'
import type { GridDomProps } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { type GridControls, GridControlsContext } from './controls'
import { CHART_COPY, TIMEOUT_COPY } from './copy'
import { GridDom } from './entry'
import { LayoutMenu } from './LayoutMenu'
import { PANE_NOTICE_HEIGHT, PaneNotice, usePaneProblem } from './PaneNotice'
import { PaneOverlay } from './PaneOverlay'
import { TopBar } from './TopBar'
import { useGridPage } from './useGridPage'

// The wrapper gives the WebView no size without a style, and a new object each render would render
// the page again (DomHost): one constant.
const WEBVIEW = { style: { flex: 1 }, containerStyle: { flex: 1 } }

export function ChartScreen(): JSX.Element {
  const router = useRouter()
  const sync = useChartSync()
  const { scheme, c } = useTheme()
  const page = useGridPage()
  /** The chart area's size in dp, which the page's cells are scaled to. */
  const [host, setHost] = useState<{ width: number; height: number } | null>(null)
  const [menu, setMenu] = useState(false)
  /** The Layout menu closed: Layout takes the focus back. */
  const [layoutFocus, setLayoutFocus] = useState(false)
  /** The pane notice went while its Reload had the focus: the active pane takes it back. */
  const [paneFocus, setPaneFocus] = useState(0)
  const paneFocusBack = useCallback(() => setPaneFocus((n) => n + 1), [])
  /** The active pane's notice shows: the pane overlays start under it. */
  const notice = usePaneProblem() !== null && page.phase === 'ready'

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
  const openMenu = useCallback(() => {
    setLayoutFocus(false)
    setMenu(true)
  }, [])
  const closeMenu = useCallback(() => {
    setMenu(false)
    setLayoutFocus(true)
  }, [])
  const onArea = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setHost((h) => (h?.width === width && h.height === height ? h : { width, height }))
  }, [])
  const shown = page.phase === 'loading' || page.phase === 'ready'

  return (
    <View testID="chart-screen" style={styles.fill}>
      <GridControlsContext.Provider value={controls}>
        <Screen>
          <TopBar
            onLayout={openMenu}
            layoutFocus={layoutFocus}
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
                />
                {notice ? <PaneNotice onLeave={paneFocusBack} /> : null}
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
})
