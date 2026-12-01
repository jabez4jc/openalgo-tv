// What chart sync has to say, only when it applies (task 9a, ruling M2-R18): one line across the
// top of the chart, under the top bar and inside the safe area, in the pane notice's place: never
// stacked with a pane's notice (the screen leaves it out while one shows), and over the chart's
// top edge as the notice is, so the chart never changes size as either comes or goes (fix round 1:
// a line in the layout's flow resized the WebView and its cells each time). While it shows, the
// pane overlays start under it (ChartScreen), so Down from Sync now reaches the pane. As the notice,
// it shows only over a chart that is ready (fix round 2): never over the loading cover or a page
// that cannot be shown.
// - An empty web setup: "Open the chart on OpenAlgo web once to bring its setup here".
// - A setup the TV could not fetch, or one that changed on the web: its sentence and Sync now.
//   "Could not fetch" is a read of this run that gave no answer: while an app open's first read is
//   still out nothing has failed, and nothing is said, whether a copy from before is in use
//   (`synced` with no `asOf`, fix round 1) or none is yet (`waiting` not `failed`, fix round 2).
// - A sentence only the trader can act on elsewhere (no Charts on this device, an app too old):
//   the sentence alone.
// - Over the web's own layout, when it has more panes than the grid shows: how many show.
// Sync now going while it has the focus (the setup came, a pane's notice took the line's place)
// hands the focus back through `onLeave`, so the remote is never left without one.
import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { useChartSync, useChartSyncState } from '~/core/chartsync/contract'
import { log } from '~/core/log/logger'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { CHART_COPY, syncNote } from './copy'
import { useGridStore } from './gridStore'
import { PANE_NOTICE_HEIGHT } from './PaneNotice'

/** What the line says: chart sync's sentence and whether Sync now helps, and the panes shown. */
export type SyncLine = {
  note: { line: string; syncNow: boolean } | null
  capped: { shown: number; onWeb: number } | null
}

/** The line chart sync has now, or null when it has nothing to say (and nothing shows). */
export function useSyncLine(): SyncLine | null {
  const state = useChartSyncState()
  const tvLayout = useGridStore((s) => s.tvLayout)
  const note = syncNote(state?.status ?? null)
  const report = state?.report
  // Only over the web's own layout: a layout the TV picked shows what it shows.
  const capped =
    tvLayout === 'web' &&
    report !== undefined &&
    report.panesShown > 0 &&
    report.panesOnWeb > report.panesShown
      ? { shown: report.panesShown, onWeb: report.panesOnWeb }
      : null
  return note === null && capped === null ? null : { note, capped }
}

export function SyncNote({
  line,
  onFocus,
  onLeave,
}: {
  line: SyncLine
  onFocus?: () => void
  onLeave?: () => void
}) {
  const { c } = useTheme()
  const { note, capped } = line
  return (
    <View
      testID="chart-sync-line"
      style={[styles.line, { backgroundColor: c.card, borderColor: c.border }]}
    >
      {note === null ? null : (
        <Text testID="chart-sync-text" variant="caption" numberOfLines={1} style={styles.text}>
          {note.line}
        </Text>
      )}
      {capped === null ? null : (
        <Text
          testID="chart-capped-line"
          variant="caption"
          tone="muted"
          numberOfLines={1}
          style={styles.text}
        >
          {CHART_COPY.capped(capped.shown, capped.onWeb)}
        </Text>
      )}
      {note?.syncNow ? <SyncNow onFocus={onFocus} onLeave={onLeave} /> : null}
    </View>
  )
}

function SyncNow({ onFocus, onLeave }: { onFocus?: () => void; onLeave?: () => void }) {
  const sync = useChartSync()
  const focused = useRef(false)
  const leave = useRef(onLeave)
  leave.current = onLeave
  useEffect(
    () => () => {
      if (focused.current) leave.current?.()
    },
    [],
  )
  return (
    <Focusable
      testID="chart-sync-now"
      grow={false}
      onFocus={() => {
        focused.current = true
        onFocus?.()
      }}
      onBlur={() => {
        focused.current = false
      }}
      onPress={() => {
        sync?.syncNow().catch((e: unknown) => log.warn('chart', 'Sync now failed', e))
      }}
      style={styles.button}
    >
      <Text variant="caption">{CHART_COPY.syncNow}</Text>
    </Focusable>
  )
}

const styles = StyleSheet.create({
  line: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: PANE_NOTICE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.md,
    borderBottomWidth: 1,
  },
  text: { flexShrink: 1 },
  button: { paddingHorizontal: spacing.md, paddingVertical: 1, borderRadius: 6 },
})
