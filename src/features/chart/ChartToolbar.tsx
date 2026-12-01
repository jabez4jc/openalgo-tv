// The chart tools (ruling M2-R17, owner 2026-12-01: "zoom in, zoom out, reset chart view, remove
// the grids should be there"): one row under the chart, inside the safe area and above the hint
// line, in plain words. The remote's arrows inside a pane stay as shortcuts; these are the visible
// way (ruling M2-R16).
// - Zoom in, Zoom out and Reset view act on the active pane (the highlighted one; the only one in
//   1 x 1): `zoom` about its right edge, `fit` back to the web's first view.
// - Grid lines says what the chart shows and switches every pane's lines at once; the choice is
//   kept on the TV for the profile (ruling M2-R12) and every later page is built with it.
// - Until the chart is ready the tools do nothing, as the Layout menu.
// - The row is one focus guide across the chart's width. Down from any bottom-row pane enters it
//   at Zoom in (its destination); the focus stays in the row (Left and Right move along it), and
//   Up or Back hand it back to the pane it came from (the screen's remote).
import { useState } from 'react'
import { type HostInstance, StyleSheet, TVFocusGuideView } from 'react-native'
import { useServices } from '~/core/services/services'
import type { GridCommand } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { useGridControls } from './controls'
import { TOOL_COPY } from './copy'
import { saveGridLines } from './gridLines'
import { activePane, gridLinesOn, useGridStore } from './gridStore'

/** The row's height in dp: one line of body text in a button with its focus ring. */
export const TOOLBAR_HEIGHT = 44

export function ChartToolbar({ onFocus }: { onFocus?: () => void }) {
  const controls = useGridControls()
  const { storage } = useServices()
  const pane = useGridStore(activePane)
  const lines = useGridStore(gridLinesOn)
  const [first, setFirst] = useState<HostInstance | null>(null)

  const forPane = (c: (pane: string) => GridCommand) => {
    if (controls === null || !controls.ready || pane === null) return
    controls.post(c(pane.id))
  }
  const toggleLines = () => {
    if (controls === null || !controls.ready) return
    const next = !lines
    useGridStore.getState().setGridLines(next)
    void saveGridLines(storage, next)
    controls.post({ op: 'gridLines', on: next })
  }

  return (
    <TVFocusGuideView
      testID="chart-toolbar"
      destinations={first === null ? undefined : [first]}
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={styles.row}
    >
      <Focusable
        ref={setFirst}
        testID="chart-tool-zoom-in"
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: 1 }))}
        style={styles.tool}
      >
        <Text>{TOOL_COPY.zoomIn}</Text>
      </Focusable>
      <Focusable
        testID="chart-tool-zoom-out"
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: -1 }))}
        style={styles.tool}
      >
        <Text>{TOOL_COPY.zoomOut}</Text>
      </Focusable>
      <Focusable
        testID="chart-tool-reset"
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'fit', pane: id }))}
        style={styles.tool}
      >
        <Text>{TOOL_COPY.reset}</Text>
      </Focusable>
      <Focusable
        testID="chart-tool-grid"
        onFocus={onFocus}
        onPress={toggleLines}
        style={styles.tool}
      >
        <Text>{TOOL_COPY.gridLines(lines)}</Text>
      </Focusable>
    </TVFocusGuideView>
  )
}

const styles = StyleSheet.create({
  row: {
    height: TOOLBAR_HEIGHT,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  tool: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
})
