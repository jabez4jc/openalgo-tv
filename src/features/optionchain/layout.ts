// The option chain at TV size (Milestone 3, task 8; TV design 5.4's layout), by arithmetic from the
// content box and the tokens: Jest lays nothing out, so the layout test measures the fullest ladder
// row against these numbers in Roboto.
// - The rows, top to bottom inside 864 x 486 dp: the header (44 dp), the expiry row (36 dp of dense
//   pills), the column head (a caption line), the ladder (7 rows of 38 dp, 4 dp apart, inside the
//   window's inset), the footer (a caption line) and the hint line (24 dp), 8 dp between them.
// - A ladder row is a call half and a put half around a 96 dp strike column. A half is its four
//   columns (68, 68, 94 and 94 dp outer to inner, 6 dp apart) inside 8 dp of side padding, 4 dp top
//   and bottom, and the 3 dp ring: 364 x 38 dp. Two halves, the strike column and the inset a
//   focused half's grow needs are 844 dp of the 864.
// - The header (task 8b) is bounded: Underlying gives up width to the spot, its change and the
//   view pill, so the fullest header fits the 864 dp (layout.test.ts measures it in Roboto).
import { densePill, focus, spacing, type } from '~/ui/tokens'
import { type Box, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'

/** Ladder rows on screen at once. */
export const LADDER_ROWS_SHOWN = 7
/** A ladder row's height: a line of body text in its padding and ring. */
export const LADDER_ROW_H = 38
/** Between two ladder rows. */
export const LADDER_ROW_GAP = spacing.xs
/** A half's columns, outer to inner, in dp. */
export const LADDER_COLS = [68, 68, 94, 94] as const
/** Between two columns of a half. */
export const LADDER_COL_GAP = 6
/** The strike column between the halves. */
export const STRIKE_COL = 96
/** Inside a half's ring. */
export const HALF_PADDING = { x: spacing.sm, y: spacing.xs } as const

/** The text sizes: values at body size, the heads and the footer at caption, none below 16 sp. */
export const CHAIN_TEXT = {
  value: type.body,
  head: type.caption,
  footer: type.caption,
  header: type.body,
} as const

const HALF_INNER: Box = {
  width: LADDER_COLS.reduce((a, b) => a + b, 0) + (LADDER_COLS.length - 1) * LADDER_COL_GAP,
  height: lineOf(CHAIN_TEXT.value),
}
const HALF: Box = {
  width: HALF_INNER.width + 2 * (focus.ringWidth + HALF_PADDING.x),
  height: HALF_INNER.height + 2 * (focus.ringWidth + HALF_PADDING.y),
}
/** The ladder window's inset: what a focused half grows by on each side. */
export const LADDER_INSET = windowInset(HALF.width, LADDER_ROW_H)

/** The screen's rows, in dp, and the gap between them. */
export const CHAIN_ROWS = {
  header: 44,
  expiries: densePill.height,
  head: lineOf(CHAIN_TEXT.head),
  ladder:
    2 * LADDER_INSET.y +
    LADDER_ROWS_SHOWN * LADDER_ROW_H +
    (LADDER_ROWS_SHOWN - 1) * LADDER_ROW_GAP,
  footer: lineOf(CHAIN_TEXT.footer),
  hint: 24,
  gap: spacing.sm,
} as const

/**
 * The header row (task 8b): Underlying, the spot and its change, the room between, and the view
 * pill, `gap` apart; the spot's price and its change `spotGap` apart. Underlying alone gives up
 * width, its words ending in an ellipsis; `pillSides` is a header pill's padding and ring (TvButton).
 */
export const HEADER = {
  gap: spacing.md,
  spotGap: spacing.sm,
  pillSides: 2 * (spacing.md + focus.ringWidth),
} as const

/** The picker: a side panel over the chain's right, its rows windowed as the search's. */
export const PICKER = {
  width: 360,
  rowHeight: 40,
  rowGap: spacing.xs,
  rowsShown: 7,
} as const

/** A half, its inside, and what the screen's rows use of the content box. */
export function chainLayout(): { half: Box; halfInner: Box; used: Box } {
  const rows = [
    CHAIN_ROWS.header,
    CHAIN_ROWS.expiries,
    CHAIN_ROWS.head,
    CHAIN_ROWS.ladder,
    CHAIN_ROWS.footer,
    CHAIN_ROWS.hint,
  ]
  return {
    half: HALF,
    halfInner: HALF_INNER,
    used: {
      width: 2 * HALF.width + STRIKE_COL + 2 * LADDER_INSET.x,
      height: rows.reduce((a, b) => a + b, 0) + (rows.length - 1) * CHAIN_ROWS.gap,
    },
  }
}
