// The Option Chain's model (design 7.8, 17.4): the ladder's rows and orientation marks from the
// live spot, the Greeks' columns, and the screen's copy. Pure: no React, no native module.
//
// OpenAlgo TV (Milestone 3, task 7): openalgo-mobile 77b8a83's src/features/optionchain/model.ts,
// partial: the ladder, the Greeks' labels and decimals, and the expiries' and the footer's copy, word
// for word, with `istTime` from src/ui/clock.ts (task 3b). Left out: the link targets (the TV's are
// market/options/target.ts), the order ticket (the TV places no order), the spoken leg label, the
// picker's sort, the Greek pair and session view, the polling note and the TanStack query. The poll's
// rate and the nearest strike are the TV's. EXPIRY_FRESH_MS is the phone's src/market/options/data.ts
// (77b8a83), word for word; expiriesStaleAt is that file's staleTime rule, as a time.
import { istDate } from '~/core/realtime/marketHours'
import { POLL_RATES } from '~/core/realtime/polling'
import { expiryInstantMs, toDashed } from '~/market/options/expiry'
import { CHAIN_REFRESH_LIVE_MS } from '~/market/options/live'
import type { ChainLeg, ChainRow } from '~/market/options/schemas'
import { istTime } from '~/ui/clock'
import { fmtOi, fmtPrice } from '~/ui/format'

// --- The ladder ---------------------------------------------------------------------------------

export type LadderRow = {
  kind: 'row'
  row: ChainRow
  /** The strike nearest the live spot. */
  atm: boolean
  ceItm: boolean
  peItm: boolean
}
export type LadderItem = LadderRow | { kind: 'spot'; spot: number }

/**
 * The ladder's items from one live spot (ux OC-3): the strike nearest it is ATM, calls below it
 * and puts above it are in the money, and the spot's own marker sits between the strikes around
 * it. `atmIndex` is the ATM row's index among the items, -1 for an empty chain.
 */
export function ladderItems(
  rows: readonly ChainRow[],
  spot: number,
): { items: LadderItem[]; atmIndex: number } {
  const priced = spot > 0
  let atmStrike: number | null = null
  for (const r of rows) {
    if (atmStrike === null || Math.abs(r.strike - spot) < Math.abs(atmStrike - spot)) {
      atmStrike = r.strike
    }
  }
  const items: LadderItem[] = []
  let marked = !priced
  let atmIndex = -1
  for (const row of rows) {
    if (!marked && row.strike > spot) {
      items.push({ kind: 'spot', spot })
      marked = true
    }
    const atm = row.strike === atmStrike
    if (atm) atmIndex = items.length
    items.push({
      kind: 'row',
      row,
      atm,
      ceItm: priced && row.strike < spot,
      peItm: priced && row.strike > spot,
    })
  }
  if (!marked && rows.length > 0) items.push({ kind: 'spot', spot })
  return { items, atmIndex }
}

/** A strike in a testID: `24500`, `83_25`. */
export const strikeId = (strike: number): string => String(strike).replace('.', '_')

/** The largest OI each side shows: its bar is full width, its cell bold. */
export function maxOi(rows: readonly ChainRow[]): { ce: number; pe: number } {
  let ce = 0
  let pe = 0
  for (const r of rows) {
    ce = Math.max(ce, r.ce?.oi ?? 0)
    pe = Math.max(pe, r.pe?.oi ?? 0)
  }
  return { ce, pe }
}

/** The day's change in percent from `prev_close`; undefined when there is none. */
export function changePct(ltp: number, prevClose: number): number | undefined {
  return prevClose > 0 && ltp > 0 ? ((ltp - prevClose) / prevClose) * 100 : undefined
}

// --- Greeks ------------------------------------------------------------------------------------

export const GREEKS = ['iv', 'delta', 'gamma', 'theta', 'vega'] as const
export type Greek = (typeof GREEKS)[number]

export const GREEK_LABEL: Readonly<Record<Greek, string>> = {
  iv: 'IV',
  delta: 'Delta',
  gamma: 'Gamma',
  theta: 'Theta',
  vega: 'Vega',
}
/** Decimals as on the web page (OptionChain.tsx formatGreek). */
export const GREEK_DP: Readonly<Record<Greek, number>> = {
  iv: 2,
  delta: 4,
  gamma: 4,
  theta: 2,
  vega: 2,
}

export const greekOf = (leg: ChainLeg, g: Greek): number | undefined =>
  g === 'iv' ? leg.implied_volatility : leg[g]

// --- Expiries and copy --------------------------------------------------------------------------

const DAY_MS = 86_400_000
const titleCase = (m: string) => m.charAt(0) + m.slice(1).toLowerCase()

/** '28-NOV-25' → '28 Nov'; with `year`, '28 Nov 25'. */
export function expiryLabel(expiry: string, year = false): string {
  const d = toDashed(expiry)
  if (d === null) return expiry
  const [dd, mmm, yy] = d.split('-') as [string, string, string]
  return year ? `${dd} ${titleCase(mmm)} ${yy}` : `${dd} ${titleCase(mmm)}`
}

/** Whole IST days from `nowMs` to the expiry's day; null for a code that is not a date. */
export function daysTo(expiry: string, nowMs: number): number | null {
  const at = expiryInstantMs(expiry, 'NFO')
  if (at === null) return null
  return Math.round((Date.parse(istDate(at)) - Date.parse(istDate(nowMs))) / DAY_MS)
}

/** An expiry chip: 'Today', or '28 Nov · 1d'. */
export function expiryChip(expiry: string, nowMs: number): string {
  const days = daysTo(expiry, nowMs)
  if (days === 0) return 'Today'
  return days === null ? expiryLabel(expiry) : `${expiryLabel(expiry)} · ${days}d`
}

export const refreshFailed = (ms: number) => `Couldn't refresh at ${istTime(ms)}. Retrying.`
export const noStrikes = (underlying: string, expiry: string) =>
  `No strikes for ${underlying} ${expiryLabel(expiry)}.`
export const noExpiries = (underlying: string) => `No option expiries for ${underlying}.`

/** "PCR 1.12 · CE OI 1.2Cr · PE OI 1.3Cr": the web's calculatePCR (0 without call OI). */
export function chainTotals(rows: readonly ChainRow[]): { pcr: number; ce: number; pe: number } {
  let ce = 0
  let pe = 0
  for (const r of rows) {
    ce += r.ce?.oi ?? 0
    pe += r.pe?.oi ?? 0
  }
  return { pcr: ce === 0 ? 0 : pe / ce, ce, pe }
}

export const footerLine = (rows: readonly ChainRow[], updatedAt: number): string => {
  const t = chainTotals(rows)
  const oi = `CE OI ${fmtOi(t.ce)} · PE OI ${fmtOi(t.pe)}`
  return `PCR ${fmtPrice(t.pcr)} · ${oi} · Updated ${istTime(updatedAt)}`
}

// --- The TV's poll and focus ----------------------------------------------------------------------

/** The option chain's keep-awake tag (design 5.3.1): its own, so another screen's never lets go. */
export const OPTION_CHAIN_KEEP_AWAKE_TAG = 'openalgo-tv-option-chain'

/**
 * How often the shown chain is read again (TV design 5.4): every CHAIN_REFRESH_LIVE_MS while the
 * feed is live (the legs' LTPs come from it), at the polling rate otherwise (5,000 ms home, 10,000
 * tunnel), and null while the options exchange is closed: the chain is read once and not polled.
 */
export function chainEveryMs(
  live: boolean,
  network: 'home' | 'tunnel',
  open: boolean,
): number | null {
  if (!open) return null
  return live ? CHAIN_REFRESH_LIVE_MS : POLL_RATES.optionchain[network]
}

/**
 * The listed strike nearest `strike`, the first of two as near; null for no strikes. A refresh that
 * no longer lists the focused strike moves the focus here (TV design 5.4).
 */
export function nearestStrike(strikes: readonly number[], strike: number): number | null {
  let best: number | null = null
  for (const s of strikes) {
    if (best === null || Math.abs(s - strike) < Math.abs(best - strike)) best = s
  }
  return best
}

// --- When the expiries are read again ---------------------------------------------------------------

/**
 * How long a listed expiry read stays fresh, within its server IST day. The server rebuilds its
 * symbol table at the day's first broker login (delete, then insert) and answers 200 with no or
 * only some expiries meanwhile, so a read is never kept for the whole day: an empty one is stale
 * at once, any other after this, one cheap read.
 */
export const EXPIRY_FRESH_MS = 15 * 60_000

/**
 * How soon an empty list is read again while the screen shows it: the phone's "stale at once",
 * paced for a screen that stays open (an underlying with no options says so every read).
 */
export const EXPIRY_EMPTY_RECHECK_MS = 30_000

const IST_OFFSET_MS = 19_800_000

/** The first IST midnight after `ms`. */
function nextIstMidnight(ms: number): number {
  return Date.parse(istDate(ms)) - IST_OFFSET_MS + DAY_MS
}

/**
 * When a list of expiries read at `at` is read again (the phone's data.ts staleTime): an empty one
 * after EXPIRY_EMPTY_RECHECK_MS; any other after EXPIRY_FRESH_MS or at the next IST midnight,
 * whichever is first, since the server lists no expiry before its own day.
 */
export function expiriesStaleAt(list: readonly string[], at: number): number {
  if (list.length === 0) return at + EXPIRY_EMPTY_RECHECK_MS
  return Math.min(at + EXPIRY_FRESH_MS, nextIstMidnight(at))
}
