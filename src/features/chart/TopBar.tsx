// The chart's top bar (TV design 5.3, ruling M2-R18), 44 dp: /trading's controls for the active
// pane, each a button showing what the pane shows now, then Layout and Settings at the right:
// `[NIFTY29DEC26FUT] [15m] [Candles] [Indicators] ... [Layout] [Settings]`. The symbol goes to the
// symbol search for that pane; the interval, the chart type and Indicators open the pane menu's own
// panels for it (ChartScreen). The pane is the one the focus was last on (gridStore `targetPane`),
// so the bar follows the remote before the page's `active` answer comes. Chart sync is no longer
// said here: only when it applies, one line under the bar (SyncNote).
// - While the chart loads or cannot be shown, the value buttons are dimmed and the focus engine
//   passes them by (they could change nothing); Layout and Settings work all the time.
// - Every button is a TvButton pill (task 8 fix round 1). An option or a future names its
//   underlying, strike and side (or FUT), then its expiry (symbolLabel, task 9b; compact since
//   task 10, `2 Dec`), so no two contracts look the same; any other symbol ends in an ellipsis
//   past SYMBOL_CHARS.
// - In a full row the symbol gives up width first, its words ending in an ellipsis; no other button
//   ever does (Milestone 3, task 9b, from the owner's TV: beside NATURALGAS 325 CE 23 Dec the chart
//   type read "Can...", although Roboto's widths said the row fit, so the TV's words are wider). The
//   pane menu's title names the contract whole. Until task 9b the symbol kept its width and the
//   chart type gave it up (task 9b fix round 1, task 10, C5). Measured in Roboto, and with words a
//   tenth wider, the longest options and any chart type the library has leave every other button
//   whole on the screen (screen.test.tsx).
// - `focus` makes one button the preferred view again (a new `n`), so it takes the focus: the
//   Layout menu or a pane menu panel closed, or the remote's Menu key asked for the top bar. The
//   flag is decided as the button is made (TvButton, fix round 1): a value button dimmed while the
//   chart is built again and enabled at ready never takes the focus back out of the chart.
// - `onFocus` names the button that took the focus, so the hint line is true for it (Milestone 3,
//   task 5): the value buttons change what the pane shows, Layout and Settings open something.
//   `onBlur` names the one that lost it, and `onView` hands each button's view to the screen, which
//   asks it for the focus as it is when the chart comes back (task 9b).
// - Down from any button goes to the active pane, as Back does (0.1.1, from the owner's TV: with
//   the bottom-left pane active, Down from Indicators took the focus to the top-right pane under it,
//   made it active, and the next top bar action acted on it). Every button names `down`, the home
//   pane's overlay (the one Back returns to), as its native Down, so Android's focus engine takes
//   the focus straight there on the key down, as the chart tools name it as their Up. While the
//   line under the bar shows a button (the notice's Reload, Sync now), `down` is that button, so the
//   remote reaches it (ChartScreen). With no overlay yet (the cover while the chart loads) Down is
//   the focus engine's nearest, the cover.
import { useMemo } from 'react'
import { type HostInstance, StyleSheet, View } from 'react-native'
import { spacing } from '~/ui/tokens'
import { nativeTag } from '~/ui/tv/nativeTag'
import { TvButton } from '~/ui/tv/TvButton'
import { CHART_COPY, symbolLabel, TOP_COPY } from './copy'
import { targetPane, useGridStore } from './gridStore'

/** The top bar's height, in dp (Global Constraints). */
export const TOP_BAR_HEIGHT = 44

/** The top bar's buttons, left to right. */
export type TopItem = 'symbol' | 'interval' | 'chartType' | 'indicators' | 'layout' | 'settings'

const ITEMS: readonly TopItem[] = [
  'symbol',
  'interval',
  'chartType',
  'indicators',
  'layout',
  'settings',
]

/** The pane menu panels the top bar's buttons open. */
export type TopPanel = 'interval' | 'chartType' | 'indicators'

export function TopBar({
  ready,
  focus = { item: 'layout', n: 0 },
  onFocus,
  onBlur,
  onView,
  onSymbol,
  onPanel,
  onLayout,
  onSettings,
  down = null,
}: {
  /** The chart is ready: the value buttons can act. */
  ready: boolean
  /** The button that takes the focus, made again for each new `n` (0: none). */
  focus?: { item: TopItem; n: number }
  /** A button of the top bar took the focus. */
  onFocus?: (item: TopItem) => void
  /** A button of the top bar lost the focus. */
  onBlur?: (item: TopItem) => void
  /** A button's view came (or went: null), for the screen's focus asks. */
  onView?: (item: TopItem, view: HostInstance | null) => void
  /** The symbol, for this pane. */
  onSymbol: (pane: string) => void
  /** The interval, chart type or Indicators, for this pane, opened at that panel. */
  onPanel: (pane: string, panel: TopPanel, from: TopItem) => void
  onLayout: () => void
  onSettings: () => void
  /** Where Down goes: the active pane's overlay, or the line's button; null: the nearest. */
  down?: HostInstance | null
}) {
  const id = useGridStore(targetPane)
  const pane = useGridStore((s) => (id === null ? null : (s.panes[id] ?? null)))
  const chartType = useGridStore((s) =>
    pane === null
      ? null
      : (s.catalog?.chartTypes.find((t) => t.id === pane.chartType)?.name ?? pane.chartType),
  )
  const off = !ready || pane === null
  /** Each button's view to the screen, one stable ref each. */
  const refs = useMemo(
    () =>
      Object.fromEntries(
        ITEMS.map((item) => [item, (view: HostInstance | null) => onView?.(item, view)]),
      ) as Record<TopItem, (view: HostInstance | null) => void>,
    [onView],
  )
  const blur = (item: TopItem) => () => onBlur?.(item)
  const downTag = nativeTag(down)
  /** Each button is made again, preferred, when the focus is asked for it. */
  const key = (item: TopItem) => `${item}:${focus.item === item ? focus.n : 0}`
  const preferred = (item: TopItem) => focus.n > 0 && focus.item === item
  const panel = (p: TopPanel, from: TopItem) => () => {
    if (!off && id !== null) onPanel(id, p, from)
  }
  return (
    <View testID="chart-top-bar" style={styles.bar}>
      <TvButton
        key={key('symbol')}
        ref={refs.symbol}
        preferred={preferred('symbol')}
        nextFocusDown={downTag}
        testID="topbar-symbol"
        label={pane === null ? TOP_COPY.symbol : symbolLabel(pane.symbol)}
        disabled={off}
        shrink
        onFocus={() => onFocus?.('symbol')}
        onBlur={blur('symbol')}
        onPress={() => {
          if (!off && id !== null) onSymbol(id)
        }}
      />
      <TvButton
        key={key('interval')}
        ref={refs.interval}
        preferred={preferred('interval')}
        nextFocusDown={downTag}
        testID="topbar-interval"
        label={pane === null ? TOP_COPY.interval : pane.interval}
        disabled={off}
        onFocus={() => onFocus?.('interval')}
        onBlur={blur('interval')}
        onPress={panel('interval', 'interval')}
      />
      <TvButton
        key={key('chartType')}
        ref={refs.chartType}
        preferred={preferred('chartType')}
        nextFocusDown={downTag}
        testID="topbar-charttype"
        label={chartType ?? TOP_COPY.chartType}
        disabled={off}
        onFocus={() => onFocus?.('chartType')}
        onBlur={blur('chartType')}
        onPress={panel('chartType', 'chartType')}
      />
      <TvButton
        key={key('indicators')}
        ref={refs.indicators}
        preferred={preferred('indicators')}
        nextFocusDown={downTag}
        testID="topbar-indicators"
        label={TOP_COPY.indicators}
        disabled={off}
        onFocus={() => onFocus?.('indicators')}
        onBlur={blur('indicators')}
        onPress={panel('indicators', 'indicators')}
      />
      <View style={styles.space} />
      <TvButton
        key={key('layout')}
        ref={refs.layout}
        preferred={preferred('layout')}
        nextFocusDown={downTag}
        testID="top-layout"
        label={CHART_COPY.layout}
        onFocus={() => onFocus?.('layout')}
        onBlur={blur('layout')}
        onPress={onLayout}
      />
      <TvButton
        key={key('settings')}
        ref={refs.settings}
        preferred={preferred('settings')}
        nextFocusDown={downTag}
        testID="top-settings"
        label={CHART_COPY.settings}
        onFocus={() => onFocus?.('settings')}
        onBlur={blur('settings')}
        onPress={onSettings}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { height: TOP_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  space: { flex: 1, minWidth: spacing.sm },
})
