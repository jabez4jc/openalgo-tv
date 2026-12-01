// What the remote asks of a pane (`grid.command`, TV design 6.2). Native owns focus and the keys;
// the page applies each command to the grid. A command for a pane the page does not have changes
// nothing and says so, with that pane (Review Focus 3). The commands land as the milestone builds
// them: focus, maximize and the Layout menu's setLayout and fill with the grid of four (task 7),
// pan, zoom and fit inside a pane and the chart tools' grid lines (task 8), and the pane menu's
// symbol, interval, chart type and studies (task 9). Until then each says it is not yet.
import { CHART_GRID_LAYOUTS, type ChartGrid, type ChartGridCell } from 'openalgo-charts/widget'
import {
  GRID_PRESETS,
  type GridCommand,
  type GridPreset,
  MAX_GRID_PANES,
  type PaneFill,
} from '~/dom/bridge/protocol'
import type { Navigator } from './navigate'

/**
 * The page as a command reaches it: its grid, once built, and what the page tells native after a
 * command (the grid's own `active` and `layout` events it hears for itself).
 */
export type CommandPage = {
  grid(): ChartGrid | null
  /** A focus on the pane already active: native hears it is, all the same. */
  stillActive(id: string): void
  /** The cells a layout change made. */
  made(cells: readonly ChartGridCell[]): void
  /** The cells a fill changed. */
  filled(cells: readonly ChartGridCell[]): void
  /** The remote inside a pane: pan, zoom and fit. */
  nav: Navigator
  /** The TV's grid lines, on every pane now and on each pane a layout makes later. */
  setGridLines(on: boolean): void
}

/** `pane`: the pane the command failed for, when it names one. */
export type CommandResult = { ok: boolean; reason?: string; pane?: string }

/** The most cells one fill sets: the TV's grid never has more. */
const FILL_MAX = MAX_GRID_PANES

const PANE_OPS: ReadonlySet<string> = new Set([
  'focus',
  'pan',
  'zoom',
  'fit',
  'maximize',
  'symbol',
  'interval',
  'chartType',
  'addStudy',
  'removeStudy',
])
const PRESETS: ReadonlySet<string> = new Set(GRID_PRESETS)

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''

function isFill(x: unknown): x is PaneFill {
  return (
    isObj(x) &&
    isText(x.pane) &&
    isObj(x.inst) &&
    isText(x.inst.symbol) &&
    typeof x.inst.exchange === 'string' &&
    isText(x.interval)
  )
}

/** The fields of a `grid.command` the page reads before it acts on one. */
export function isGridCommand(x: unknown): x is GridCommand {
  if (!isObj(x) || typeof x.op !== 'string') return false
  if (x.op === 'setLayout') return typeof x.preset === 'string' && PRESETS.has(x.preset)
  if (x.op === 'gridLines') return typeof x.on === 'boolean'
  if ((x.op === 'pan' || x.op === 'zoom') && x.dir !== -1 && x.dir !== 1) return false
  if (x.op === 'fill') {
    return (
      Array.isArray(x.cells) &&
      x.cells.length > 0 &&
      x.cells.length <= FILL_MAX &&
      x.cells.every(isFill)
    )
  }
  if (!PANE_OPS.has(x.op)) return false
  return typeof x.pane === 'string' || (x.op === 'maximize' && x.pane === null)
}

const failed = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * A layout with fewer cells keeps the pane being worked on: the grid keeps its first cells in
 * reading order, so the active pane, when it sits past them, trades places with the last one kept
 * (as the grid itself makes room for it in an uneven layout's large slot).
 */
function keepActive(grid: ChartGrid, preset: GridPreset) {
  const count = CHART_GRID_LAYOUTS[preset].slots.length
  const cells = grid.cells()
  const active = grid.active()
  const at = cells.indexOf(active)
  const last = cells[count - 1]
  if (at >= count && last !== undefined) grid.swap(active.id, last.id)
}
const noChart = (pane: string): CommandResult => ({
  ok: false,
  reason: `There is no chart ${pane}.`,
  pane,
})

export function runCommand(page: CommandPage, c: GridCommand): CommandResult {
  const grid = page.grid()
  if (grid === null || grid.isDestroyed) return { ok: false, reason: 'The chart is not built yet.' }
  const cellOf = (id: string) => grid.cells().find((cell) => cell.id === id)

  if (c.op === 'setLayout') {
    const before = new Set(grid.cells().map((cell) => cell.id))
    try {
      keepActive(grid, c.preset)
      grid.setPreset(c.preset)
    } catch (e) {
      return { ok: false, reason: failed(e) }
    }
    page.made(grid.cells().filter((cell) => !before.has(cell.id)))
    return { ok: true }
  }

  if (c.op === 'gridLines') {
    page.setGridLines(c.on)
    return { ok: true }
  }

  if (c.op === 'fill') {
    // every pane first: one the page does not have changes none of them
    const unknown = c.cells.find((f) => cellOf(f.pane) === undefined)
    if (unknown !== undefined) return noChart(unknown.pane)
    const changed: ChartGridCell[] = []
    for (const f of c.cells) {
      const cell = cellOf(f.pane) as ChartGridCell
      try {
        // A pane the TV filled links with no other: the web's groups are the web's panes', and a
        // group that links the symbol or interval would carry this one's to them.
        if (cell.linkGroup !== null) grid.setLinkGroup(cell.id, null)
        cell.widget.setSymbol(f.inst.symbol, f.inst.exchange)
        cell.widget.setInterval(f.interval)
      } catch (e) {
        page.filled(changed)
        return { ok: false, reason: failed(e), pane: f.pane }
      }
      changed.push(cell)
    }
    page.filled(changed)
    return { ok: true }
  }

  if (c.pane !== null && cellOf(c.pane) === undefined) return noChart(c.pane)
  const nav = (cell: ChartGridCell) => ({
    id: cell.id,
    chart: cell.widget.chart,
    controller: cell.widget.dataController,
  })

  switch (c.op) {
    case 'pan':
      page.nav.pan(nav(cellOf(c.pane) as ChartGridCell), c.dir)
      return { ok: true }
    case 'zoom':
      page.nav.zoom(nav(cellOf(c.pane) as ChartGridCell), c.dir)
      return { ok: true }
    case 'fit':
      page.nav.fit(nav(cellOf(c.pane) as ChartGridCell))
      return { ok: true }
    case 'focus': {
      const was = grid.active().id
      grid.setActive(c.pane)
      // the grid says so itself when the active pane changes
      if (was === c.pane) page.stillActive(c.pane)
      return { ok: true }
    }
    case 'maximize':
      if (c.pane === null) {
        grid.restore()
        return { ok: true }
      }
      return grid.maximize(c.pane)
        ? { ok: true }
        : { ok: false, reason: 'There is only one chart.', pane: c.pane }
    default:
      return { ok: false, reason: `The ${c.op} command is not supported yet.`, pane: c.pane }
  }
}
