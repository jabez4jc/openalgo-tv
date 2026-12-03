// The chart tools (ruling M2-R17, owner 2026-12-01: "zoom in, zoom out, reset chart view, remove
// the grids should be there"): one row under the chart, inside the safe area and above the hint
// line, in plain words. The remote's arrows inside a pane stay as shortcuts; these are the visible
// way (ruling M2-R16).
// - Zoom in, Zoom out and Reset view act on the active pane (the highlighted one; the only one in
//   1 x 1): `zoom` about its right edge, `fit` back to the web's first view. The active pane as
//   native knows it (gridStore `homePane`): the one the focus came from, even before the page's
//   `active` answer arrives (fix round 1), else the page's, else the first.
// - Grid lines says what the chart shows and switches every pane's lines at once; the choice is
//   kept on the TV for the profile (ruling M2-R12) and every later page is built with it. With no
//   choice it says the web's lines as the page's ready gives them, which every pane a layout makes
//   then draws too, and plain "Grid lines" until then (0.1.1, from the owner's TV: it said On while
//   the chart loaded, then Off, while the panes a layout made drew lines).
// - Until the chart is ready the tools do nothing, as the Layout menu, and they look it: dimmed,
//   and the focus engine passes them by (task 9a).
// - The row is one focus guide across the chart's width. Down from any bottom-row pane enters it
//   at its first button, Watchlist (its destination; Milestone 3, task 5, design 5.0: the most used
//   first); Down, Left and Right keep the focus in the row (Left and Right move along it). Up is not
//   trapped: every button names the view of the pane the focus came from (`up`, the screen's) as
//   its native Up, so Android's focus engine takes it straight back there on the key down (fix
//   round 1: a trap kept the focus search inside the row, and the remote's own Up never came, so Up
//   did nothing on the TV). Back hands it back too (the screen's remote).
// - Each tool is a TvButton: a pill that reads as a button before it has the focus (fix round 1).
//
// Milestone 3 (ruling M3-R1, "Bottom row, left"; task 5): the row starts with the buttons that open
// a screen over the chart, `opens`, left to right, before Zoom in: Watchlist now, Option chain
// beside it from task 8. The screen gives each its words and what OK does. They work while the
// chart loads, as the top bar's Layout and Settings do: a pick made there waits for the chart
// (ChartScreen).
// Task 9b (the owner's TV): back from its screen with no pick, the focus is asked of the button it
// left from as it is (`onOpenView` hands the screen each one's view), never by making it again: a
// button made again while the chart came back took a focus Android cleared as it put the chart
// back, and took away the view Android would have put back. `onBlur` names a button that lost the
// focus, for the screen's asks.
import { useMemo, useState } from 'react'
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

/** The screens the row opens over the chart (ruling M3-R1): the watchlist, and task 8's chain. */
export type ToolOpen = 'watchlist' | 'optionChain'

/** The row's buttons: those that open a screen, then the chart tools. */
export type ToolItem = ToolOpen | 'zoomIn' | 'zoomOut' | 'reset' | 'gridLines'

/** A button at the row's left that opens a screen over the chart. */
export type OpenButton = { item: ToolOpen; testID: string; label: string; onPress: () => void }

const NO_OPENS: readonly OpenButton[] = []

export function ChartToolbar({
  opens = NO_OPENS,
  onFocus,
  onBlur,
  onOpenView,
  up = null,
}: {
  /** The buttons that open a screen, left to right, before the tools. */
  opens?: readonly OpenButton[]
  /** A button of the row took the focus. */
  onFocus?: (item: ToolItem) => void
  /** A button of the row lost the focus. */
  onBlur?: (item: ToolItem) => void
  /** An open button's view came (or went: null), for the screen's focus asks. */
  onOpenView?: (item: ToolOpen, view: HostInstance | null) => void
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
    // nothing to switch while no state is known (a page ready always says one)
    if (controls === null || !controls.ready || lines === null) return
    const next = !lines
    useGridStore.getState().setGridLines(next)
    void saveGridLines(storage, next)
    controls.post({ op: 'gridLines', on: next })
  }

  const upTag = nativeTag(up)
  const off = controls === null || !controls.ready

  // Down enters the row at its first button: the first that opens a screen, else Zoom in. The same
  // array while that button is the same, so Android is sent its destination only when it changes.
  const firstOpen = opens[0]?.item ?? null
  const destinations = useMemo(() => (first === null ? undefined : [first]), [first])
  /** Each open button's ref, stable while the buttons are: the first is the row's destination. */
  const openRefs = useMemo(
    () =>
      new Map(
        opens.map((o) => [
          o.item,
          (view: HostInstance | null) => {
            if (o.item === firstOpen) setFirst(view)
            onOpenView?.(o.item, view)
          },
        ]),
      ),
    [opens, firstOpen, onOpenView],
  )
  const blur = (item: ToolItem) => () => onBlur?.(item)
  return (
    <TVFocusGuideView
      testID="chart-toolbar"
      destinations={destinations}
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={styles.row}
    >
      {opens.map((o) => (
        <TvButton
          key={o.item}
          ref={openRefs.get(o.item)}
          testID={o.testID}
          label={o.label}
          nextFocusUp={upTag}
          onFocus={() => onFocus?.(o.item)}
          onBlur={blur(o.item)}
          onPress={o.onPress}
        />
      ))}
      <TvButton
        ref={firstOpen === null ? setFirst : undefined}
        testID="chart-tool-zoom-in"
        disabled={off}
        label={TOOL_COPY.zoomIn}
        nextFocusUp={upTag}
        onFocus={() => onFocus?.('zoomIn')}
        onBlur={blur('zoomIn')}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: 1 }))}
      />
      <TvButton
        testID="chart-tool-zoom-out"
        disabled={off}
        label={TOOL_COPY.zoomOut}
        nextFocusUp={upTag}
        onFocus={() => onFocus?.('zoomOut')}
        onBlur={blur('zoomOut')}
        onPress={() => forPane((id) => ({ op: 'zoom', pane: id, dir: -1 }))}
      />
      <TvButton
        testID="chart-tool-reset"
        disabled={off}
        label={TOOL_COPY.reset}
        nextFocusUp={upTag}
        onFocus={() => onFocus?.('reset')}
        onBlur={blur('reset')}
        onPress={() => forPane((id) => ({ op: 'fit', pane: id }))}
      />
      <TvButton
        testID="chart-tool-grid"
        disabled={off}
        label={TOOL_COPY.gridLines(lines)}
        nextFocusUp={upTag}
        onFocus={() => onFocus?.('gridLines')}
        onBlur={blur('gridLines')}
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
