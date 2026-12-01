// How far back a pane's first history load reaches (ruling M2-R15): a port of OpenAlgo web's
// `lookbackDays` (frontend/src/lib/trading/intervals.ts, openalgo-watchlists), which the web's
// terminal uses as `from = to - lookbackDays(interval) * 86400`. openalgo-charts' own window is
// `lookbackBars` times the interval in clock time, which at 09:50 on a Tuesday leaves a 15m chart
// 78 bars and starves a study with a long run-in (HalfTrend's ATR 100, an EMA 200).
import { intervalParts } from 'openalgo-charts'
import { ensureInterval } from './intervals'

const YEAR = 365

/** History lookback in calendar days for an interval token: deeper for coarser frames. */
export function lookbackDays(interval: string): number {
  const m = /^(\d+)([smh])$/.exec(interval)
  if (m) {
    const n = Number(m[1])
    if (m[2] === 's') return 2
    if (m[2] === 'm') return n <= 1 ? 7 : n <= 5 ? 30 : n <= 15 ? 60 : 120
    return 180
  }
  if (interval === 'D') return 3 * YEAR
  if (interval === 'W') return 5 * YEAR
  if (interval === 'M') return 10 * YEAR
  const parts = ensureInterval(interval) ? intervalParts(interval) : null
  // A coarse custom frame needs several periods on its first load; the span is bounded so a
  // large count cannot ask for an unlimited backfill.
  if (parts?.unit === 'M')
    return Math.min(30 * YEAR, Math.max(10 * YEAR, parts.multiplier * 31 * 40))
  if (parts?.unit === 'D') return Math.min(30 * YEAR, 3 * YEAR * parts.multiplier)
  if (parts?.unit === 'W') return Math.min(30 * YEAR, 5 * YEAR * parts.multiplier)
  return 30
}
