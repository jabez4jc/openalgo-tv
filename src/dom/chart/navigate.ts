// The remote inside a pane (TV design 6.2; Global Constraints "Remote steps"): native sends pan,
// zoom and fit for one pane, and the page moves that pane's window with pure range functions.
// - Pan moves the window by 20% of its span, at least one bar.
// - Zoom shows 1.25 times fewer (in) or more (out) bars about the window's right edge, between 20
//   bars and the most a pane holds.
// - A window whose left edge comes within 10 bars of the first bar asks the pane's data controller
//   for one older page, one request per pane at a time: the chart's own lazy load runs on its
//   pointer gestures only, never on a window set from outside.
// - Fit is the pane's first view, the web's (viewport.ts resetView), not the library's reset,
//   which fits every bar under a synced `navigation.defaultVisibleBars` of 0.
import type { Chart, DataLoadingController, LogicalRange } from 'openalgo-charts'
import { resetView } from './viewport'

export const PAN_FRACTION = 0.2
export const ZOOM_FACTOR = 1.25
export const MIN_SPAN = 20
/** The most bars a pane holds (gridOptions LOADING.maxBars). */
export const MAX_SPAN = 10_000
export const HISTORY_EDGE = 10

/** The window moved by `fraction` of its span (at least one bar): -1 back in time, 1 forward. */
export function panRange(r: LogicalRange, dir: -1 | 1, fraction = PAN_FRACTION): LogicalRange {
  const step = Math.max(1, fraction * (r.to - r.from)) * dir
  return { from: r.from + step, to: r.to + step }
}

/** The window with its right edge kept and `factor` times fewer (1, in) or more (-1, out) bars. */
export function zoomRange(
  r: LogicalRange,
  dir: -1 | 1,
  o: { factor?: number; minSpan?: number; maxSpan?: number } = {},
): LogicalRange {
  const factor = o.factor ?? ZOOM_FACTOR
  const min = o.minSpan ?? MIN_SPAN
  const max = o.maxSpan ?? MAX_SPAN
  const span = r.to - r.from
  const next = Math.min(max, Math.max(min, dir === 1 ? span / factor : span * factor))
  return { from: r.to - next, to: r.to }
}

/** The window's left edge is within HISTORY_EDGE bars of the first bar, or past it. */
export const needsOlder = (r: LogicalRange): boolean => r.from < HISTORY_EDGE

/** A pane as the remote moves it: its chart and its data controller. */
export type NavPane = {
  id: string
  chart: Pick<Chart, 'getVisibleLogicalRange' | 'setVisibleLogicalRange'> &
    Parameters<typeof resetView>[0]
  controller: Pick<DataLoadingController, 'loadMore' | 'getState'> | null | undefined
}

export type Navigator = {
  pan(p: NavPane, dir: -1 | 1): void
  zoom(p: NavPane, dir: -1 | 1): void
  fit(p: NavPane): void
}

/**
 * The page's remote. `olderFailed` hears an older page that failed, with the pane and the
 * library's reason, once for each page asked for.
 */
export function createNavigator(o: { olderFailed(pane: string, reason: string): void }): Navigator {
  // The controllers with an older page in flight: one request per pane at a time.
  const paging = new WeakSet<object>()

  function older(p: NavPane) {
    const c = p.controller
    if (c === null || c === undefined || paging.has(c)) return
    paging.add(c)
    c.loadMore()
      .then(
        () => {
          const s = c.getState()
          if (s.historyStatus === 'error') {
            o.olderFailed(p.id, s.historyError?.message ?? 'no reason given')
          }
        },
        (e: unknown) => o.olderFailed(p.id, e instanceof Error ? e.message : String(e)),
      )
      .finally(() => paging.delete(c))
  }

  function show(p: NavPane, next: LogicalRange) {
    p.chart.setVisibleLogicalRange(next)
    if (needsOlder(next)) older(p)
  }

  return {
    pan: (p, dir) => show(p, panRange(p.chart.getVisibleLogicalRange(), dir)),
    zoom: (p, dir) => show(p, zoomRange(p.chart.getVisibleLogicalRange(), dir)),
    fit: (p) => resetView(p.chart),
  }
}
