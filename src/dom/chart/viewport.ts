// The view a pane opens on (task 7c fix round 1): OpenAlgo web's, not the library's. The web opens
// on the latest 120 bars with a 4-bar pad, and a bar is at most 14 px wide when there are fewer
// (frontend/src/lib/trading/terminal.ts: VISIBLE_BARS, RIGHT_PAD_BARS, applyDefaultViewport).
// The library's `navigation.defaultVisibleBars` would give the same window over 120 bars or more,
// but not the 14 px cap, and a web setting (`navigation.defaultVisibleBars` 0, "all") that rides
// in with a synced pane replaces it: the 1,075 bars of a widened first load then fit one screen.
// So the page sets the view itself, once for each symbol and interval a pane opens.
import type { Chart } from 'openalgo-charts'

export const VISIBLE_BARS = 120
export const RIGHT_PAD_BARS = 4
export const MAX_DEFAULT_SPACING = 14

/** The chart's view as the web opens it. */
export function applyDefaultView(chart: Chart): void {
  const count = chart.primaryBars().length
  if (count > VISIBLE_BARS) {
    const to = count - 1 + RIGHT_PAD_BARS
    chart.setVisibleLogicalRange({ from: to - VISIBLE_BARS, to })
  } else if (count > 0 && chart.timeScale.barSpacing > MAX_DEFAULT_SPACING) {
    chart.timeScale.setBarSpacing(MAX_DEFAULT_SPACING)
  }
}

/**
 * Remembers what each pane's chart has opened on, so the default view is set once for a symbol
 * and interval and a refresh, a page of older history or a zoom after it leave the view alone.
 * A chart the grid builds again is a new key.
 */
export function createViewKeeper() {
  const opened = new WeakMap<object, string>()
  return (chart: Chart, key: string): void => {
    if (opened.get(chart) === key) return
    opened.set(chart, key)
    applyDefaultView(chart)
  }
}
