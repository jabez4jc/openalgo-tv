// What chart sync has to say, only when it applies (task 9a, ruling M2-R18): one line between the
// top bar and the chart, inside the safe area, never stacked with a pane's notice (the screen
// leaves it out while one shows). The chart is not covered: the line takes its own height.
// - An empty web setup: "Open the chart on OpenAlgo web once to bring its setup here".
// - A setup the TV could not fetch, or one that changed on the web: its sentence and Sync now.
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

/** The line's height in dp: one caption line and a small button with its focus ring. */
export const SYNC_NOTE_HEIGHT = 32

export function SyncNote({ onFocus, onLeave }: { onFocus?: () => void; onLeave?: () => void }) {
  const state = useChartSyncState()
  const tvLayout = useGridStore((s) => s.tvLayout)
  const { c } = useTheme()
  const note = syncNote(state?.status ?? null)
  const report = state?.report
  // Only over the web's own layout: a layout the TV picked shows what it shows.
  const capped =
    tvLayout === 'web' &&
    report !== undefined &&
    report.panesShown > 0 &&
    report.panesOnWeb > report.panesShown
  if (note === null && !capped) return null
  return (
    <View testID="chart-sync-line" style={[styles.line, { borderColor: c.border }]}>
      {note === null ? null : (
        <Text testID="chart-sync-text" variant="caption" numberOfLines={1} style={styles.text}>
          {note.line}
        </Text>
      )}
      {capped ? (
        <Text
          testID="chart-capped-line"
          variant="caption"
          tone="muted"
          numberOfLines={1}
          style={styles.text}
        >
          {CHART_COPY.capped(report.panesShown, report.panesOnWeb)}
        </Text>
      ) : null}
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
    height: SYNC_NOTE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: 1,
  },
  text: { flexShrink: 1 },
  button: { paddingHorizontal: spacing.md, paddingVertical: 1, borderRadius: 6 },
})
