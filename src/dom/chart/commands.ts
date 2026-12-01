// What the remote asks of a pane (`grid.command`, TV design 6.2). Native owns focus and the keys;
// the page applies each command to the grid. A command for a pane the page does not have changes
// nothing and says so, with that pane (Review Focus 3). The commands land as the milestone builds
// them: focus and maximize with the grid of four (task 7), pan, zoom and fit inside a pane
// (task 8), and the pane menu's symbol, interval, chart type and studies (task 9). Until then each
// says it is not yet.
import type { ChartGrid } from 'openalgo-charts/widget'
import type { GridCommand } from '~/dom/bridge/protocol'

/**
 * The page as a command reaches it: its grid, once built, and what the page tells native after a
 * command (the grid's own `active` and `layout` events it hears for itself).
 */
export type CommandPage = {
  grid(): ChartGrid | null
  /** A focus on the pane already active: native hears it is, all the same. */
  stillActive(id: string): void
}

/** `pane`: the pane the command failed for, when it names one. */
export type CommandResult = { ok: boolean; reason?: string; pane?: string }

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

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** The fields of a `grid.command` the page reads before it acts on one. */
export function isGridCommand(x: unknown): x is GridCommand {
  if (!isObj(x) || typeof x.op !== 'string' || !PANE_OPS.has(x.op)) return false
  return typeof x.pane === 'string' || (x.op === 'maximize' && x.pane === null)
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

  if (c.pane !== null && cellOf(c.pane) === undefined) return noChart(c.pane)

  switch (c.op) {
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
