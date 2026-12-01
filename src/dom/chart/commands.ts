// What the remote asks of a pane (`grid.command`, TV design 6.2). Native owns focus and the keys;
// the page applies each command to the grid. A command for a pane the page does not have changes
// nothing and says so, with that pane (Review Focus 3). The commands landed as the milestone built
// them: focus, maximize and the Layout menu's setLayout and fill with the grid of four (task 7),
// pan, zoom and fit inside a pane and the chart tools' grid lines (task 8), and the pane menu's
// symbol, interval, chart type, studies and a study's settings (task 9a). A change the pane menu
// makes is said as that pane's `pane` event at once (`changed`), and a snapshot of the grid
// follows (grid.ts); one the page cannot make is that pane's error, and nothing changes.
//
// A layout pick keeps the TV's chart choices (task 11b, owner's TV 2026-12-01): a smaller layout
// keeps the panes it drops off screen, as they were (their symbol, interval, chart type and
// studies), and a larger one brings them back, the latest to go first, into the panes it makes,
// before any of them copies the active pane for native to fill. The page says each pane it made
// as it is now and then the layout, which names the ones native is to fill (`fill`).
// `snapshot` sends the grid's snapshot at once (Web layout reads it before it rearranges).
import { hasIndicator } from 'openalgo-charts'
import {
  CHART_GRID_LAYOUTS,
  type ChartGrid,
  type ChartGridCell,
  chartTypeChoices,
} from 'openalgo-charts/widget'
import {
  GRID_PRESETS,
  type GridCommand,
  type GridPreset,
  MAX_GRID_PANES,
  MAX_SETTING_TEXT,
  MAX_STUDY_INPUTS,
  type PaneFill,
  type StudyInput,
  type StudySettings,
} from '~/dom/bridge/protocol'
import { studyInputs } from './catalog'
import { ensureInterval } from './intervals'
import type { Navigator } from './navigate'

/**
 * The page as a command reaches it: its grid, once built, and what the page tells native after a
 * command (the grid's own `active` and `layout` events it hears for itself).
 */
export type CommandPage = {
  grid(): ChartGrid | null
  /** A focus on the pane already active: native hears it is, all the same. */
  stillActive(id: string): void
  /**
   * The cells a layout change made, and of them the ones that copy the active pane and wait for
   * native's fill (`fill`, by id): the others show a pane brought back.
   */
  made(cells: readonly ChartGridCell[], fill: readonly string[]): void
  /**
   * The workspace panes the grid has now, by id, as a snapshot keeps them (task 11b): what a pane
   * a smaller layout drops is kept as.
   */
  paneStates(): ReadonlyMap<string, Record<string, unknown>>
  /** These panes go off screen, kept to come back: in front of the ones kept before. */
  hide(panes: readonly Record<string, unknown>[]): void
  /** The pane kept off screen to come back next; undefined for none. */
  unhide(): Record<string, unknown> | undefined
  /** `fn`, with the page's `layout` event held until it has run (the panes it made said first). */
  hold<T>(fn: () => T): T
  /** The grid's snapshot now (task 11b). */
  snapshotNow(): void
  /** The cells a fill changed. */
  filled(cells: readonly ChartGridCell[]): void
  /** The remote inside a pane: pan, zoom and fit. */
  nav: Navigator
  /** The TV's grid lines, on every pane now and on each pane a layout makes later. */
  setGridLines(on: boolean): void
  /**
   * The pane menu changed these panes (the one it named, and any its link group moved with it):
   * each is said as it is now, as loading again when `loads` (a new symbol or interval).
   */
  changed(cells: readonly ChartGridCell[], loads: boolean): void
}

/** `pane`: the pane the command failed for, when it names one. */
export type CommandResult = { ok: boolean; reason?: string; pane?: string }

/** The most cells one fill sets: the TV's grid never has more. */
const FILL_MAX = MAX_GRID_PANES

const PANE_OPS: ReadonlySet<string> = new Set(['focus', 'pan', 'zoom', 'fit', 'maximize'])
const PRESETS: ReadonlySet<string> = new Set(GRID_PRESETS)
/** An id the page reads from a command: a pane, a study, an interval or a chart type. */
const ID_MAX = 128

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''
const isId = (x: unknown): x is string => isText(x) && x.length <= ID_MAX

/** A settings patch: at most MAX_STUDY_INPUTS keys, each a finite number, a switch or short text. */
function isSettings(x: unknown): x is StudySettings {
  if (!isObj(x)) return false
  const entries = Object.entries(x)
  return (
    entries.length > 0 &&
    entries.length <= MAX_STUDY_INPUTS &&
    entries.every(
      ([k, v]) =>
        isId(k) &&
        (typeof v === 'boolean' ||
          (typeof v === 'number' && Number.isFinite(v)) ||
          (typeof v === 'string' && v.length <= MAX_SETTING_TEXT)),
    )
  )
}

/** The pane menu's commands (task 9a): each with the fields the page reads, of their type. */
function isMenuCommand(x: Record<string, unknown>): boolean {
  if (!isId(x.pane)) return false
  switch (x.op) {
    case 'symbol':
      return isObj(x.inst) && isId(x.inst.symbol) && typeof x.inst.exchange === 'string'
    case 'interval':
      return isId(x.interval)
    case 'chartType':
      return isId(x.chartType)
    case 'addStudy':
      return isId(x.indicatorId)
    case 'removeStudy':
      return isId(x.instanceId)
    case 'studySettings':
      return isId(x.instanceId) && isSettings(x.settings)
    default:
      return false
  }
}
const MENU_OPS: ReadonlySet<string> = new Set([
  'symbol',
  'interval',
  'chartType',
  'addStudy',
  'removeStudy',
  'studySettings',
])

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
  if (x.op === 'snapshot') return true
  if ((x.op === 'pan' || x.op === 'zoom') && x.dir !== -1 && x.dir !== 1) return false
  if (x.op === 'fill') {
    return (
      Array.isArray(x.cells) &&
      x.cells.length > 0 &&
      x.cells.length <= FILL_MAX &&
      x.cells.every(isFill)
    )
  }
  if (MENU_OPS.has(x.op)) return isMenuCommand(x)
  if (!PANE_OPS.has(x.op)) return false
  return typeof x.pane === 'string' || (x.op === 'maximize' && x.pane === null)
}

/** A colour the TV picks: six hex digits (the pane menu's named colours). */
const HEX = /^#[0-9a-f]{6}$/i

/** Why `value` cannot be this setting's, or null when it can. */
function refusal(input: StudyInput, value: unknown): string | null {
  switch (input.kind) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'is not a number'
      if (input.min !== undefined && value < input.min) return `is below ${input.min}`
      if (input.max !== undefined && value > input.max) return `is above ${input.max}`
      return null
    case 'boolean':
      return typeof value === 'boolean' ? null : 'is not on or off'
    case 'choice':
      return input.options.some((o) => o.value === value) ? null : 'is not one of its choices'
    case 'color':
      return typeof value === 'string' && HEX.test(value) ? null : 'is not a colour'
  }
}

/**
 * A study's settings patch, checked against the settings the TV shows for it: every key one of
 * them, every value one it can take. The reason it cannot be applied, or null.
 */
function settingsRefusal(
  indicatorId: string,
  now: Record<string, unknown>,
  patch: StudySettings,
): string | null {
  const inputs = studyInputs(indicatorId, now)
  for (const [key, value] of Object.entries(patch)) {
    const input = inputs.find((i) => i.key === key)
    if (input === undefined) return `The study has no setting ${key}.`
    const why = refusal(input, value)
    if (why !== null) return `${input.label} ${why}.`
  }
  return null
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
/** A workspace pane as the widget restores it (openalgo-charts layouts-target.ts restorePane). */
function stateOf(pane: Record<string, unknown>) {
  return {
    version: 1,
    symbol: pane.symbol,
    exchange: pane.exchange,
    interval: pane.interval,
    chartType: pane.chartType,
    chart: pane.chart,
    ...(pane.variant ? { variant: pane.variant } : {}),
  }
}

/**
 * A pane a larger layout made shows the next pane kept off screen (the latest to go first), if
 * any. It links with no other pane first, as a filled one does, so what it shows never moves the
 * pane it copied. False when none was kept, or the widget could not take it (that one is let go):
 * the pane is native's to fill.
 */
function bringBack(page: CommandPage, grid: ChartGrid, cell: ChartGridCell): boolean {
  const pane = page.unhide()
  if (pane === undefined) return false
  try {
    if (cell.linkGroup !== null) grid.setLinkGroup(cell.id, null)
    return cell.widget.restoreState(stateOf(pane)).applied
  } catch {
    return false
  }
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
    const preset = c.preset
    // what the panes a smaller layout drops show, read while they are still on the grid
    const smaller = CHART_GRID_LAYOUTS[preset].slots.length < grid.cells().length
    const states = smaller ? page.paneStates() : null
    return page.hold((): CommandResult => {
      // the panes in reading order once the active one has its place: the order they go in
      let before: string[] = []
      try {
        keepActive(grid, preset)
        before = grid.cells().map((cell) => cell.id)
        grid.setPreset(preset)
      } catch (e) {
        return { ok: false, reason: failed(e) }
      }
      const now = grid.cells()
      const ids = new Set(now.map((cell) => cell.id))
      const dropped = before.filter((id) => !ids.has(id))
      page.hide(
        dropped.flatMap((id) => {
          const pane = states?.get(id)
          return pane === undefined ? [] : [pane]
        }),
      )
      const made = now.filter((cell) => !before.includes(cell.id))
      const fill = made.filter((cell) => !bringBack(page, grid, cell)).map((cell) => cell.id)
      page.made(made, fill)
      return { ok: true }
    })
  }

  if (c.op === 'snapshot') {
    page.snapshotNow()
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
      return runMenuCommand(page, grid, cellOf(c.pane) as ChartGridCell, c)
  }
}

/** What a pane shows that a link group may carry to the others. */
const showsOf = (cell: ChartGridCell) => {
  const w = cell.widget
  return `${w.exchange()}:${w.symbol()}|${w.interval()}|${w.chartType()}`
}

/**
 * The pane menu's change on `cell` (task 9a). The pane is said as it is now, and so is any other
 * pane its link group moved with it (the web's link setting wins, ruling M2-R19).
 */
function runMenuCommand(
  page: CommandPage,
  grid: ChartGrid,
  cell: ChartGridCell,
  c: Extract<
    GridCommand,
    { op: 'symbol' | 'interval' | 'chartType' | 'addStudy' | 'removeStudy' | 'studySettings' }
  >,
): CommandResult {
  const w = cell.widget
  const refuse = (reason: string): CommandResult => ({ ok: false, reason, pane: c.pane })
  const before = new Map(grid.cells().map((k) => [k.id, showsOf(k)]))
  const loads = c.op === 'symbol' || c.op === 'interval'
  try {
    switch (c.op) {
      case 'symbol':
        w.setSymbol(c.inst.symbol, c.inst.exchange)
        break
      case 'interval':
        if (!ensureInterval(c.interval)) return refuse(`The chart has no ${c.interval} interval.`)
        w.setInterval(c.interval)
        break
      case 'chartType':
        if (!chartTypeChoices().includes(c.chartType)) {
          return refuse(`The chart has no ${c.chartType} chart type.`)
        }
        w.setChartType(c.chartType)
        break
      case 'addStudy':
        if (!hasIndicator(c.indicatorId)) return refuse(`There is no study ${c.indicatorId}.`)
        w.chart.addIndicator(c.indicatorId)
        break
      case 'removeStudy':
        if (!w.chart.removeIndicator(c.instanceId)) {
          return refuse(`This chart has no study ${c.instanceId}.`)
        }
        break
      case 'studySettings': {
        const study = w.chart.indicators().find((i) => i.id === c.instanceId)
        if (study === undefined) return refuse(`This chart has no study ${c.instanceId}.`)
        const why = settingsRefusal(study.indicatorId, study.settings(), c.settings)
        if (why !== null) return refuse(why)
        if (!study.setSettings(c.settings)) return refuse(`${study.name} cannot be changed.`)
        break
      }
    }
  } catch (e) {
    return refuse(failed(e))
  }
  const moved = grid.cells().filter((k) => k !== cell && before.get(k.id) !== showsOf(k))
  page.changed([cell, ...moved], loads)
  return { ok: true }
}
