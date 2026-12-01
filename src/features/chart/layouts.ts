// The TV's own chart layouts (TV design 5.3, owner 2026-11-30): the web layout, or one of five the
// trader picks on the TV, never more cells than the grid's cap. A picked layout is a TV change
// that lasts until the app opens again or Sync now runs. Cells beyond the web's panes are filled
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
  /** How many panes the web layout has (more than `panes` when it is larger than the cap). */
  total: number
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * The web layout of a grid page's init: its workspace's panes in reading order, or the fallback
 * pane alone when there is none (or none this can read). `panesOnWeb` is chart sync's report.
 */
export function webLayoutOf(
  workspace: { [k: string]: JSONValue | undefined } | Obj | null,
  fallback: Inst,
  panesOnWeb: number,
): WebLayout {
  const none: WebLayout = { panes: [fallback], interval: null, total: 1 }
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
    total: Math.max(panesOnWeb, panes.length),
  }
}
