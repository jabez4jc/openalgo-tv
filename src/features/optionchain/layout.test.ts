// The option chain at TV size (Milestone 3, task 8; TV design 5.4; Review Focus 1): the fullest
// ladder row, measured in Roboto at the size it is drawn at, fits its columns, and the screen's
// rows fit the content box (864 x 486 dp inside the safe area). Jest lays nothing out, so the
// layout is the arithmetic in layout.ts.
import { focus, spacing, type } from '~/ui/tokens'
import { CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import { flexRow, textWidth } from '../../../test/helpers/textWidth'
import {
  CHAIN_ROWS,
  CHAIN_TEXT,
  chainLayout,
  HALF_PADDING,
  HEADER,
  LADDER_COL_GAP,
  LADDER_COLS,
  LADDER_INSET,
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

// The header is bounded (task 8b): the longest underlying chainTargetOf accepts (40 characters)
// gives up width, its label ending in an ellipsis, while the fullest spot, its change and the view
// pill keep theirs, all within the 864 dp content box. The spot's price is bold: Roboto Bold's
// glyphs are allowed 10% over Regular's, whose widths textWidth has.
test("the fullest header fits 864 dp: 'Underlying: ' and 40 characters give up width; the spot, its change and View: Greeks keep theirs", () => {
  expect(HEADER.gap).toBe(spacing.md)
  expect(HEADER.spotGap).toBe(spacing.sm)
  // a header pill's sides: TvButton's padding and the ring
  expect(HEADER.pillSides).toBe(2 * (spacing.md + focus.ringWidth))
  const room = CONTENT.width - 2 * LADDER_INSET.x
  const pill = (words: string) => textWidth(words, CHAIN_TEXT.header) + HEADER.pillSides
  const long = `Underlying: ${'W'.repeat(40)}`
  const spot =
    1.1 * textWidth('85,123.45', CHAIN_TEXT.header) +
    HEADER.spotGap +
    textWidth('+1,234.50 (+1.47%)', CHAIN_TEXT.header)
  const view = pill('View: Greeks')
  // Underlying, the spot with its change, the room between, View: four parts, three gaps
  const free = room - 3 * HEADER.gap
  const widths = flexRow(
    [
      { basis: pill(long), shrink: 1, min: HEADER.pillSides },
      { basis: spot, shrink: 0, min: spot },
      { basis: 0, shrink: 1, min: 0 },
      { basis: view, shrink: 0, min: view },
    ],
    free,
  )
  expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(free + 0.01)
  expect(widths[1]).toBe(spot)
  expect(widths[3]).toBe(view)
  // the 40 characters end in an ellipsis
  expect(widths[0]).toBeLessThan(pill(long))
  // and the longest index underlying still reads whole beside the fullest spot
  expect(widths[0]).toBeGreaterThanOrEqual(pill('Underlying: NIFTYNXT50'))
  expect(widths[0]).toBeGreaterThanOrEqual(pill('Underlying: BAJAJ-AUTO'))
})
