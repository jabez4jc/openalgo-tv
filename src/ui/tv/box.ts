// The TV's content box and line heights, for the screens that lay out by arithmetic (Milestone 3,
// task 4; TV design 5 and 5.0): the 960 x 540 dp screen inside the safe area, and a line of text at
// 1.2 times its size, rounded up. The watchlist and the option chain size their rows from these,
// and their layout tests measure the fullest rows against them.
import { spacing } from '../tokens'

/** A width and a height, in dp. */
export type Box = { width: number; height: number }

/** The TV's screen in dp (Android TV at 1080p, density 2). */
const SCREEN: Box = { width: 960, height: 540 }

/** The content box: the screen less the safe area, 48 dp at the sides, 27 dp top and bottom. */
export const CONTENT: Box = {
  width: SCREEN.width - 2 * spacing.safeX,
  height: SCREEN.height - 2 * spacing.safeY,
}

/** A line's height for text of `size` sp: 1.2 times it, rounded up (a hair of float error ignored). */
export function lineOf(size: number): number {
  return Math.ceil(1.2 * size - 1e-9)
}
