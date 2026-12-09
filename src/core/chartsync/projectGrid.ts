// The web's setup on the TV's grid (TV design 7, the plan's decision 4): the web's document in, the
// grid's workspace, each pane's flat settings and its other instruments' drawings, and a report
// out. Pure, and in memory only: the grid page saves nothing. No library code runs here (the native
// bundle never imports openalgo-charts at run time): the shapes are the library's WorkspacePayload
// (openalgo-charts@2.7.5 dist/workspace/index.d.ts) and instrumentDrawingsKey
// (src/draw/instrument-drawings.ts:273-278), restated; the page applies what this returns.
//
// - A layout with no more panes than the cap is kept as the web has it: its geometry, weights,
//   preset, active pane and link groups.
// - A larger one keeps its first `max` panes in reading order (row, then column) on a uniform
//   grid: one row up to three panes, else two. The active pane is the web's if it was kept, else
//   the first kept one, and a link group with no kept pane goes.
// - Each pane's drawings for its own instrument go into its `chart.drawings`: the on-screen
//   context's entry, else `grid`'s. Its other instruments' documents go beside it.
// - The web's theme (`widget.theme`), comparisons and alerts stay on the web.
// - An NFO or BFO future whose expiry has closed is shown as its index (or NSE stock), as
//   `spotOfExpiredFuture` names it, with that instrument's drawings and its data's default
//   variant; the future's drawings stay beside the pane (contributor, 10 Dec 2026).
import type { JSONValue, PaneDrawings } from '~/dom/bridge/protocol'
import { spotOfExpiredFuture } from '~/market/options/target'
import type { GridProjection } from './contract'
import type { ChartSetup, SetupPane } from './schemas'

type Obj = Record<string, unknown>

const isRecord = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The library's `instrumentDrawingsKey` of the widget's instrument (its symbol upper-cased). */
export function instrumentKey(exchange: string, symbol: string): string | null {
  const sym = symbol.toUpperCase().trim()
  if (sym === '') return null
  const ex = exchange.trim()
  return ex === ''
    ? encodeURIComponent(sym)
    : `${encodeURIComponent(ex)}:${encodeURIComponent(sym)}`
}

/** A document's instrument key (`NSE:M%26M`), decoded and keyed again as the widget keys it. */
export function widgetInstrumentKey(docKey: string): string | null {
  const at = docKey.indexOf(':')
  try {
    const ex = at === -1 ? '' : decodeURIComponent(docKey.slice(0, at))
    const sym = decodeURIComponent(at === -1 ? docKey : docKey.slice(at + 1))
    return instrumentKey(ex, sym)
  } catch {
    return null
  }
}

/** A document's instrument key as the page names the instrument; null when it cannot be read. */
function instrumentOf(docKey: string): { exchange: string; symbol: string } | null {
  const at = docKey.indexOf(':')
  try {
    return {
      exchange: at === -1 ? '' : decodeURIComponent(docKey.slice(0, at)),
      symbol: decodeURIComponent(at === -1 ? docKey : docKey.slice(at + 1)),
    }
  } catch {
    return null
  }
}

type Slot = { paneId: string; row: number; column: number }

const slotsOf = (layout: Obj): Slot[] =>
  (Array.isArray(layout.slots) ? layout.slots : []).filter(
    (s): s is Slot =>
      isRecord(s) &&
      typeof s.paneId === 'string' &&
      Number.isFinite(s.row) &&
      Number.isFinite(s.column),
  )

/**
 * The web layout on at most `max` cells, and the panes it shows (`kept`, in reading order). One
 * whose slots fit is the very object it was given; a larger one is a new uniform layout of the
 * first `max` panes in reading order, its tracks weighted alike, named by the library's preset
 * when the panes fill it.
 */
export function capLayout(layout: Obj, max: number): { layout: Obj; kept: string[] } {
  const slots = slotsOf(layout)
  const reading = [...slots].sort((a, b) => a.row - b.row || a.column - b.column)
  const cap = Math.max(1, Math.floor(max))
  if (slots.length <= cap) return { layout, kept: reading.map((s) => s.paneId) }
  const kept = reading.slice(0, cap).map((s) => s.paneId)
  const rows = kept.length <= 3 ? 1 : 2
  const columns = Math.ceil(kept.length / rows)
  return {
    kept,
    layout: {
      rows,
      columns,
      slots: kept.map((paneId, i) => ({
        paneId,
        row: Math.floor(i / columns),
        column: i % columns,
        rowSpan: 1,
        columnSpan: 1,
      })),
      ...(rows * columns === kept.length ? { preset: `${rows}x${columns}` } : {}),
      rowWeights: Array.from({ length: rows }, () => 1),
      columnWeights: Array.from({ length: columns }, () => 1),
    },
  }
}

/** A drawings document with at least one drawing; an emptied entry is none. */
const hasDrawings = (d: Obj) => Array.isArray(d.drawings) && d.drawings.length > 0

/**
 * A pane's drawings: its own instrument's document, and the others'. The on-screen context's
 * entries first, then `grid`'s for an instrument the context has no entry for (server design
 * "Contexts"), keyed as the widget keys them.
 */
function drawingsOf(doc: ChartSetup, pane: SetupPane): { own: Obj | null; others: PaneDrawings[] } {
  const context = doc.workspace_context ?? 'grid'
  const seen = new Map<string, { docKey: string; doc: Obj }>()
  for (const from of context === 'grid' ? ['grid'] : [context, 'grid']) {
    for (const [docKey, d] of Object.entries(doc.drawings[from]?.[pane.id] ?? {})) {
      const key = widgetInstrumentKey(docKey)
      if (key !== null && !seen.has(key)) seen.set(key, { docKey, doc: d })
    }
  }
  const ownKey = instrumentKey(pane.exchange, pane.symbol)
  let own: Obj | null = null
  const others: PaneDrawings[] = []
  for (const [key, e] of seen) {
    if (!hasDrawings(e.doc)) continue
    if (key === ownKey) {
      own = e.doc
      continue
    }
    const inst = instrumentOf(e.docKey)
    if (inst) others.push({ ...inst, doc: e.doc as JSONValue })
  }
  return { own, others }
}

/** A pane's flat settings without the web's theme: the TV's scheme is its own. */
function settingsOf(v: unknown): Record<string, JSONValue> {
  if (!isRecord(v)) return {}
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'widget.theme')) as Record<
    string,
    JSONValue
  >
}

function favoritesOf(preferences: Obj): string[] {
  const t = preferences.timeframes
  return isRecord(t) && Array.isArray(t.favorites)
    ? t.favorites.filter((x): x is string => typeof x === 'string')
    : []
}

/**
 * A pane on an expired future, on the instrument shown in its place (`spotOfExpiredFuture`), with
 * its data's default variant and none of the future's drawings in its chart; any other pane, the
 * web's or the TV's desk's, as it is.
 */
export function withoutExpired<P extends Obj>(pane: P, now: number): P {
  const { exchange, symbol } = pane
  if (typeof exchange !== 'string' || typeof symbol !== 'string') return pane
  const spot = spotOfExpiredFuture(exchange, symbol, now)
  if (spot === null) return pane
  const { variant: _variant, ...rest } = pane
  if (!isRecord(pane.chart)) return { ...rest, ...spot } as Obj as P
  const { drawings: _drawings, ...chart } = pane.chart
  return { ...rest, ...spot, chart } as Obj as P
}

/** The web's document on a grid of at most `max` panes (see the head of this file). */
export function projectGrid(
  doc: ChartSetup,
  max: number,
  now: number = Date.now(),
): GridProjection {
  const ws = doc.workspace
  const favorites = favoritesOf(doc.preferences)
  const panesOnWeb = ws?.panes.length ?? 0
  const drawingsLeftOnWeb = doc.drawings_omitted
  const none: GridProjection = {
    workspace: null,
    settings: {},
    drawings: {},
    favorites,
    report: { panesOnWeb, panesShown: 0, drawingsLeftOnWeb },
  }
  if (!ws || doc.revision === 0 || !isRecord(ws.layout)) return none

  const { layout, kept } = capLayout(ws.layout, max)
  const fits = layout === ws.layout
  const byId = new Map(ws.panes.map((p) => [p.id, p]))
  const panes = fits
    ? ws.panes
    : kept.map((id) => byId.get(id)).filter((p): p is SetupPane => p !== undefined)
  if (panes.length === 0) return none

  const settings: GridProjection['settings'] = {}
  const drawings: GridProjection['drawings'] = {}
  const projected = panes.map((webPane) => {
    const pane = withoutExpired(webPane, now)
    const { own, others } = drawingsOf(doc, pane)
    const flat = settingsOf(pane.settings)
    if (Object.keys(flat).length > 0) settings[pane.id] = flat
    if (others.length > 0) drawings[pane.id] = others
    const { drawings: _drawings, alerts: _alerts, ...chart } = pane.chart
    return {
      ...pane,
      chart: own ? { ...chart, drawings: own } : chart,
      settings: flat,
      comparisons: [],
    }
  })

  const ids = new Set(panes.map((p) => p.id))
  const active =
    typeof ws.activePaneId === 'string' && ids.has(ws.activePaneId) ? ws.activePaneId : panes[0]?.id
  const sync = isRecord(ws.sync) ? ws.sync : null
  const groups =
    !fits && sync && Array.isArray(sync.groups)
      ? sync.groups.filter((g) => isRecord(g) && panes.some((p) => p.linkGroup === g.id))
      : null
  const workspace = {
    ...ws,
    layout,
    panes: projected,
    activePaneId: active,
    ...(sync && groups ? { sync: { ...sync, groups } } : {}),
  }
  return {
    workspace: workspace as unknown as Record<string, JSONValue>,
    settings,
    drawings,
    favorites,
    report: { panesOnWeb, panesShown: panes.length, drawingsLeftOnWeb },
  }
}
