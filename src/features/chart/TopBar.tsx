// The chart's top bar (TV design 5.3), 44 dp: the active pane as `NIFTY · 5m · Candles`, where the
// chart setup comes from (chart sync's line, and under it, for a web layout larger than the grid's
// cap, how many of its charts show), then Layout and Settings. Up from a top-row pane reaches it.
// Search (task 9) joins it between Layout and Settings; nothing is shown before it can be
// selected.
import { StyleSheet, View } from 'react-native'
import { useChartSyncState } from '~/core/chartsync/contract'
import { Text } from '~/ui/Text'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { CHART_COPY, paneLine, syncLine } from './copy'
import { activePane, useGridStore } from './gridStore'

/** The top bar's height, in dp (Global Constraints). */
export const TOP_BAR_HEIGHT = 44

export function TopBar({
  onLayout,
  onSettings,
  focusKey = 0,
  onFocus,
}: {
  onLayout: () => void
  onSettings: () => void
  /**
   * A new key makes Layout again as the preferred view, so it takes the focus: the Layout menu
   * closed, or the remote's Menu key asked for the top bar (task 8).
   */
  focusKey?: number
  /** An item of the top bar took the focus. */
  onFocus?: () => void
}) {
  const pane = useGridStore(activePane)
  const catalog = useGridStore((s) => s.catalog)
  const tvLayout = useGridStore((s) => s.tvLayout)
  const sync = useChartSyncState()
  const report = sync?.report
  // Only over the web's own layout: a layout the TV picked shows what it shows.
  const capped =
    tvLayout === 'web' &&
    report !== undefined &&
    report.panesShown > 0 &&
    report.panesOnWeb > report.panesShown
  return (
    <View testID="chart-top-bar" style={styles.bar}>
      <Text testID="chart-pane-line" numberOfLines={1} style={styles.pane}>
        {pane ? paneLine(pane, catalog) : ''}
      </Text>
      <View style={styles.notes}>
        <Text testID="chart-sync-line" variant="caption" tone="muted" numberOfLines={1}>
          {syncLine(sync?.status ?? null) ?? ''}
        </Text>
        {capped ? (
          <Text testID="chart-capped-line" variant="caption" tone="muted" numberOfLines={1}>
            {CHART_COPY.capped(report.panesShown, report.panesOnWeb)}
          </Text>
        ) : null}
      </View>
      <Focusable
        key={`layout:${focusKey}`}
        testID="top-layout"
        preferred={focusKey > 0}
        onFocus={onFocus}
        onPress={onLayout}
      >
        <Text style={styles.item}>{CHART_COPY.layout}</Text>
      </Focusable>
      <Focusable testID="top-settings" onFocus={onFocus} onPress={onSettings}>
        <Text style={styles.item}>{CHART_COPY.settings}</Text>
      </Focusable>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { height: TOP_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pane: { fontWeight: '600', flexShrink: 0, maxWidth: '40%' },
  notes: { flex: 1, justifyContent: 'center' },
  item: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
})
