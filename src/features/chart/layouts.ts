// The TV's own chart layouts (TV design 5.3, owner 2026-11-30): the web layout, or one of five the
// trader picks on the TV, never more cells than the grid's cap. A picked layout is a TV change
// the TV keeps across app opens until Sync now or Web layout (task 10, ruling M2-R13). Cells beyond the web's panes are filled
// with the web layout's remaining panes, then NIFTY, BANKNIFTY and the MCX CRUDEOIL front-month
// future (SENSEX when the search finds none), each on the web's first pane's interval with no
// studies. Pure: the Layout menu (LayoutMenu.tsx) does the posting and the search.
import type { GridPreset, Inst, JSONValue } from '~/dom/bridge/protocol'

export const TV_LAYOUTS = ['web', '1x1', '2h', '2v', '1+2', '2x2'] as const
export type TvLayout = (typeof TV_LAYOUTS)[number]

/** The grid's own layout for each of the TV's (openalgo-charts CHART_GRID_LAYOUTS ids). */
export const PRESET_OF: Readonly<Record<Exclude<TvLayout, 'web'>, GridPreset>> = Object.freeze({
  '1x1': '1x1',
  '2h': '1x2',
  '2v': '2x1',
  '1+2': 'left-2',
  '2x2': '2x2',
})

/** The cells each of the TV's own layouts has, before the cap. */
export const LAYOUT_CELLS: Readonly<Record<Exclude<TvLayout, 'web'>, number>> = Object.freeze({
  '1x1': 1,
  '2h': 2,
  '2v': 2,
  '1+2': 3,
  '2x2': 4,
})

/** The cells a layout shows: the web's panes for `web`; never more than `max`. */
export function cellsFor(layout: TvLayout, webPanes: number, max: number): number {
  return Math.min(layout === 'web' ? webPanes : LAYOUT_CELLS[layout], max)
}

const NIFTY: Inst = { exchange: 'NSE_INDEX', symbol: 'NIFTY' }
const BANKNIFTY: Inst = { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }
const SENSEX: Inst = { exchange: 'BSE_INDEX', symbol: 'SENSEX' }

/**
 * What fills a cell after the web's panes: NIFTY, BANKNIFTY, then the CRUDEOIL front month, or
 * SENSEX in its place when the search found none. SENSEX follows the front month too, for a web
 * layout that already shows one of the others.
 */
export function fillDefaults(crude: Inst | null): Inst[] {
  return crude === null ? [NIFTY, BANKNIFTY, SENSEX] : [NIFTY, BANKNIFTY, crude, SENSEX]
}

const keyOf = (i: Inst) => `${i.exchange}:${i.symbol.toUpperCase()}`

/**
 * The instruments of a layout's `n` cells, in order: the web's panes, then the defaults, none
 * twice. When the two lists hold fewer than `n` instruments, the list goes round again.
 */
export function fillOrder(webPanes: readonly Inst[], defaults: readonly Inst[], n: number): Inst[] {
  const seen = new Set<string>()
  const distinct: Inst[] = []
  for (const i of [...webPanes, ...defaults]) {
    const key = keyOf(i)
    if (seen.has(key)) continue
    seen.add(key)
    distinct.push(i)
  }
  if (distinct.length === 0) return []
  return Array.from({ length: Math.max(0, n) }, (_, k) => distinct[k % distinct.length] as Inst)
}

/** A row of `/api/v1/search` as the front month needs it. */
export type SearchRow = {
  symbol: string
  exchange: string
  expiry?: string | null
  instrumenttype?: string | null
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** CRUDEOIL's own futures (not CRUDEOILM's): the expiry is in the symbol as DDMMMYY. */
const CRUDE_FUT = /^CRUDEOIL(\d{2})([A-Z]{3})(\d{2})FUT$/

/** `18-DEC-26` (OpenAlgo's expiry) or the symbol's `18`, `DEC`, `26` as `2026-12-18`. */
function isoDate(day: string, month: string, year: string): string | null {
  const m = MONTHS.indexOf(month.toUpperCase())
  if (m < 0) return null
  return `20${year}-${String(m + 1).padStart(2, '0')}-${day}`
}
function expiryOf(row: SearchRow, fromSymbol: RegExpExecArray): string | null {
  const e = /^(\d{2})-([A-Za-z]{3})-(\d{2})$/.exec(row.expiry?.trim() ?? '')
  if (e) return isoDate(e[1] as string, e[2] as string, e[3] as string)
  return isoDate(fromSymbol[1] as string, fromSymbol[2] as string, fromSymbol[3] as string)
}

/**
 * The CRUDEOIL front-month future: of the MCX futures of CRUDEOIL exactly, the one with the
 * nearest expiry on or after `today` (`YYYY-MM-DD`, IST). Expiries are compared as dates, never
 * as the server's text. Null when there is none.
 */
export function frontMonth(rows: readonly SearchRow[], today: string): Inst | null {
  let best: { inst: Inst; expiry: string } | null = null
  for (const row of rows) {
    if (row.exchange !== 'MCX') continue
    const fut = CRUDE_FUT.exec(row.symbol)
    if (fut === null) continue
    const expiry = expiryOf(row, fut)
    if (expiry === null || expiry < today) continue
    if (best === null || expiry < best.expiry) {
      best = { inst: { exchange: row.exchange, symbol: row.symbol }, expiry }
    }
  }
  return best?.inst ?? null
}

/** The web layout a grid page was built from, as the Layout menu fills from it. */
export type WebLayout = {
  /** Its panes on the TV, in reading order (row, then column). */
  panes: Inst[]
  /** Its first pane's interval; null without a web layout. */
  interval: string | null
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * The web layout of a grid page's init: its workspace's panes in reading order, or the fallback
 * pane alone when there is none (or none this can read).
 */
export function webLayoutOf(
  workspace: { [k: string]: JSONValue | undefined } | Obj | null,
  fallback: Inst,
): WebLayout {
  const none: WebLayout = { panes: [fallback], interval: null }
  if (workspace === null || !isObj(workspace.layout) || !Array.isArray(workspace.panes)) return none
  const slots = Array.isArray(workspace.layout.slots) ? workspace.layout.slots.filter(isObj) : []
  const byId = new Map(
    workspace.panes.filter(isObj).flatMap((p) => (typeof p.id === 'string' ? [[p.id, p]] : [])),
  )
  const panes = [...slots]
    .sort((a, b) => Number(a.row) - Number(b.row) || Number(a.column) - Number(b.column))
    .flatMap((slot) => {
      const p = typeof slot.paneId === 'string' ? byId.get(slot.paneId) : undefined
      return p && typeof p.symbol === 'string' && typeof p.exchange === 'string' ? [p] : []
    })
  if (panes.length === 0) return none
  const first = panes[0] as Obj
  return {
    panes: panes.map((p) => ({ exchange: p.exchange as string, symbol: p.symbol as string })),
    interval: typeof first.interval === 'string' ? first.interval : null,
  }
}

/** A grid as the TV's desk keeps it: its workspace, and the panes it keeps off screen. */
export type DeskGrid = { workspace: Obj; hidden: Obj[] }

/** One chart, as the web's arrangement is when the web has none (the fallback pane). */
const ONE_CELL: Obj = Object.freeze({
  rows: 1,
  columns: 1,
  slots: [{ row: 0, column: 0, rowSpan: 1, columnSpan: 1 }],
  preset: '1x1',
  rowWeights: [1],
  columnWeights: [1],
})

type Slot = Obj & { row: number; column: number }
const isSlot = (s: unknown): s is Slot =>
  isObj(s) && Number.isFinite(s.row) && Number.isFinite(s.column)
const byPlace = (a: Slot, b: Slot) => a.row - b.row || a.column - b.column
const isPane = (p: unknown): p is Obj & { id: string } => isObj(p) && typeof p.id === 'string'
const instOf = (p: Obj) => `${String(p.exchange)}:${String(p.symbol).toUpperCase()}`
/** A pane in no link group: a pane that comes from elsewhere links with none of these. */
function unlinked(p: Obj): Obj {
  const { linkGroup: _none, ...rest } = p
  return rest
}

/**
 * Each pane with an id of its own (task 11b fix round 1, finding 1): one whose id an earlier pane
 * has takes the first `p<n>` no pane has. The grid names a layout's new cells past the ids on
 * screen only, so a pane the TV keeps off screen can have the id of one it shows; it is still a
 * pane of its own, never one to drop.
 */
function idsApart<T extends Obj & { id: string }>(panes: readonly T[]): T[] {
  const taken = new Set(panes.map((p) => p.id))
  const seen = new Set<string>()
  return panes.map((p) => {
    let id = p.id
    if (seen.has(id)) {
      let n = 0
      while (taken.has(`p${n}`)) n++
      id = `p${n}`
      taken.add(id)
    }
    seen.add(id)
    return id === p.id ? p : { ...p, id }
  })
}

/** A workspace's panes in reading order, by its layout's slots. */
function panesOf(ws: Obj | null): { slots: Slot[]; panes: Array<Obj & { id: string }> } {
  if (ws === null || !isObj(ws.layout) || !Array.isArray(ws.panes)) return { slots: [], panes: [] }
  const byId = new Map(ws.panes.filter(isPane).map((p) => [p.id, p]))
  const slots = (Array.isArray(ws.layout.slots) ? ws.layout.slots : [])
    .filter(isSlot)
    .filter((s) => typeof s.paneId === 'string' && byId.has(s.paneId))
    .sort(byPlace)
  return { slots, panes: slots.map((s) => byId.get(s.paneId as string) as Obj & { id: string }) }
}

/**
 * Web layout (task 11b; design 5.3, rulings M2-R12 and M2-R13): the web's arrangement with the
 * TV's chart choices in it. Only Sync now replaces those.
 * - The web's layout (its geometry, weights and preset, already within the TV's cap), or one chart
 *   when the web has none.
 * - Its slots, in reading order, take the TV's panes in reading order, then the ones the TV keeps
 *   off screen: each as the TV has it (symbol, interval, chart type, studies).
 * - A slot left over takes a web pane the TV does not show (the web's own, in its order), with an
 *   id of its own and in no link group; past those, the web's pane in that slot.
 * - The TV's panes it has no room for are kept off screen, in order, for a larger layout.
 * - No pane of the TV's is lost: one off screen with the id of one shown keeps an id of its own.
 * - The TV's active pane stays active when it is shown, else the first is; the TV's links stay
 *   (the page agrees them before it builds).
 */
export function webArrangement(tv: DeskGrid, web: Obj | null): DeskGrid {
  const shown = panesOf(tv.workspace).panes
  // every pane the TV has, once each (a slot named twice is one pane), each with an id of its own
  const mine = idsApart([...new Set([...shown, ...tv.hidden.filter(isPane)])])
  const theirs = panesOf(web)
  const layout =
    web !== null && isObj(web.layout) && theirs.slots.length > 0 ? web.layout : ONE_CELL
  const slots = (Array.isArray(layout.slots) ? layout.slots : []).filter(isSlot).sort(byPlace)
  if (mine.length === 0 || slots.length === 0) return tv
  const chosen: Obj[] = mine.slice(0, slots.length)
  const used = new Set(mine.map((p) => p.id))
  const showing = new Set(chosen.map(instOf))
  const spare = theirs.panes.filter((p) => !showing.has(instOf(p)))
  for (let k = chosen.length; k < slots.length; k++) {
    const from = spare.shift() ?? theirs.panes[k]
    if (from === undefined) break
    let id = from.id
    for (let n = 0; used.has(id); n++) id = `p${n}`
    used.add(id)
    showing.add(instOf(from))
    chosen.push({ ...unlinked(from), id })
  }
  const placed = slots.slice(0, chosen.length).map((s, k) => ({ ...s, paneId: chosen[k]?.id }))
  const ids = new Set(placed.map((s) => s.paneId))
  const active = ids.has(tv.workspace.activePaneId as string)
    ? tv.workspace.activePaneId
    : placed[0]?.paneId
  return {
    workspace: {
      ...tv.workspace,
      layout: { ...layout, slots: placed },
      panes: chosen,
      activePaneId: active,
    },
    hidden: mine.slice(chosen.length).map(unlinked),
  }
}
