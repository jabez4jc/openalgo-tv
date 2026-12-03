// The watchlist at TV size (Milestone 3, task 4; TV design 5.2's rows and tiles), by arithmetic
// from the content box and the tokens: Jest lays nothing out, so the layout test measures the
// fullest tile against these numbers in Roboto.
// - The rows, top to bottom inside 864 x 486 dp: the tabs (36 dp of dense pills), the list line
//   (32 dp), the tiles and the panel (370 dp), the hint line (24 dp), 8 dp between them.
// - The tiles take two thirds of the width after a 16 dp gap, the panel one third. Three rows of
//   three tiles, 8 dp apart, inside the window's inset (a focused tile's grow is never cut): a tile
//   is about 180 x 116 dp, its inside about 166 x 102 dp within the 3 dp ring and 4 dp padding.
// - The depth panel (task 6), inside its 8 dp padding, about 267 x 354 dp: the header, the live
//   price and the day's change (task 6b), the status line, the ladder (Buy and Sell with their
//   totals over the ratio bar, then 5 levels), three rows of stats and the circuit line, 2 dp
//   between them, all at type.caption but the price, at type.body. A level's two halves are 16 dp
//   apart in the middle (task 6b), so the bid and ask prices never read as one run of digits.
import { densePill, focus, spacing, type } from '~/ui/tokens'
import { type Box, CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import { DEPTH_LEVELS } from './depth'
import { TILE_COLUMNS, TILE_ROWS_SHOWN } from './model'

/** The screen's rows, in dp, and the gap between them. */
export const WATCHLIST_ROWS = {
  tabs: densePill.height,
  line: 32,
  grid: 370,
  hint: 24,
  gap: spacing.sm,
} as const
/** Between the tiles and the panel. */
export const PANEL_GAP = spacing.md
/** Between two tiles, across and down. */
export const TILE_GAP = spacing.sm
/** Inside a tile's ring. */
export const TILE_PADDING = spacing.xs
/**
 * The tile's resting edge in the day's colour (design 5.2's "thin edge"), drawn just inside the
 * ring's place, which stays clear at rest: the 3 dp focus ring is three times as heavy (5.0.3).
 * It lies over the padding, so the inside is the same with or without it.
 */
export const TILE_EDGE = 1
/** The day's range bar under a tile's lines. */
export const RANGE_BAR_HEIGHT = 4
/** Inside the panel's frame: its edge and the space inside it, together. */
export const PANEL_PADDING = spacing.sm
/** The panel's edge, drawn in the 8 dp of its padding (so its inside is the same with it). */
export const PANEL_EDGE = 1

/** The depth panel's words, every one at the hint line's size (design 5.2), but the price. */
export const DEPTH_TEXT = type.caption
/** The live price under the header, large (design 5.2: "the symbol, price and change"; task 6b). */
export const DEPTH_PRICE_TEXT = type.body
/** Between the price and the change beside it. */
export const QUOTE_GAP = spacing.sm
const DEPTH_LINE = lineOf(DEPTH_TEXT)
/** The depth panel's rows, in dp, top to bottom. */
export const DEPTH_ROWS = {
  /** The name and the contract, bold. */
  header: DEPTH_LINE,
  /** The live price, bold at DEPTH_PRICE_TEXT, and the day's change with its percentage. */
  quote: lineOf(DEPTH_PRICE_TEXT),
  /** The sentence on the left, the time of the last update on the right. */
  status: DEPTH_LINE,
  /** The ladder's head (the owner's sketch): 'Qty  Bid' over the bids, 'Ask  Qty' over the asks. */
  head: DEPTH_LINE,
  /** A level: its line, with its quantity bar 1 dp in from its top and bottom. */
  level: DEPTH_LINE,
  /** Under the levels, one line: Buy and its total, the ratio bar, Sell and its total. */
  totals: DEPTH_LINE,
  /** The ratio bar's height, on the totals line between the two totals. */
  ratio: 6,
  /** A row of two stats cells, each a label over its value. */
  stats: 2 * DEPTH_LINE,
  circuit: DEPTH_LINE,
} as const
/** Between the panel's blocks (the ladder's head, levels and totals line have none between them). */
export const DEPTH_GAP = 2
/** The levels; a sentence that replaces them (index, no depth, read failed) takes this place. */
export const LEVELS_HEIGHT = DEPTH_LEVELS * DEPTH_ROWS.level
/**
 * The ladder, as the owner's sketch draws it (design 5.2): the head, the levels, then Buy, the
 * ratio bar and Sell on one line under them (final review (a)).
 */
export const LADDER_HEIGHT = DEPTH_ROWS.head + LEVELS_HEIGHT + DEPTH_ROWS.totals
/** The ratio bar's room on the totals line at the widest totals (the layout test checks it). */
export const RATIO_MIN = 80
/** Between a level's quantity and its price, at least. */
export const DEPTH_COLUMN_GAP = spacing.xs
/** Between the bid half and the ask half of a level: the bid price and the ask price, apart. */
export const DEPTH_MIDDLE = spacing.md
/** Rows of stats: Open and High, Low and Prev close, Volume and ATP. */
export const STATS_ROWS = 3
/** Between the two cells of a stats row. */
export const STATS_GAP = spacing.sm
/** Between Buy's total and Sell's, at least. */
export const TOTALS_GAP = spacing.sm

/**
 * A level's half in a row `width` wide: the bid's quantity at its outer edge and its price at the
 * middle, the ask's the other way round, `DEPTH_MIDDLE` between the halves.
 */
export function depthHalf(width: number): number {
  return (width - DEPTH_MIDDLE) / 2
}

/** A stats cell's width in a row `width` wide: half, less half the gap. */
export function statsCell(width: number): number {
  return (width - STATS_GAP) / 2
}

/** A tile's four lines: the name, the detail, the live price large, the change. */
export const TILE_TEXT = {
  name: type.body,
  detail: type.caption,
  price: type.heading,
  change: type.caption,
} as const

export type WatchlistLayout = { tile: Box; tileInner: Box; panel: Box; panelInner: Box }

/** The tile and the panel at TV size, and their insides. */
export function watchlistLayout(): WatchlistLayout {
  const room = CONTENT.width - PANEL_GAP
  const panel = { width: room / 3, height: WATCHLIST_ROWS.grid }
  const tiles = room - panel.width
  // The window's inset is half a focused tile's grow, so it and the tile's size depend on each
  // other: from the size without an inset, a few passes settle them.
  let width = (tiles - (TILE_COLUMNS - 1) * TILE_GAP) / TILE_COLUMNS
  let height = (WATCHLIST_ROWS.grid - (TILE_ROWS_SHOWN - 1) * TILE_GAP) / TILE_ROWS_SHOWN
  for (let pass = 0; pass < 3; pass++) {
    const inset = windowInset(width, height)
    width = (tiles - 2 * inset.x - (TILE_COLUMNS - 1) * TILE_GAP) / TILE_COLUMNS
    height =
      (WATCHLIST_ROWS.grid - 2 * inset.y - (TILE_ROWS_SHOWN - 1) * TILE_GAP) / TILE_ROWS_SHOWN
  }
  const edge = 2 * (focus.ringWidth + TILE_PADDING)
  return {
    tile: { width, height },
    tileInner: { width: width - edge, height: height - edge },
    panel,
    panelInner: {
      width: panel.width - 2 * PANEL_PADDING,
      height: panel.height - 2 * PANEL_PADDING,
    },
  }
}
