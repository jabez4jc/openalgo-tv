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
  chainFit,
  colsOf,
  HALF_PADDING,
  HEADER,
  LADDER_COL_GAP,
  LADDER_COLS,
  LADDER_ROW_GAP,
  LADDER_ROW_H,
  MONITOR_FIT,
  STRIKE_COL,
  TIZEN_TV_FIT,
  TIZEN_TV_SIDES,
  TV_FIT,
} from './layout'

test('the fullest ladder row fits', () => {
  expect(TV_FIT.rows).toBe(7)
  expect(TV_FIT.both).toBe(false)
  // the chain asks for 3 strikes either side of the ATM: its 7 strikes fill the 7 rows
  expect(TV_FIT.strikes).toBe(3)
  expect(chainFit(CONTENT)).toEqual(TV_FIT)
  expect(colsOf('price')).toEqual(LADDER_COLS)
  expect(colsOf('greeks')).toEqual(LADDER_COLS)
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

  const l = TV_FIT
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
  expect(l.inset).toEqual(inset)
  expect(l.used.width).toBe(2 * l.half.width + STRIKE_COL + 2 * inset.x)
  expect(l.used.width).toBeLessThanOrEqual(CONTENT.width)
  expect(CONTENT).toEqual({ width: 864, height: 486 })

  // the header, the expiry row, the column head, 7 rows, the footer and the hint
  const ladder = 2 * inset.y + 7 * LADDER_ROW_H + 6 * LADDER_ROW_GAP
  expect(l.ladder).toBe(ladder)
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
  const room = CONTENT.width - 2 * TV_FIT.inset.x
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

// Monitor size (Tizen design D6; contributor, 10 Dec 2026: "20 rows, both views"): 1920 x 1080 dp at 1x
// less the safe area. The ladder takes the height the other rows leave, and a half shows the Greeks
// and the prices side by side, each column at its view's width, so the fullest row of each fits.
test('Monitor size: 20 rows, the Greeks and the prices side by side, within 1824 x 1026 dp', () => {
  const box = { width: 1920 - 2 * spacing.safeX, height: 1080 - 2 * spacing.safeY }
  expect(box).toEqual({ width: 1824, height: 1026 })
  const f = MONITOR_FIT
  expect(chainFit(box)).toEqual(f)
  expect(f.rows).toBe(20)
  expect(f.both).toBe(true)
  // 9 strikes either side of the ATM: 19 strikes and the spot's row fill the 20 rows
  expect(f.strikes).toBe(9)
  for (const fit of [TV_FIT, f]) {
    expect(2 * fit.strikes + 1).toBeLessThanOrEqual(fit.rows)
    expect(2 * (fit.strikes + 1) + 1).toBeGreaterThan(fit.rows)
  }

  // a half, outer to inner: Vega, Theta, Gamma, Delta, then OI, IV, Change, LTP
  const cols = colsOf('both')
  expect(cols).toEqual([...LADDER_COLS, ...LADDER_COLS])
  const greeks = ['99.99', '-99.99', '0.0012', '-0.5000']
  const prices = ['12.5Cr', '245.67', '+1,234.50', '12,345.65']
  ;[...greeks, ...prices].forEach((cell, i) => {
    const fits = textWidth(cell, CHAIN_TEXT.value) <= (cols[i] as number)
    expect({ cell, fits }).toEqual({ cell, fits: true })
  })
  expect(f.halfInner.width).toBe(
    cols.reduce((a, b) => a + b, 0) + (cols.length - 1) * LADDER_COL_GAP,
  )
  expect(f.half.width).toBe(f.halfInner.width + 2 * (focus.ringWidth + HALF_PADDING.x))
  expect(f.half.height).toBe(LADDER_ROW_H)
  expect(f.inset).toEqual(windowInset(f.half.width, LADDER_ROW_H))
  expect(f.used.width).toBe(2 * f.half.width + STRIKE_COL + 2 * f.inset.x)
  expect(f.used.width).toBeLessThanOrEqual(box.width)
  // TV size's 864 dp holds one view's halves, not both
  expect(f.used.width).toBeGreaterThan(CONTENT.width)

  // the other rows as at TV size, and the ladder's 20 rows in the height they leave; 21 would not fit
  expect(f.ladder).toBe(2 * f.inset.y + 20 * LADDER_ROW_H + 19 * LADDER_ROW_GAP)
  expect(f.used.height).toBe(TV_FIT.used.height - TV_FIT.ladder + f.ladder)
  expect(f.used.height).toBeLessThanOrEqual(box.height)
  expect(f.used.height + LADDER_ROW_H + LADDER_ROW_GAP).toBeGreaterThan(box.height)
})

// Samsung at TV size (contributor, 10 Dec 2026: "the option chain can use the full page width
// available"): a monitor shows the whole picture, so the chain keeps only TIZEN_TV_SIDES of the safe
// area at the sides, and every column of a half widens by the same dp until one more would not fit.
// Android TV keeps the 48 dp safe area and the columns' TV widths (TV_FIT).
test('Samsung at TV size: the same 7 rows, every column widened to fill 944 dp', () => {
  expect(TIZEN_TV_SIDES).toBe(spacing.sm)
  const box = { width: 960 - 2 * TIZEN_TV_SIDES, height: CONTENT.height }
  expect(box.width).toBe(944)
  const f = TIZEN_TV_FIT
  expect(chainFit(box, true)).toEqual(f)
  expect({ rows: f.rows, strikes: f.strikes, both: f.both }).toEqual({
    rows: TV_FIT.rows,
    strikes: TV_FIT.strikes,
    both: false,
  })
  expect(f.cols).toEqual([80, 80, 106, 106])
  const more = (f.cols[0] as number) - (LADDER_COLS[0] as number)
  expect(f.cols).toEqual(LADDER_COLS.map((c) => c + more))
  expect(f.halfInner.width).toBe(
    f.cols.reduce((a, b) => a + b, 0) + (f.cols.length - 1) * LADDER_COL_GAP,
  )
  expect(f.half.width).toBe(f.halfInner.width + 2 * (focus.ringWidth + HALF_PADDING.x))
  expect(f.inset).toEqual(windowInset(f.half.width, LADDER_ROW_H))
  expect(f.used.width).toBe(2 * f.half.width + STRIKE_COL + 2 * f.inset.x)
  expect(f.used.width).toBeLessThanOrEqual(box.width)
  // one dp more in each column would not fit
  const wider = f.half.width + f.cols.length
  expect(2 * wider + STRIKE_COL + 2 * windowInset(wider, LADDER_ROW_H).x).toBeGreaterThan(box.width)
  expect(f.used.height).toBe(TV_FIT.used.height)

  // without filling, the columns keep their widths at every size
  expect(TV_FIT.cols).toEqual(LADDER_COLS)
  expect(MONITOR_FIT.cols).toEqual(colsOf('both'))
  expect(chainFit(box).cols).toEqual(LADDER_COLS)
})
