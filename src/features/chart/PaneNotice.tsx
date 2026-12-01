// The active pane's problem (task 7b, rulings M2-R8 and M2-R11): one line across the top of the
// chart, under the top bar and inside the safe area, with the reason and Reload. The page hides
// the widget's own toasts and status rows, whose buttons sit in the WebView where the remote never
// goes, and says each pane's status instead (`pane` events); this is where the trader sees it.
// - One notice at a time, for the active pane only: a second problem on that pane replaces the
//   first, and another pane's shows once that pane is active.
// - Reload takes the focus when the notice comes, and asks the page to load that pane again
//   (`grid.redraw` with its id). The notice goes when the pane is ready again; if Reload still had
//   the focus then, `onLeave` hands it back (the screen remakes the active pane's overlay).
// - It covers one line of the chart at most: PANE_NOTICE_HEIGHT. While it shows, the pane overlays
//   start under it (ChartScreen), so Down from Reload reaches the pane (fix round 1).
import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import type { PaneInfo } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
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

export function PaneNotice({ onLeave }: { onLeave?: () => void }) {
  const problem = usePaneProblem()
  if (problem === null) return null
  return <Notice pane={problem.pane.id} line={problem.line} onLeave={onLeave} />
}

function Notice({ pane, line, onLeave }: { pane: string; line: string; onLeave?: () => void }) {
  const controls = useGridControls()
  const { c } = useTheme()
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
      <Focusable
        testID="pane-notice-reload"
        preferred
        grow={false}
        onFocus={() => {
          focused.current = true
        }}
        onBlur={() => {
          focused.current = false
        }}
        onPress={() => controls?.redraw(pane)}
        style={styles.button}
      >
        <Text variant="caption">{CHART_COPY.reload}</Text>
      </Focusable>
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
    borderBottomWidth: 1,
  },
  text: { flex: 1 },
  button: { paddingHorizontal: spacing.md, paddingVertical: 1, borderRadius: 6 },
})
