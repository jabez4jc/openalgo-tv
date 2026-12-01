// The depth panel's numbers (Milestone 3, task 6; TV design 5.2's depth panel): the ladder's rows
// and their bars, whether a book has a level to show, Buy's share of the day's totals, and the
// panel's one sentence. Pure, so the panel and its tests share them. Task 6b: a level's quantity
// as the ladder's narrow column holds it (levelQty).
// `ladderRows` is the phone's (openalgo-mobile 77b8a83, src/features/depth/model.ts), changed for
// the TV: a level priced 0 (a broker's padding, S12) is dropped, and a bar is a level's quantity
// over the largest on either side, so the two sides read on one scale across the panel.
import type { DepthLevel } from '~/core/realtime/protocol'

/** No priced depth tick for this long while the feed is live: one REST depth read. */
export const DEPTH_STREAM_WAIT_MS = 2_000
/** Levels a side: the socket's mode 3 at depth 5, and the rows the panel draws. */
export const DEPTH_LEVELS = 5

export type LadderRow = { price: number; quantity: number; orders?: number; share: number }

type Book = { buy: readonly DepthLevel[]; sell: readonly DepthLevel[] }

const pricedOf = (levels: readonly DepthLevel[]): DepthLevel[] => levels.filter((l) => l.price > 0)

/**
 * Up to `n` priced levels a side, best first; `share` is a level's quantity over the largest
 * shown on either side (0 when none has a quantity).
 */
export function ladderRows(
  depth: Book | undefined,
  n: number,
): { bids: LadderRow[]; asks: LadderRow[] } {
  const bids = pricedOf(depth?.buy ?? []).slice(0, n)
  const asks = pricedOf(depth?.sell ?? []).slice(0, n)
  const top = Math.max(0, ...bids.map((l) => l.quantity), ...asks.map((l) => l.quantity))
  const row = (l: DepthLevel): LadderRow => ({
    price: l.price,
    quantity: l.quantity,
    ...(l.orders !== undefined ? { orders: l.orders } : {}),
    share: top > 0 ? l.quantity / top : 0,
  })
  return { bids: bids.map(row), asks: asks.map(row) }
}

/** The book has at least one level with a price: one of five price-0 levels a side is no book. */
export function hasPricedLevel(depth?: Book): boolean {
  if (depth === undefined) return false
  return depth.buy.some((l) => l.price > 0) || depth.sell.some((l) => l.price > 0)
}

const usable = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n)

/** Buy's share of the day's total buy and sell quantity, 0 to 1; null without both, or both 0. */
export function buyShare(totalBuy?: number, totalSell?: number): number | null {
  if (!usable(totalBuy) || !usable(totalSell) || totalBuy < 0 || totalSell < 0) return null
  const all = totalBuy + totalSell
  return all > 0 ? totalBuy / all : null
}

/** The units a level's quantity is read in, largest first: crore, lakh, thousand. */
const LEVEL_UNITS = [
  [1e7, 'Cr'],
  [1e5, 'L'],
  [1e3, 'K'],
] as const
/**
 * The largest quantity a level shows: 99 crore. A wider figure does not fit the ladder's column,
 * and no exchange's book holds that much at one price.
 */
export const LEVEL_QTY_MAX = 99e7

/**
 * A level's quantity in the ladder (task 6b): exact below 1,000, else two figures and the Indian
 * unit (`1.2K`, `46K`, `1.2L`, `13L`, `1.5Cr`, `99Cr`), rounded, and carried to the next unit when
 * it rounds up to it (99,950 is `1.0L`, never `100.0K`). Never wider than `9.9Cr`, so it always fits
 * beside the widest price (the layout test computes it). A negative is 0; no number is `--`.
 * `fmtOi`'s widest outputs (`100.0K`, `10.00L`, `100.0L`, and the crores without a bound) did not.
 */
export function levelQty(n?: number): string {
  if (!usable(n)) return '--'
  const q = Math.min(Math.max(Math.round(n), 0), LEVEL_QTY_MAX)
  if (q < 1_000) return String(q)
  // two significant figures
  const step = 10 ** (Math.floor(Math.log10(q)) - 1)
  const r = Math.round(q / step) * step
  for (const [size, unit] of LEVEL_UNITS) {
    if (r < size) continue
    const v = r / size
    return `${v < 10 ? v.toFixed(1) : v.toFixed(0)}${unit}`
  }
  return String(r)
}

/** An index exchange (`NSE_INDEX`, `BSE_INDEX`, `MCX_INDEX`): indices have no book. */
export function isIndex(exchange: string): boolean {
  return /_INDEX$/.test(exchange)
}

/** The panel's one sentence, by its precedence (design 5.2); null when it has nothing to say. */
export type DepthLine = 'index' | 'closed' | 'noDepth' | 'readFailed' | null

/** Index over closed, closed over no depth, no depth over a failed read. */
export function depthLine(f: {
  index: boolean
  closed: boolean
  noDepth: boolean
  readFailed: boolean
}): DepthLine {
  if (f.index) return 'index'
  if (f.closed) return 'closed'
  if (f.noDepth) return 'noDepth'
  if (f.readFailed) return 'readFailed'
  return null
}
