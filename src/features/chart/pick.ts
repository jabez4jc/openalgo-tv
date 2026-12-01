// A symbol picked on another screen for the chart (Milestone 3, task 4; TV design 5.3, "Where a
// picked symbol opens"): the watchlist's OK hands its symbol to the chart the way the symbol search
// does, through the grid store's pick, for the active pane (no pane named). The chart puts it into
// that pane once it is in front and ready (ChartScreen).
import type { Inst } from '~/dom/bridge/protocol'
import { useGridStore } from './gridStore'

/** Picks `inst` for the chart's active pane. */
export function pickForChart(inst: Inst): void {
  useGridStore.getState().setPick(inst, null)
}
