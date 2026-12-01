// The web's setup on the grid page (chart sync design 11.4, TV design 7): what the page checks
// before the grid sees the workspace, so a study or a feature this TV cannot run never costs the
// trader the layout, nor any other pane. The grid applies a workspace all or nothing, and refuses
// one over a single unknown study, an unknown interval or chart type, or a comparison
// (openalgo-charts grid-payload.ts checkWorkspace). So, per pane:
//
// 1. the trader's OpenScript studies register first (dom/chart/openscript.ts); custom JavaScript
//    indicators are off on the TV (the server sends a device no module), so every study a custom
//    module registered on the web goes, an overridden built-in such as `ema` included;
// 2. the workspace is filtered: those studies, then studies not registered, an unknown chart type
//    made candlestick, an interval the server no longer offers made the default, comparisons and
//    the web's theme (`widget.theme`, which the grid would give every chart) left out; a link
//    group whose panes disagree on a channel it links has that channel off (the grid refuses such
//    a workspace whole), and a pane in a group the workspace does not declare is in none;
// 3. `applyWorkspace`, again on a refusal without the study the refusal names, else each custom or
//    OpenScript study of the pane it names, else that pane's whole study list;
// 4. each pane's flat chart settings, once per apply (`applyChartSettings`), field by field;
// 5. what was left out, with its pane, for `ready`.
//
// The page holds no token and no endpoint: everything here came in `grid.init` or from native, and
// nothing is saved: the TV's changes last until the app opens again.
import {
  applyChartSettings,
  hasIndicator,
  registeredChartTypes,
  registeredSeriesTransforms,
} from 'openalgo-charts'
import type { ChartGrid } from 'openalgo-charts/widget'
import type {
  ChartSetupInit,
  CustomJsProbe,
  DroppedReason,
  DroppedStudy,
  JSONValue,
  PaneDropped,
} from '~/dom/bridge/protocol'
import { pickInterval } from './intervals'

/** The bridge schema's limits for one dropped study (dom/bridge/schemas.ts). */
const ID_MAX = 128
const DETAIL_MAX = 200
/** Where a workspace pane keeps the widget's theme (openalgo-charts layouts-target.ts). */
const THEME_SETTING = 'widget.theme'

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

/** How a file of the trader's code fared on this page. */
export type Outcome =
  | { ok: true; ids: ReadonlySet<string> }
  | { ok: false; reason: DroppedReason; detail: string }

/** What step 1 registered: the custom JavaScript check (always off on a TV), each script by id. */
export type Registration = {
  customJs: CustomJsProbe
  scripts: ReadonlyMap<string, Outcome>
}

export const NOTHING_REGISTERED: Registration = { customJs: 'off', scripts: new Map() }

export function dropped(
  id: string,
  reason: DroppedReason,
  file?: string,
  detail?: string,
): DroppedStudy {
  return {
    id: id.slice(0, ID_MAX),
    reason,
    ...(file === undefined ? {} : { file: file.slice(0, ID_MAX) }),
    ...(detail === undefined || detail === '' ? {} : { detail: detail.slice(0, DETAIL_MAX) }),
  }
}

/** A chart type the widget can show: a renderer or a transform (isChartTypeChoice). */
const isChartType = (t: unknown): t is string =>
  typeof t === 'string' &&
  (registeredChartTypes().includes(t) || registeredSeriesTransforms().includes(t))

/** The `<stem>.oscript` an OpenScript study id names, as the web names it (openscriptFiles.ts). */
export const scriptFile = (id: string): string | undefined =>
  id.startsWith('openscript:') ? `${id.slice('openscript:'.length)}.oscript` : undefined

/**
 * Why this page cannot run `id`, or null when it can (design 11.4 step 3, in its order). A study a
 * custom module registered on the web goes first, even under a built-in's id, so a web `ema` the
 * trader replaced is never computed as the built-in.
 */
function whyNot(id: string, customIds: Readonly<Obj>, reg: Registration): DroppedStudy | null {
  if (Object.hasOwn(customIds, id)) return dropped(id, 'custom_js_off', String(customIds[id]))
  if (hasIndicator(id)) return null
  const script = reg.scripts.get(id)
  if (script !== undefined && !script.ok)
    return dropped(id, script.reason, scriptFile(id), script.detail)
  return dropped(id, 'unknown_study', scriptFile(id))
}

/**
 * Step 2: the workspace less what this TV cannot show, pane by pane; each study left out is
 * reported once per pane. Null for a workspace there is nothing to apply.
 */
export function filterWorkspace(
  ws: unknown,
  setup: ChartSetupInit | null,
  reg: Registration,
  intervals: readonly string[],
): { workspace: Record<string, unknown> | null; dropped: PaneDropped[] } {
  const out: PaneDropped[] = []
  if (!isObj(ws) || !Array.isArray(ws.panes)) return { workspace: null, dropped: out }
  const customIds = setup?.customIds ?? {}
  const panes = ws.panes.map((pane: unknown) => {
    if (!isObj(pane)) return pane
    const id = String(pane.id)
    const chart = isObj(pane.chart) ? pane.chart : {}
    const seen = new Set<string>()
    const studies = (Array.isArray(chart.indicators) ? chart.indicators : []).filter((s) => {
      if (!isObj(s) || typeof s.indicatorId !== 'string') return false
      const why = whyNot(s.indicatorId, customIds, reg)
      if (why === null) return true
      if (!seen.has(s.indicatorId)) out.push({ ...why, pane: id })
      seen.add(s.indicatorId)
      return false
    })
    const settings = Object.fromEntries(
      Object.entries(isObj(pane.settings) ? pane.settings : {}).filter(
        ([k]) => k !== THEME_SETTING,
      ),
    )
    return {
      ...pane,
      interval:
        typeof pane.interval === 'string' && intervals.includes(pane.interval)
          ? pane.interval
          : pickInterval(intervals, null),
      chartType: isChartType(pane.chartType) ? pane.chartType : 'candlestick',
      chart: { ...chart, indicators: studies },
      settings,
      comparisons: [],
    }
  })
  const links = agreeLinks(ws.sync, panes.filter(isObj))
  return { workspace: { ...ws, panes: links.panes, sync: links.sync }, dropped: out }
}

/**
 * What the grid compares, per channel, across a link group's panes (grid-links.ts checkLinks), as
 * it compares it: an instrument is `JSON.stringify([symbol, exchange])` (grid-links.ts
 * `instrument`), exactly, with no case folded.
 */
const LINKED: ReadonlyArray<[string, (pane: Obj) => string]> = [
  ['symbol', (p) => JSON.stringify([p.symbol, p.exchange])],
  ['interval', (p) => String(p.interval)],
  ['chartType', (p) => String(p.chartType)],
]

/** `channels` with each linked channel its `members` disagree on switched off. */
function agree(channels: Obj, members: Obj[]): Obj {
  const out = { ...channels }
  for (const [name, key] of LINKED) {
    if (out[name] === true && new Set(members.map(key)).size > 1) out[name] = false
  }
  return out
}

/** The panes' link groups as the grid can apply them, each pane as the web has it. */
function agreeLinks(sync: unknown, panes: Obj[]): { sync: unknown; panes: Obj[] } {
  if (!isObj(sync)) return { sync, panes }
  if (!Array.isArray(sync.groups)) return { sync: agree(sync, panes), panes }
  const declared = new Set(sync.groups.flatMap((g) => (isObj(g) ? [g.id] : [])))
  const kept = panes.map((pane) => {
    if (pane.linkGroup === undefined || declared.has(pane.linkGroup)) return pane
    const { linkGroup: _gone, ...rest } = pane
    return rest
  })
  const groups = sync.groups.map((g) =>
    isObj(g)
      ? agree(
          g,
          kept.filter((p) => p.linkGroup === g.id),
        )
      : g,
  )
  return { sync: { ...sync, groups }, panes: kept }
}

const quoted = (reason: string, name: unknown) =>
  typeof name === 'string' && (reason.includes(`"${name}"`) || reason.endsWith(` ${name}`))

type Pane = Obj & { id: string; chart: Obj & { indicators: Obj[] } }

/**
 * Step 3: `applyWorkspace`, and on a refusal (`<paneId>: <reason>`, as the grid words one) again
 * without the study of that pane the reason names, else without each custom or OpenScript study of
 * that pane in turn, else without that pane's whole study list. Each study goes at most once
 * (`settings_mismatch`); a refusal that names no pane, or a pane with nothing left to drop, is the
 * reason the workspace was not applied.
 *
 * Any `<paneId>: ` refusal is read as a study's, a refusal that is not about a study included (an
 * unknown interval, an invalid chart): that pane then loses its studies one custom study at a time
 * and then all of them, before the reason is given back. The filter (step 2) leaves the grid no
 * such refusal it knows of, so this is the last resort the plan accepts (open point 7): a study it
 * drops may be labelled `settings_mismatch` when the real cause was something else.
 */
export function applyWithRetry(
  grid: Pick<ChartGrid, 'applyWorkspace'>,
  ws: Record<string, unknown>,
  custom: (id: string) => boolean,
): { applied: boolean; dropped: PaneDropped[]; reason?: string } {
  const out: PaneDropped[] = []
  const panes: Pane[] = (Array.isArray(ws.panes) ? ws.panes : []).map((p: Obj) => {
    const chart = isObj(p.chart) ? p.chart : {}
    const studies = Array.isArray(chart.indicators) ? (chart.indicators as Obj[]) : []
    return { ...p, id: String(p.id), chart: { ...chart, indicators: studies.slice() } }
  })
  for (;;) {
    const report = grid.applyWorkspace({ ...ws, panes } as never)
    if (report.applied) return { applied: true, dropped: out }
    const reason = String(report.reason ?? 'the workspace could not be applied')
    const at = reason.indexOf(': ')
    const pane = at > 0 ? panes.find((p) => p.id === reason.slice(0, at)) : undefined
    const studies = pane?.chart.indicators ?? []
    if (pane === undefined || studies.length === 0) return { applied: false, dropped: out, reason }
    const detail = reason.slice(at + 2)
    const named = studies.find((s) => quoted(detail, s.instanceId) || quoted(detail, s.indicatorId))
    const own = studies.find((s) => custom(String(s.indicatorId)))
    const victims = named ? [named] : own ? [own] : studies.slice()
    pane.chart.indicators = studies.filter((s) => !victims.includes(s))
    for (const v of victims) {
      out.push({
        ...dropped(String(v.indicatorId), 'settings_mismatch', undefined, detail),
        pane: pane.id,
      })
    }
  }
}

/**
 * Step 4: each pane's flat chart settings (the web's, `widget.theme` left out by native), field by
 * field, so a value one field refuses costs only that field. A key the chart does not know is left
 * alone; a value that is not a string, a number or a boolean is no setting. The panes a field
 * refused, in the grid's order.
 */
export function applyPaneSettings(
  grid: Pick<ChartGrid, 'cells'>,
  settings: Readonly<Record<string, Readonly<Record<string, JSONValue>>>>,
): string[] {
  const refused: string[] = []
  for (const cell of grid.cells()) {
    const patch = settings[cell.id]
    if (!isObj(patch)) continue
    let failed = false
    for (const [key, value] of Object.entries(patch)) {
      if (key === THEME_SETTING || !['string', 'number', 'boolean'].includes(typeof value)) continue
      try {
        applyChartSettings(cell.widget.chart, { [key]: value as string | number | boolean })
      } catch {
        failed = true
      }
    }
    if (failed) refused.push(cell.id)
  }
  return refused
}
