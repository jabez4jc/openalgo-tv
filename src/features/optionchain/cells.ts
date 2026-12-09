// What a ladder row's cells say (Milestone 3, task 8; TV design 5.4's columns), pure: the strike
// rows call these as they render, so a test can spy on them to see which rows render. Prices: OI,
// IV, Change and LTP; Greeks: Vega, Theta, Gamma and Delta at the web's decimals (GREEK_DP), each
// the server's from the chain poll. Outer to inner, as the call's side reads; the put's side shows
// them inner to outer.
import type { ChainLeg } from '~/market/options/schemas'
import { fmtOi, fmtPrice, fmtSigned, fmtStrike, signOf } from '~/ui/format'
import type { LadderShown } from './copy'
import { GREEK_DP, greekOf } from './model'

/** A cell: its key (in its testID), its words, and the direction of a change (0 for others). */
export type Cell = { key: string; text: string; dir: 1 | -1 | 0 }

/** A leg's change on the day: its LTP less the previous close; undefined without both. */
export function legChange(leg: ChainLeg): number | undefined {
  return leg.prev_close > 0 && !leg.ltpMissing ? leg.ltp - leg.prev_close : undefined
}

/** A leg's cells in `view`, outer to inner: four, or both views' eight, the Greeks outermost. */
export function legCells(leg: ChainLeg, view: LadderShown): Cell[] {
  if (view === 'both') return [...legCells(leg, 'greeks'), ...legCells(leg, 'price')]
  if (view === 'greeks') {
    return (['vega', 'theta', 'gamma', 'delta'] as const).map((g) => ({
      key: g,
      text: fmtPrice(greekOf(leg, g), GREEK_DP[g]),
      dir: 0,
    }))
  }
  const change = legChange(leg)
  return [
    { key: 'oi', text: fmtOi(leg.oi), dir: 0 },
    { key: 'iv', text: fmtPrice(greekOf(leg, 'iv'), GREEK_DP.iv), dir: 0 },
    { key: 'change', text: fmtSigned(change), dir: signOf(change) },
    { key: 'ltp', text: leg.ltpMissing ? '--' : fmtPrice(leg.ltp), dir: 0 },
  ]
}

/** A strike as the strike column says it: `24,550`, or `83.25`. */
export function strikeText(strike: number): string {
  return fmtStrike(strike)
}
