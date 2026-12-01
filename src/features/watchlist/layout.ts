// The watchlist at TV size (Milestone 3, task 4; TV design 5.2's rows and tiles), by arithmetic
// from the content box and the tokens: Jest lays nothing out, so the layout test measures the
// fullest tile against these numbers in Roboto.
// - The rows, top to bottom inside 864 x 486 dp: the tabs (36 dp of dense pills), the list line
//   (32 dp), the tiles and the panel (370 dp), the hint line (24 dp), 8 dp between them.
// - The tiles take two thirds of the width after a 16 dp gap, the panel one third. Three rows of
//   three tiles, 8 dp apart, inside the window's inset (a focused tile's grow is never cut): a tile
//   is about 180 x 116 dp, its inside about 166 x 102 dp within the 3 dp ring and 4 dp padding.
import { densePill, focus, spacing, type } from '~/ui/tokens'
import { type Box, CONTENT } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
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
/** Inside the panel's frame. */
export const PANEL_PADDING = spacing.sm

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
