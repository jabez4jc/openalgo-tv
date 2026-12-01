// The chart tools (ruling M2-R17, owner 2026-12-01: "zoom in, zoom out, reset chart view, remove
// the grids should be there"): one row under the chart, inside the safe area and above the hint
// line, in plain words. The remote's arrows inside a pane stay as shortcuts; these are the visible
// way (ruling M2-R16).
// - Zoom in, Zoom out and Reset view act on the active pane (the highlighted one; the only one in
//   1 x 1): `zoom` about its right edge, `fit` back to the web's first view. The active pane as
//   native knows it (gridStore `homePane`): the one the focus came from, even before the page's
//   `active` answer arrives (fix round 1), else the page's, else the first.
// - Grid lines says what the chart shows and switches every pane's lines at once; the choice is
//   kept on the TV for the profile (ruling M2-R12) and every later page is built with it.
// - Until the chart is ready the tools do nothing, as the Layout menu, and they look it: dimmed,
//   and the focus engine passes them by (task 9a).
// - The row is one focus guide across the chart's width. Down from any bottom-row pane enters it
//   at Zoom in (its destination); Down, Left and Right keep the focus in the row (Left and Right
//   move along it). Up is not trapped: every tool names the view of the pane the focus came from
//   (`up`, the screen's) as its native Up, so Android's focus engine takes it straight back there
//   on the key down (fix round 1: a trap kept the focus search inside the row, and the remote's
//   own Up never came, so Up did nothing on the TV). Back hands it back too (the screen's remote).
// - Each tool is a TvButton: a pill that reads as a button before it has the focus (fix round 1).
import { useState } from 'react'
import { type HostInstance, StyleSheet, TVFocusGuideView } from 'react-native'
import { useServices } from '~/core/services/services'
import type { GridCommand } from '~/dom/bridge/protocol'
import { spacing } from '~/ui/tokens'
import { nativeTag } from '~/ui/tv/nativeTag'
import { TvButton } from '~/ui/tv/TvButton'
import { useGridControls } from './controls'
import { TOOL_COPY } from './copy'
import { saveGridLines } from './gridLines'
import { gridLinesOn, targetPane, useGridStore } from './gridStore'

/** The row's height in dp: one line of body text in a button with its focus ring. */
export const TOOLBAR_HEIGHT = 44

export function ChartToolbar({
  onFocus,
  up = null,
}: {
  onFocus?: () => void
  /** The view of the pane the focus came from (its overlay), where Up goes; null: the nearest. */
  up?: HostInstance | null
}) {
  const controls = useGridControls()
  const { storage } = useServices()
  const pane = useGridStore(targetPane)
  const lines = useGridStore(gridLinesOn)
  const [first, setFirst] = useState<HostInstance | null>(null)

  const forPane = (c: (pane: string) => GridCommand) => {
    if (controls === null || !controls.ready || pane === null) return
    controls.post(c(pane))
  }
  const toggleLines = () => {
    if (controls === null || !controls.ready) return
    const next = !lines
    useGridStore.getState().setGridLines(next)
    void saveGridLines(storage, next)
    controls.post({ op: 'gridLines', on: next })
  }

  const upTag = nativeTag(up)
  const off = controls === null || !controls.ready

  return (
    <TVFocusGuideView
      testID="chart-toolbar"
      destinations={first === null ? undefined : [first]}
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={styles.row}
    >
      <TvButton
        ref={setFirst}
        testID="chart-tool-zoom-in"
        disabled={off}
        label={TOOL_COPY.zoomIn}
        nextFocusUp={upTag}
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: 1 }))}
      />
      <TvButton
        testID="chart-tool-zoom-out"
        disabled={off}
        label={TOOL_COPY.zoomOut}
        nextFocusUp={upTag}
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: -1 }))}
      />
      <TvButton
        testID="chart-tool-reset"
        disabled={off}
        label={TOOL_COPY.reset}
        nextFocusUp={upTag}
        onFocus={onFocus}
        onPress={() => forPane((id) => ({ op: 'fit', pane: id }))}
      />
      <TvButton
        testID="chart-tool-grid"
        disabled={off}
        label={TOOL_COPY.gridLines(lines)}
        nextFocusUp={upTag}
        onFocus={onFocus}
        onPress={toggleLines}
      />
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
})
