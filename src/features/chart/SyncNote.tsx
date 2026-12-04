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
// Task 9b (from task 9a's review): Sync now is a real pill (TvButton, compact to fit the line), so
// it reads as a button at rest, as the top bar's do. The line stays an overlay over the chart's top
// edge rather than a reserved row: a reserved 32 dp would take that height from the chart on a
// 540 dp screen at all times for a line that shows rarely, while the overlay costs nothing when it
// is gone and the pane overlays start under it while it shows.
// Task 10 (ruling M2-R12): the TV keeps its changes across app opens; when the web's setup is
// newer than the one they were made over, the line says "Chart setup changed on OpenAlgo web.
// Select Sync now to see it." with Sync now, which lets the TV's changes go (the page's `syncNow`,
// tvDesk.ts) and builds the chart over the web's setup.
// 0.1.1 (from the review of the top bar's Down): Sync now names `down`, the active pane's overlay,
// as its native Down, so Down never makes the pane under the button active. `onView` hands its view
// to the screen: the top bar names it as its Down while it shows, so the remote reaches it.
import { useEffect, useRef } from 'react'
import { type HostInstance, StyleSheet, View } from 'react-native'
import { useChartSyncState } from '~/core/chartsync/contract'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { nativeTag } from '~/ui/tv/nativeTag'
import { TvButton } from '~/ui/tv/TvButton'
import { useGridControls } from './controls'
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
  onBlur,
  onLeave,
  onView,
  down = null,
}: {
  line: SyncLine
  onFocus?: () => void
  /** Sync now lost the focus (task 9b: the screen's focus asks keep each report with its blur). */
  onBlur?: () => void
  onLeave?: () => void
  /** Sync now's view on screen, and null as it goes (a stable callback). */
  onView?: (view: HostInstance | null) => void
  /** The view Down from Sync now goes to (the active pane's overlay); null: the nearest. */
  down?: HostInstance | null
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
      {note?.syncNow ? (
        <SyncNow onFocus={onFocus} onBlur={onBlur} onLeave={onLeave} onView={onView} down={down} />
      ) : null}
    </View>
  )
}

function SyncNow({
  onFocus,
  onBlur,
  onLeave,
  onView,
  down,
}: {
  onFocus?: () => void
  onBlur?: () => void
  onLeave?: () => void
  onView?: (view: HostInstance | null) => void
  down: HostInstance | null
}) {
  const controls = useGridControls()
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
    <TvButton
      ref={onView}
      testID="chart-sync-now"
      label={CHART_COPY.syncNow}
      compact
      nextFocusDown={nativeTag(down)}
      onFocus={() => {
        focused.current = true
        onFocus?.()
      }}
      onBlur={() => {
        focused.current = false
        onBlur?.()
      }}
      onPress={() => {
        void controls?.syncNow()
      }}
    />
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
    paddingRight: spacing.sm,
    borderBottomWidth: 1,
  },
  text: { flexShrink: 1 },
})
