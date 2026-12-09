// An option or a future as the trader reads it (Milestone 3, task 3b): the chart's symbolLabel
// parse (M2 task 9b, compact expiry from task 10, C2), moved here so the watchlist's tiles, its
// depth panel and the option chain name a contract the way the chart does.
import { istDate } from '~/core/realtime/marketHours'

/**
 * An option or a future as OpenAlgo writes it: the underlying, the expiry (day, month, year), then
 * a strike with CE or PE, or FUT (`NIFTY02DEC2626000CE`, `NIFTY29DEC26FUT`).
 */
const DERIVATIVE =
  /^([A-Z0-9&_-]+?)(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})(?:(\d+(?:\.\d+)?)(CE|PE)|FUT)$/
const EXPIRY_MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * An expiry as the trader reads it: `2 Dec`, with the year when the date is not within the twelve
 * months from today (IST), so two expiries never read the same; null for a day that is no date.
 */
function expiryLabel(day: string, month: string, year: string, now: number): string | null {
  const m = EXPIRY_MONTHS.indexOf(month)
  const d = Number(day)
  const y = 2000 + Number(year)
  const date = new Date(Date.UTC(y, m, d))
  if (m < 0 || date.getUTCMonth() !== m || date.getUTCDate() !== d) return null
  const iso = date.toISOString().slice(0, 10)
  const today = istDate(now)
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  const yearOn = new Date(Date.UTC(ty + 1, tm - 1, td)).toISOString().slice(0, 10)
  const short = `${d} ${MONTHS[m]}`
  return iso >= today && iso < yearOn ? short : `${short} ${y}`
}

/**
 * A contract's underlying, and the rest as the trader reads it: an option's strike, side and
 * expiry (`26000 CE 2 Dec`), a future's FUT and expiry (`FUT 29 Dec`), with the year only when the
 * expiry is not within the next twelve months (`26000 CE 2 Dec 2027`). Null for any other symbol,
 * and for an expiry that is no date.
 */
export function derivativeOf(
  symbol: string,
  now: number = Date.now(),
): { underlying: string; contract: string } | null {
  const m = DERIVATIVE.exec(symbol)
  if (m === null) return null
  const [, underlying, day, month, year, strike, side] = m
  const expiry = expiryLabel(day as string, month as string, year as string, now)
  if (expiry === null) return null
  return {
    underlying: underlying as string,
    contract: strike === undefined ? `FUT ${expiry}` : `${strike} ${side} ${expiry}`,
  }
}

/**
 * A future's underlying and its expiry as the symbol writes it (`NIFTY29DEC26FUT`: `NIFTY`,
 * `29DEC26`); null for an option or any other symbol.
 */
export function futureOf(symbol: string): { underlying: string; expiry: string } | null {
  const m = DERIVATIVE.exec(symbol)
  if (m === null || m[5] !== undefined) return null
  return { underlying: m[1] as string, expiry: `${m[2]}${m[3]}${m[4]}` }
}
