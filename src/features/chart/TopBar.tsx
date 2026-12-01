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
// - The symbol never gives up width (task 9b fix round 1): a cut there could make two contracts
//   look the same. Nor does Indicators, a fixed word (task 10, C5). In a full row (a monthly
//   BANKNIFTY option is about 302 dp) the chart type gives up width instead, its words ending in an
//   ellipsis: the chart shows its type and the pane menu names it. Measured in Roboto, the longest
//   option and any chart type the library has leave Indicators, Layout and Settings whole on the
//   screen (screen.test.tsx).
// - `focus` makes one button the preferred view again (a new `n`), so it takes the focus: the
//   Layout menu or a pane menu panel closed, or the remote's Menu key asked for the top bar. The
//   flag is decided as the button is made (TvButton, fix round 1): a value button dimmed while the
//   chart is built again and enabled at ready never takes the focus back out of the chart.
// - `onFocus` names the button that took the focus, so the hint line is true for it (Milestone 3,
//   task 5): the value buttons change what the pane shows, Layout and Settings open something.
import { StyleSheet, View } from 'react-native'
import { spacing } from '~/ui/tokens'
import { TvButton } from '~/ui/tv/TvButton'
import { CHART_COPY, symbolLabel, TOP_COPY } from './copy'
import { targetPane, useGridStore } from './gridStore'

/** The top bar's height, in dp (Global Constraints). */
export const TOP_BAR_HEIGHT = 44

/** The top bar's buttons, left to right. */
export type TopItem = 'symbol' | 'interval' | 'chartType' | 'indicators' | 'layout' | 'settings'

/** The pane menu panels the top bar's buttons open. */
export type TopPanel = 'interval' | 'chartType' | 'indicators'

export function TopBar({
  ready,
  focus = { item: 'layout', n: 0 },
  onFocus,
  onSymbol,
  onPanel,
  onLayout,
  onSettings,
}: {
  /** The chart is ready: the value buttons can act. */
  ready: boolean
  /** The button that takes the focus, made again for each new `n` (0: none). */
  focus?: { item: TopItem; n: number }
  /** A button of the top bar took the focus. */
  onFocus?: (item: TopItem) => void
  /** The symbol, for this pane. */
  onSymbol: (pane: string) => void
  /** The interval, chart type or Indicators, for this pane, opened at that panel. */
  onPanel: (pane: string, panel: TopPanel, from: TopItem) => void
  onLayout: () => void
  onSettings: () => void
}) {
  const id = useGridStore(targetPane)
  const pane = useGridStore((s) => (id === null ? null : (s.panes[id] ?? null)))
  const chartType = useGridStore((s) =>
    pane === null
      ? null
      : (s.catalog?.chartTypes.find((t) => t.id === pane.chartType)?.name ?? pane.chartType),
  )
  const off = !ready || pane === null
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
        preferred={preferred('symbol')}
        testID="topbar-symbol"
        label={pane === null ? TOP_COPY.symbol : symbolLabel(pane.symbol)}
        disabled={off}
        onFocus={() => onFocus?.('symbol')}
        onPress={() => {
          if (!off && id !== null) onSymbol(id)
        }}
      />
      <TvButton
        key={key('interval')}
        preferred={preferred('interval')}
        testID="topbar-interval"
        label={pane === null ? TOP_COPY.interval : pane.interval}
        disabled={off}
        onFocus={() => onFocus?.('interval')}
        onPress={panel('interval', 'interval')}
      />
      <TvButton
        key={key('chartType')}
        preferred={preferred('chartType')}
        testID="topbar-charttype"
        label={chartType ?? TOP_COPY.chartType}
        disabled={off}
        shrink
        onFocus={() => onFocus?.('chartType')}
        onPress={panel('chartType', 'chartType')}
      />
      <TvButton
        key={key('indicators')}
        preferred={preferred('indicators')}
        testID="topbar-indicators"
        label={TOP_COPY.indicators}
        disabled={off}
        onFocus={() => onFocus?.('indicators')}
        onPress={panel('indicators', 'indicators')}
      />
      <View style={styles.space} />
      <TvButton
        key={key('layout')}
        preferred={preferred('layout')}
        testID="top-layout"
        label={CHART_COPY.layout}
        onFocus={() => onFocus?.('layout')}
        onPress={onLayout}
      />
      <TvButton
        key={key('settings')}
        preferred={preferred('settings')}
        testID="top-settings"
        label={CHART_COPY.settings}
        onFocus={() => onFocus?.('settings')}
        onPress={onSettings}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { height: TOP_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  space: { flex: 1, minWidth: spacing.sm },
})
