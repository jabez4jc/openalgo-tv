// The option chain at TV size (Milestone 3, task 8; TV design 5.4; Review Focus 1): the fullest
// ladder row, measured in Roboto at the size it is drawn at, fits its columns, and the screen's
// rows fit the content box (864 x 486 dp inside the safe area). Jest lays nothing out, so the
// layout is the arithmetic in layout.ts.
import { focus, type } from '~/ui/tokens'
import { CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import { textWidth } from '../../../test/helpers/textWidth'
import {
  CHAIN_ROWS,
  CHAIN_TEXT,
  chainLayout,
  HALF_PADDING,
  LADDER_COL_GAP,
  LADDER_COLS,
  LADDER_ROW_GAP,
  LADDER_ROW_H,
  LADDER_ROWS_SHOWN,
  STRIKE_COL,
} from './layout'

test('the fullest ladder row fits', () => {
  expect(LADDER_ROWS_SHOWN).toBe(7)
  expect(LADDER_ROW_H).toBe(38)
  expect(LADDER_COLS).toEqual([68, 68, 94, 94])
  expect(STRIKE_COL).toBe(96)
  // every value at type.body (20 sp), never below type.caption (16 sp)
  expect(CHAIN_TEXT.value).toBe(type.body)
  expect(Math.min(...Object.values(CHAIN_TEXT))).toBeGreaterThanOrEqual(type.caption)

  // Prices, outer to inner: OI, IV, Change, LTP; Greeks: Vega, Theta, Gamma, Delta
  const prices = ['12.5Cr', '245.67', '+1,234.50', '12,345.65']
  const greeks = ['99.99', '-99.99', '0.0012', '-0.5000']
  for (const cells of [prices, greeks]) {
    cells.forEach((cell, i) => {
      const width = textWidth(cell, CHAIN_TEXT.value)
      expect({ cell, fits: width <= (LADDER_COLS[i] as number) }).toEqual({ cell, fits: true })
    })
  }
  expect(textWidth('12,345.50', CHAIN_TEXT.value)).toBeLessThanOrEqual(STRIKE_COL)

  const l = chainLayout()
  // a half: its columns and their gaps, inside its padding and its ring
  expect(l.halfInner.width).toBe(
    LADDER_COLS.reduce((a, b) => a + b, 0) + (LADDER_COLS.length - 1) * LADDER_COL_GAP,
  )
  expect(l.halfInner.height).toBe(lineOf(CHAIN_TEXT.value))
  expect(l.half.width).toBe(l.halfInner.width + 2 * (focus.ringWidth + HALF_PADDING.x))
  expect(l.half.height).toBe(l.halfInner.height + 2 * (focus.ringWidth + HALF_PADDING.y))
  expect(l.half.height).toBe(LADDER_ROW_H)
  // both halves, the strike column and the window's inset (a focused half's grow is never cut)
  const inset = windowInset(l.half.width, LADDER_ROW_H)
  expect(l.used.width).toBe(2 * l.half.width + STRIKE_COL + 2 * inset.x)
  expect(l.used.width).toBeLessThanOrEqual(CONTENT.width)
  expect(CONTENT).toEqual({ width: 864, height: 486 })

  // the header, the expiry row, the column head, 7 rows, the footer and the hint
  const ladder = 2 * inset.y + LADDER_ROWS_SHOWN * LADDER_ROW_H + 6 * LADDER_ROW_GAP
  expect(CHAIN_ROWS.ladder).toBe(ladder)
  expect(l.used.height).toBe(
    CHAIN_ROWS.header +
      CHAIN_ROWS.expiries +
      CHAIN_ROWS.head +
      ladder +
      CHAIN_ROWS.footer +
      CHAIN_ROWS.hint +
      5 * CHAIN_ROWS.gap,
  )
  expect(l.used.height).toBeLessThanOrEqual(CONTENT.height)
  // the header's words, the column head and the footer at their sizes, within their rows
  expect(CHAIN_ROWS.header).toBe(44)
  expect(CHAIN_ROWS.expiries).toBe(36)
  expect(CHAIN_ROWS.head).toBeGreaterThanOrEqual(lineOf(CHAIN_TEXT.head))
  expect(CHAIN_ROWS.footer).toBeGreaterThanOrEqual(lineOf(CHAIN_TEXT.footer))
  expect(CHAIN_ROWS.hint).toBeGreaterThanOrEqual(lineOf(type.caption))
  // the fullest footer fits the content's width in one line
  const footer = 'PCR 1.12 · CE OI 12.5Cr · PE OI 12.5Cr · Updated 10:42:13'
  expect(textWidth(footer.replaceAll('·', '.'), CHAIN_TEXT.footer)).toBeLessThanOrEqual(
    l.used.width,
  )
})
