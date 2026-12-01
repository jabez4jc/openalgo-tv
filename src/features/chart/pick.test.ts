// A symbol picked on another screen for the chart (Milestone 3, task 4; TV design 5.3, "Where a
// picked symbol opens"): the watchlist hands its pick to the chart the way the symbol search does,
// through the grid store's pick, for the active pane (no pane named).
import { EMPTY_GRID, useGridStore } from './gridStore'
import * as chart from './index'
import { pickForChart } from './pick'

beforeEach(() => useGridStore.setState({ ...EMPTY_GRID, pick: null }))

test('pickForChart sets the grid store pick for the active pane', () => {
  pickForChart({ exchange: 'NSE', symbol: 'RELIANCE' })
  expect(useGridStore.getState().pick).toEqual({
    inst: { exchange: 'NSE', symbol: 'RELIANCE' },
    pane: null,
  })
})

test("the chart feature's index exports pickForChart and nothing else", () => {
  expect(Object.keys(chart)).toEqual(['pickForChart'])
  expect(chart.pickForChart).toBe(pickForChart)
})
