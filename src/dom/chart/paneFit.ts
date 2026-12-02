// A study's own pane keeps a readable height in every cell (Milestone 3, task 9c, from the owner's
// TV: GOLD's RSI 14 pane was about 12 CSS px in a 2 x 2 cell, its legend drawn over its band labels
// and its line a flat scribble).
//
// How openalgo-charts 2.7.5 sizes a chart's panes (chart-panes.ts `_paneShares`, `_paneLayout`):
// the panes share the chart's height in proportion to their weights (the price pane 1, a study's
// new pane 0.32, or the weights the web's layout saved, which a restore puts back as they are),
// with no least height; a pane folded to its header strip (`setPaneCollapsed`) takes one legend row
// and 12 px instead, and the bottom pane's share holds the 22 px time axis. A chart's height is its
// container's, so a desk made on a 1080p monitor gives a study a fifth of 206 px in a 2 x 2 cell.
//
// The rule (TV design 5.3): in each cell the price pane keeps at least half the chart's height and
// each study pane at least STUDY_PANE_MIN of plot. Where the web's weights already do that (1 x 1
// at 960 x 540, as a rule), the web's weights stand. Where they do not, the short study panes are
// raised to the minimum and the price pane gives up what it has over half; where even that cannot
// give every study pane the minimum, the study panes farthest from the price pane fold to their
// one-line strip (the study's name and value) until it can; and where even the strips would take
// the price pane under half, the cell shows the price pane alone (`maximizePane`). A larger cell
// opens them again, as the web had them. All of it is the page's own act: no undo step, and the
// snapshot the TV keeps carries the web's weights and folds (`keepWebPanes`), so nothing of a
// cell's size reaches the TV's desk or OpenAlgo web.
import type { Chart, Pane } from 'openalgo-charts'
import type { Widget } from 'openalgo-charts/widget'
import type { JSONValue } from '~/dom/bridge/protocol'

/** The chart's time axis, under its bottom pane: openalgo-charts' default, which the widget keeps. */
export const TIME_AXIS = 22
/** A legend row's top inset in its pane (the chart's `legendOffset.top` default). */
export const LEGEND_TOP = 6
/** The price axis puts a label every 32 px of plot (`round(plot / 32)`, at least two). */
export const LABEL_SLOT = 32
/**
 * The least plot a study pane is given, in CSS px: two of the axis's 32 px label slots, the least
 * that shows two scale labels, which also holds the legend's row (a 6 px inset and an 18 px row)
 * with a label slot under it.
 */
export const STUDY_PANE_MIN = 2 * LABEL_SLOT
/** A folded pane's strip: its legend row and 12 px (chart-panes.ts). */
const STRIP_PAD = 12
/** The chart puts each pane boundary on a device pixel, which can take up to a pixel from a share. */
const ROUNDING = 1

/** A legend row's height for the chart's legend icon size (pane-legend.ts `rowHeight`). */
export function legendRow(iconSize?: number): number {
  const icon =
    typeof iconSize === 'number' && Number.isFinite(iconSize)
      ? Math.max(12, Math.min(28, iconSize))
      : 16
  return Math.max(18, icon + 2)
}

/** The least plot for a study pane whose legend row is `row` tall. */
const studyMin = (row: number) => Math.max(STUDY_PANE_MIN, LEGEND_TOP + row + LABEL_SLOT)

export type PaneShape = { weight: number; collapsed: boolean; price: boolean }
/** Each pane's weight and fold, and whether the cell shows the price pane alone. */
export type PaneFit = { weights: number[]; collapsed: boolean[]; alone: boolean }

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

/**
 * Each pane's share of a chart `height` tall, as openalgo-charts lays them out (before its
 * device-pixel rounding): a folded pane its strip, the open ones the rest by weight, the bottom
 * pane's share with the time axis in it; with a pane maximized, that pane alone.
 */
export function paneShares(
  height: number,
  panes: ReadonlyArray<{ weight: number; collapsed: boolean }>,
  maximized: number | null,
  iconSize?: number,
): number[] {
  if (maximized !== null) return panes.map((_, i) => (i === maximized ? height : 0))
  const bottom = panes.length - 1
  const strips = panes.map((p, i) =>
    p.collapsed ? legendRow(iconSize) + STRIP_PAD + (i === bottom ? TIME_AXIS : 0) : 0,
  )
  const fixed = sum(strips)
  const scale = fixed > height ? height / fixed : 1
  const rest = Math.max(0, height - fixed)
  const total = sum(panes.map((p) => (p.collapsed ? 0 : p.weight)))
  return panes.map((p, i) =>
    p.collapsed ? (strips[i] ?? 0) * scale : total > 0 ? (rest * p.weight) / total : 0,
  )
}

/**
 * The cell's panes by the rule above, for a chart `height` CSS px tall; null when the web's
 * weights and folds already keep it (or there is nothing to fit).
 */
export function fitPanes(
  height: number,
  panes: readonly PaneShape[],
  iconSize?: number,
): PaneFit | null {
  const n = panes.length
  const priceAt = panes.findIndex((p) => p.price)
  if (!(height > 0) || n < 2 || priceAt < 0) return null
  const row = legendRow(iconSize)
  const bottom = n - 1
  const axis = (i: number) => (i === bottom ? TIME_AXIS : 0)
  const strip = (i: number) => row + STRIP_PAD + axis(i)
  const need = (i: number) => studyMin(row) + axis(i) + ROUNDING
  const half = height / 2
  const isStudy = (i: number) => i !== priceAt

  // the web's, as the chart would lay it out here
  const webFolded = panes.map((p, i) => isStudy(i) && p.collapsed)
  const web = paneShares(
    height,
    panes.map((p, i) => ({ weight: p.weight, collapsed: webFolded[i] ?? false })),
    null,
    iconSize,
  )
  const keeps = panes.every((_, i) =>
    isStudy(i) ? webFolded[i] || (web[i] ?? 0) >= need(i) : (web[i] ?? 0) >= half,
  )
  if (keeps) return null

  // fold the study panes farthest from the price pane (the lower of two as far) until the open
  // ones can each have their minimum beside a price pane of half the chart
  const folded = [...webFolded]
  const open = () => panes.flatMap((_, i) => (isStudy(i) && !folded[i] ? [i] : []))
  const strips = () => sum(panes.map((_, i) => (folded[i] ? strip(i) : 0)))
  const byDistance = open().sort((a, b) => Math.abs(b - priceAt) - Math.abs(a - priceAt) || b - a)
  while (sum(open().map(need)) > height - half - strips()) {
    const next = byDistance.shift()
    if (next === undefined) break
    folded[next] = true
  }
  if (strips() > height - half) {
    // even one line each leaves the price pane under half: the price pane alone
    return { weights: panes.map((p) => p.weight), collapsed: webFolded, alone: true }
  }

  // each open study its web share or its minimum, the price pane the rest, and the studies over
  // their minimum give back what the price pane lacks of half
  const avail = height - strips()
  const total = sum(panes.map((p, i) => (folded[i] ? 0 : p.weight)))
  const studies = open()
  const heights = new Map(
    studies.map((i) => [i, Math.max(need(i), (avail * (panes[i]?.weight ?? 0)) / total)]),
  )
  const priceShare = () => avail - sum([...heights.values()])
  const lack = half - priceShare()
  if (lack > 0) {
    const over = sum(studies.map((i) => (heights.get(i) ?? 0) - need(i)))
    const k = over > 0 ? Math.min(1, lack / over) : 0
    for (const i of studies) {
      const h = heights.get(i) ?? 0
      heights.set(i, h - (h - need(i)) * k)
    }
  }
  return {
    weights: panes.map((p, i) =>
      i === priceAt
        ? Math.max(1, priceShare())
        : folded[i]
          ? p.weight
          : (heights.get(i) ?? p.weight),
    ),
    collapsed: folded,
    alone: false,
  }
}

/** A pane's weight and fold. */
export type PaneState = { weight: number; collapsed: boolean }

type Track = { web: PaneState; set: PaneState }

export type PaneFitter = {
  /** Fits the cell's chart from now on: on its size, its panes and its restores. */
  watch(widget: Widget): void
  /** Fits the cell's chart to its size now. */
  fit(widget: Widget): void
  /** The web's weight and fold of each of the chart's panes, by slot; null for one never seen. */
  webPanes(chart: Chart): Array<PaneState | null>
}

/** The height the chart's panes share: its container's (the chart lays its panes out in it). */
function chartHeight(chart: Chart): number {
  const box = chart.panes()[0]?.element.parentElement
  return box ? box.clientHeight : 0
}

export function createPaneFitter(): PaneFitter {
  // what the web had for each pane, and what the page last set on it
  const tracks = new WeakMap<Pane, Track>()
  const watched = new WeakSet<Chart>()
  // the charts the page shows with their price pane alone
  const alone = new WeakSet<Chart>()
  // the charts in a restore, which lays their panes out at its end
  const restoring = new WeakMap<Chart, number>()

  /**
   * The pane's track. A weight or fold other than the page's last came from elsewhere (the web's
   * workspace, a restore, a new pane), and is the web's from now on.
   */
  function trackOf(chart: Chart, i: number, pane: Pane): Track {
    const now = { weight: chart.paneWeight(i), collapsed: chart.paneCollapsed(i) }
    const t = tracks.get(pane)
    if (t === undefined) {
      const fresh = { web: { ...now }, set: { ...now } }
      tracks.set(pane, fresh)
      return fresh
    }
    if (now.weight !== t.set.weight) t.web.weight = t.set.weight = now.weight
    if (now.collapsed !== t.set.collapsed) t.web.collapsed = t.set.collapsed = now.collapsed
    return t
  }

  function fitChart(widget: Widget) {
    if (widget.isDestroyed) return
    const chart = widget.chart
    if ((restoring.get(chart) ?? 0) > 0) return
    const maxed = chart.maximizedPane()
    const priceAt = chart.primaryPaneIndex()
    // a pane maximized by anything but this page is left as it is
    if (maxed !== null && !(alone.has(chart) && maxed === priceAt)) return
    const height = chartHeight(chart)
    if (!(height > 0)) return
    const panes = chart.panes()
    const own = panes.map((pane, i) => trackOf(chart, i, pane))
    const shapes = own.map((t, i) => ({ ...t.web, price: i === priceAt }))
    const fitted = fitPanes(height, shapes, chart.legendIconSize())
    widget.history.ignore(() => {
      const single = fitted?.alone === true
      if (single !== (chart.maximizedPane() === priceAt)) chart.maximizePane(priceAt)
      if (single) alone.add(chart)
      else alone.delete(chart)
      own.forEach((t, i) => {
        const want =
          fitted === null || fitted.alone
            ? t.web
            : {
                weight: fitted.weights[i] ?? t.web.weight,
                collapsed: fitted.collapsed[i] ?? t.web.collapsed,
              }
        if (chart.paneWeight(i) !== want.weight) chart.setPaneWeight(i, want.weight)
        if (i !== priceAt && chart.paneCollapsed(i) !== want.collapsed) {
          chart.setPaneCollapsed(i, want.collapsed)
        }
        t.set = { weight: chart.paneWeight(i), collapsed: chart.paneCollapsed(i) }
      })
    })
  }

  function watch(widget: Widget) {
    if (widget.isDestroyed) return
    const chart = widget.chart
    if (watched.has(chart)) return
    watched.add(chart)
    // A new pane, a removed or moved one: once the change that made it is done.
    const soon = () => queueMicrotask(() => fitChart(widget))
    // the chart drops its listeners when it is destroyed
    chart.on('resize', () => fitChart(widget))
    chart.on('paneAdded', soon)
    chart.on('paneRemoved', soon)
    chart.on('paneMoved', soon)
    chart.on('state:restore:start', () => restoring.set(chart, (restoring.get(chart) ?? 0) + 1))
    chart.on('state:restore:end', () => {
      restoring.set(chart, Math.max(0, (restoring.get(chart) ?? 0) - 1))
      soon()
    })
  }

  return {
    watch,
    fit: fitChart,
    webPanes(chart) {
      return chart.panes().map((pane) => {
        const t = tracks.get(pane)
        return t ? { ...t.web } : null
      })
    },
  }
}

type Obj = { [k: string]: JSONValue }
const isObj = (v: JSONValue | undefined): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * A grid workspace (as `getWorkspace` gives it, made JSON) with the web's weight and fold back in
 * each chart pane the page fitted to its cell, by pane id and slot. Changed in place.
 */
export function keepWebPanes(
  workspace: { panes?: unknown },
  web: ReadonlyMap<string, ReadonlyArray<PaneState | null>>,
): void {
  if (!Array.isArray(workspace.panes)) return
  for (const pane of workspace.panes as JSONValue[]) {
    if (!isObj(pane) || typeof pane.id !== 'string') continue
    const states = web.get(pane.id)
    const chart = pane.chart
    if (states === undefined || !isObj(chart) || !Array.isArray(chart.panes)) continue
    chart.panes.forEach((slot, i) => {
      const state = states[i]
      if (!isObj(slot) || state === null || state === undefined) return
      slot.weight = state.weight
      if (state.collapsed) slot.collapsed = true
      else delete slot.collapsed
    })
  }
}
