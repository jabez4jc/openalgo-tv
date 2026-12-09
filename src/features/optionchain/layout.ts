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
// - At Monitor size (Tizen design D6; contributor, 10 Dec 2026: "20 rows, both views") the same rows and
//   columns lay out in 1824 x 1026 dp at 1x: the ladder takes the height the other rows leave (20
//   rows), and a half shows the Greeks and the prices side by side (eight columns), so there is no
//   view to switch. `chainFit` works out both from the content box: TV_FIT and MONITOR_FIT, with
//   the strikes either side of the ATM each asks the server for, as many as its rows hold.
// - Samsung at TV size (contributor, 10 Dec 2026: "the option chain can use the full page width
//   available") keeps TIZEN_TV_SIDES of the side safe area, and every column of a half widens by
//   the same dp until one more would not fit (TIZEN_TV_FIT). Android TV keeps TV_FIT.
import { densePill, focus, spacing, type } from '~/ui/tokens'
import { type Box, CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import type { LadderShown } from './copy'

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

/** A half's columns in what it shows, outer to inner: both views' are the Greeks', then the prices'. */
export function colsOf(shown: LadderShown): readonly number[] {
  return shown === 'both' ? [...LADDER_COLS, ...LADDER_COLS] : LADDER_COLS
}

/** A half of `cols`: its columns and their gaps, inside its padding and its ring. */
function halfOf(cols: readonly number[]): { half: Box; halfInner: Box } {
  const halfInner: Box = {
    width: cols.reduce((a, b) => a + b, 0) + (cols.length - 1) * LADDER_COL_GAP,
    height: lineOf(CHAIN_TEXT.value),
  }
  return {
    halfInner,
    half: {
      width: halfInner.width + 2 * (focus.ringWidth + HALF_PADDING.x),
      height: halfInner.height + 2 * (focus.ringWidth + HALF_PADDING.y),
    },
  }
}

/** The screen's rows but the ladder, in dp, and the gap between them. */
export const CHAIN_ROWS = {
  header: 44,
  expiries: densePill.height,
  head: lineOf(CHAIN_TEXT.head),
  footer: lineOf(CHAIN_TEXT.footer),
  hint: 24,
  gap: spacing.sm,
} as const

/** The rows but the ladder, and the five gaps between the six rows. */
const OTHER_ROWS =
  CHAIN_ROWS.header +
  CHAIN_ROWS.expiries +
  CHAIN_ROWS.head +
  CHAIN_ROWS.footer +
  CHAIN_ROWS.hint +
  5 * CHAIN_ROWS.gap

/** The chain in a content box (see the head of this file). */
export type ChainFit = {
  /** Ladder rows on screen at once. */
  rows: number
  /**
   * Strikes either side of the ATM the chain asks the server for (contributor, 10 Dec 2026): as many as
   * the rows hold strikes, 3 at TV size and 9 at Monitor's. The spot's row is one more: Monitor's
   * 20 rows hold it too, and at TV size the farthest strike on one side is a press away.
   */
  strikes: number
  /** The Greeks and the prices side by side; else one view at a time. */
  both: boolean
  /** A half's columns, outer to inner, in dp: `colsOf` the view, widened when the chain fills. */
  cols: readonly number[]
  half: Box
  halfInner: Box
  /** The ladder window's inset: what a focused half grows by on each side. */
  inset: { x: number; y: number }
  /** The ladder's height. */
  ladder: number
  /** What the screen's rows use of the content box. */
  used: Box
}

/** The ladder's width for halves of `half`: two halves, the strike column and the window's inset. */
const ladderWidth = (half: Box) =>
  2 * half.width + STRIKE_COL + 2 * windowInset(half.width, LADDER_ROW_H).x

/**
 * The chain in `content`: both views side by side when their halves fit its width, and as many
 * ladder rows as its height leaves after the other rows. With `fill`, every column is widened by
 * the same dp while the ladder still fits the width.
 */
export function chainFit(content: Box, fill = false): ChainFit {
  const both = ladderWidth(halfOf(colsOf('both')).half) <= content.width
  const wider = (cs: readonly number[]) => cs.map((c) => c + 1)
  let cols = colsOf(both ? 'both' : 'price')
  while (fill && ladderWidth(halfOf(wider(cols)).half) <= content.width) cols = wider(cols)
  const { half, halfInner } = halfOf(cols)
  const inset = windowInset(half.width, LADDER_ROW_H)
  const room = content.height - OTHER_ROWS - 2 * inset.y + LADDER_ROW_GAP
  const rows = Math.max(1, Math.floor(room / (LADDER_ROW_H + LADDER_ROW_GAP)))
  const ladder = 2 * inset.y + rows * LADDER_ROW_H + (rows - 1) * LADDER_ROW_GAP
  return {
    rows,
    strikes: Math.floor((rows - 1) / 2),
    both,
    cols,
    half,
    halfInner,
    inset,
    ladder,
    used: { width: ladderWidth(half), height: OTHER_ROWS + ladder },
  }
}

/** The TV's chain (Android TV, and Tizen at TV size): 864 x 486 dp, 7 rows, one view at a time. */
export const TV_FIT = chainFit(CONTENT)
/** Samsung at TV size keeps 8 dp of the side safe area: a monitor shows the whole picture. */
export const TIZEN_TV_SIDES = spacing.sm
/** Samsung at TV size: 944 x 486 dp, 7 rows, one view at a time, the columns widened to fill. */
export const TIZEN_TV_FIT = chainFit(
  { width: 960 - 2 * TIZEN_TV_SIDES, height: CONTENT.height },
  true,
)
/** Tizen's Monitor size: 1920 x 1080 at 1x less the safe area, 20 rows, both views. */
export const MONITOR_FIT = chainFit({
  width: 1920 - 2 * spacing.safeX,
  height: 1080 - 2 * spacing.safeY,
})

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
