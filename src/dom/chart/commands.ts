// What the remote asks of a pane (`grid.command`, TV design 6.2). Native owns focus and the keys;
// the page applies each command to the grid. A command for a pane the page does not have changes
// nothing and says so (Review Focus 3). The commands land as the milestone builds them: focus and
// maximize with the grid of four (task 7), pan, zoom and fit inside a pane (task 8), and the pane
// menu's symbol, interval, chart type and studies (task 9). Until then each says it is not yet.
import type { ChartGrid } from 'openalgo-charts/widget'
import type { GridCommand } from '~/dom/bridge/protocol'

/** The page as a command reaches it: its grid, once built. */
export type CommandPage = { grid(): Pick<ChartGrid, 'cells'> | null }

export type CommandResult = { ok: boolean; reason?: string }

const OPS: ReadonlySet<string> = new Set([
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

/** The fields of a `grid.command` the page reads before it acts on one. */
export function isGridCommand(x: unknown): x is GridCommand {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false
  const c = x as { op?: unknown; pane?: unknown }
  if (typeof c.op !== 'string' || !OPS.has(c.op)) return false
  return typeof c.pane === 'string' || (c.op === 'maximize' && c.pane === null)
}

export function runCommand(page: CommandPage, c: GridCommand): CommandResult {
  const grid = page.grid()
  if (grid === null) return { ok: false, reason: 'The chart is not built yet.' }
  if (c.pane !== null && !grid.cells().some((cell) => cell.id === c.pane)) {
    return { ok: false, reason: `There is no chart ${c.pane}.` }
  }
  return { ok: false, reason: `The ${c.op} command is not supported yet.` }
}
