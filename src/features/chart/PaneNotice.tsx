// The active pane's problem (task 7b, rulings M2-R8 and M2-R11): one line across the top of the
// chart, under the top bar and inside the safe area, with the reason and Reload. The page hides
// the widget's own toasts and status rows, whose buttons sit in the WebView where the remote never
// goes, and says each pane's status instead (`pane` events); this is where the trader sees it.
// - One notice at a time, for the active pane only: a second problem on that pane replaces the
//   first, and another pane's shows once that pane is active.
// - Reload takes the focus when the notice comes, but only when `takeFocus` says it may as the
//   notice comes (task 8: the chart in front, no menu open, the focus on a pane's overlay or
//   nowhere): never from the top bar, a menu, the chart tools or the inside of a pane. It asks the
//   page to load that pane again (`grid.redraw` with its id). The notice goes when the pane is ready
//   again; if Reload still had the focus then, `onLeave` hands it back (the screen remakes the active
//   pane's overlay). `onFocus` tells the screen's remote the focus is above the chart.
// - It covers one line of the chart at most: PANE_NOTICE_HEIGHT. While it shows, the pane overlays
//   start under it (ChartScreen), so Down from Reload reaches the pane (fix round 1).
// - 0.1.1 (from the review of the top bar's Down): Reload names `down`, the active pane's overlay,
//   as its native Down, so Down goes to the pane whose problem this is, never the pane under the
//   button (which the focus would make active, taking the notice away). `onView` hands Reload's view
//   to the screen: the top bar names it as its Down while the notice shows, so the remote reaches it.
// - Reload is a real pill (TvButton, compact to fit the line), as the sync line's Sync now is, so
//   it reads as a button at rest, whether or not it has the focus (M2 final review, finding 2).
import { useEffect, useRef, useState } from 'react'
import { type HostInstance, StyleSheet, View } from 'react-native'
import type { PaneInfo } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { nativeTag } from '~/ui/tv/nativeTag'
import { TvButton } from '~/ui/tv/TvButton'
import { useGridControls } from './controls'
import { CHART_COPY, paneProblem } from './copy'
import { activePane, useGridStore } from './gridStore'

/** The notice's height in dp: one line of text and the Reload button with its focus ring. */
export const PANE_NOTICE_HEIGHT = 32

/** The active pane's problem as its notice says it, or null when it has none. */
export function usePaneProblem(): { pane: PaneInfo; line: string } | null {
  const pane = useGridStore(activePane)
  const line = pane === null ? null : paneProblem(pane)
  return pane === null || line === null ? null : { pane, line }
}

export function PaneNotice({
  onLeave,
  onFocus,
  onBlur,
  onView,
  down = null,
  takeFocus = true,
}: {
  onLeave?: () => void
  onFocus?: () => void
  /** Reload lost the focus (task 9b: the screen's focus asks keep each report with its blur). */
  onBlur?: () => void
  /** Reload's view on screen, and null as it goes (a stable callback). */
  onView?: (view: HostInstance | null) => void
  /** The view Down from Reload goes to (the active pane's overlay); null: the nearest. */
  down?: HostInstance | null
  /** Reload may take the focus as the notice comes. */
  takeFocus?: boolean
}) {
  const problem = usePaneProblem()
  if (problem === null) return null
  return (
    <Notice
      pane={problem.pane.id}
      line={problem.line}
      onLeave={onLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onView={onView}
      down={down}
      takeFocus={takeFocus}
    />
  )
}

function Notice({
  pane,
  line,
  onLeave,
  onFocus,
  onBlur,
  onView,
  down,
  takeFocus,
}: {
  pane: string
  line: string
  onLeave?: () => void
  onFocus?: () => void
  onBlur?: () => void
  onView?: (view: HostInstance | null) => void
  down: HostInstance | null
  takeFocus: boolean
}) {
  const controls = useGridControls()
  const { c } = useTheme()
  // Decided as the notice comes: a later change never pulls the focus to it.
  const [preferred] = useState(takeFocus)
  // Reload has the focus: when the notice goes, the focus must go somewhere the remote sees.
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
    <View
      testID="pane-notice"
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: c.card, borderColor: c.border }]}
    >
      <Text testID="pane-notice-text" variant="caption" numberOfLines={1} style={styles.text}>
        {line}
      </Text>
      <TvButton
        ref={onView}
        testID="pane-notice-reload"
        label={CHART_COPY.reload}
        compact
        preferred={preferred}
        nextFocusDown={nativeTag(down)}
        onFocus={() => {
          focused.current = true
          onFocus?.()
        }}
        onBlur={() => {
          focused.current = false
          onBlur?.()
        }}
        onPress={() => controls?.redraw(pane)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  notice: {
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
  text: { flex: 1 },
})
