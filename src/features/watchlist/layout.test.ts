// The watchlist at TV size (Milestone 3, task 4; Review Focus 1; TV design 5.0's text size and
// 5.2's rows): the fullest tile, measured in Roboto, fits its tile, and three rows of tiles with the
// window's inset fit the grid beside a panel a third of the width. Jest lays nothing out, so the
// words are measured with Roboto Regular's advance widths (bold at 1.05 times their Regular width).
// Milestone 3, task 6: the fullest depth panel fits the panel's inside. Task 6b: with the live price
// and the change under the header, the two prices of a level 16 dp apart, and the widest quantity
// the ladder can show, computed.
import { fmtPct, fmtPrice, fmtQty, fmtSigned } from '~/ui/format'
import { focus, spacing, type } from '~/ui/tokens'
import { CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import { textWidth } from '../../../test/helpers/textWidth'
import { DEPTH_COPY } from './copy'
import { DEPTH_LEVELS, levelQty } from './depth'
import {
  DEPTH_COLUMN_GAP,
  DEPTH_GAP,
  DEPTH_MIDDLE,
  DEPTH_PRICE_TEXT,
  DEPTH_ROWS,
  DEPTH_TEXT,
  depthHalf,
  LADDER_HEIGHT,
  LEVELS_HEIGHT,
  PANEL_GAP,
  QUOTE_GAP,
  RANGE_BAR_HEIGHT,
  RATIO_MIN,
  STATS_GAP,
  STATS_ROWS,
  statsCell,
  TILE_GAP,
  TILE_PADDING,
  TILE_TEXT,
  TOTALS_GAP,
  WATCHLIST_ROWS,
  watchlistLayout,
} from './layout'
import { TILE_COLUMNS, TILE_ROWS_SHOWN, tileModel } from './model'

/** Bold words measure about 1.05 times their Regular width in Roboto. */
const bold = (text: string, size: number) => textWidth(text, size) * 1.05

const L = watchlistLayout()

test('the content box is the 960 x 540 dp screen inside the safe area, and a line is 1.2 times its size, rounded up', () => {
  expect(CONTENT).toEqual({ width: 960 - 2 * spacing.safeX, height: 540 - 2 * spacing.safeY })
  expect(CONTENT).toEqual({ width: 864, height: 486 })
  expect(lineOf(type.caption)).toBe(20)
  expect(lineOf(type.body)).toBe(24)
  expect(lineOf(type.heading)).toBe(32)
})

test('the screen rows fill the content box: tabs, the line, the grid and the hint, 8 dp apart', () => {
  expect(WATCHLIST_ROWS).toEqual({ tabs: 36, line: 32, grid: 370, hint: 24, gap: 8 })
  const { tabs, line, grid, hint, gap } = WATCHLIST_ROWS
  expect(tabs + line + grid + hint + 3 * gap).toBe(CONTENT.height)
})

test('the text sizes: the name at body, the detail and the change at caption, the price at heading', () => {
  expect(TILE_TEXT).toEqual({
    name: type.body,
    detail: type.caption,
    price: type.heading,
    change: type.caption,
  })
  // nothing on the screen is below the hint line's size (TV design 5.0)
  for (const size of Object.values(TILE_TEXT)) expect(size).toBeGreaterThanOrEqual(type.caption)
})

test('the fullest tile fits', () => {
  // NFO:BAJAJ-AUTO30DEC2610000CE, named as the tile names it
  const m = tileModel(
    { exchange: 'NFO', symbol: 'BAJAJ-AUTO30DEC2610000CE' },
    undefined,
    Date.UTC(2026, 11, 1, 5, 12, 13),
  )
  expect([m.name, m.detail]).toEqual(['BAJAJ-AUTO', '10000 CE 30 Dec'])
  const inner = L.tileInner.width
  const widths = {
    name: bold(m.name, TILE_TEXT.name),
    detail: textWidth(m.detail, TILE_TEXT.detail),
    // the price is drawn semibold: measured as bold
    price: bold('1,30,000.00', TILE_TEXT.price),
    change: textWidth('-12,345.60 (-10.00%)', TILE_TEXT.change),
  }
  for (const [line, width] of Object.entries(widths)) {
    expect({ line, fits: width <= inner }).toEqual({ line, fits: true })
  }
  // four lines with no gaps between them, and the 4 dp range bar under them
  const height =
    lineOf(TILE_TEXT.name) +
    lineOf(TILE_TEXT.detail) +
    lineOf(TILE_TEXT.price) +
    lineOf(TILE_TEXT.change) +
    RANGE_BAR_HEIGHT
  expect(RANGE_BAR_HEIGHT).toBe(4)
  expect(height).toBeLessThanOrEqual(L.tileInner.height)
})

test("three rows of tiles and the window's inset fit in the 370 dp grid, and the panel is a third of the width after the 16 dp gap", () => {
  expect(PANEL_GAP).toBe(16)
  expect(TILE_GAP).toBe(spacing.sm)
  const tilesWidth = CONTENT.width - PANEL_GAP - L.panel.width
  // the panel: one third of what is left after the gap, and the grid's height
  expect(L.panel.width).toBeCloseTo((CONTENT.width - PANEL_GAP) / 3, 6)
  expect(tilesWidth).toBeCloseTo((2 * (CONTENT.width - PANEL_GAP)) / 3, 6)
  expect(L.panel.height).toBe(WATCHLIST_ROWS.grid)
  // the window clips inset by half a focused tile's grow on each side
  const inset = windowInset(L.tile.width, L.tile.height)
  expect(inset.x).toBeGreaterThanOrEqual((L.tile.width * (focus.scale - 1)) / 2)
  expect(inset.y).toBeGreaterThanOrEqual((L.tile.height * (focus.scale - 1)) / 2)
  const across = 2 * inset.x + TILE_COLUMNS * L.tile.width + (TILE_COLUMNS - 1) * TILE_GAP
  const down = 2 * inset.y + TILE_ROWS_SHOWN * L.tile.height + (TILE_ROWS_SHOWN - 1) * TILE_GAP
  expect(across).toBeLessThanOrEqual(tilesWidth + 1e-9)
  expect(down).toBeLessThanOrEqual(WATCHLIST_ROWS.grid)
  // a focused tile's grow never reaches its neighbour's edge
  expect((L.tile.width * (focus.scale - 1)) / 2).toBeLessThan(TILE_GAP)
  // about 180 x 116 dp, and inside the 3 dp ring and 4 dp padding about 166 x 102 dp (design 5.2)
  expect(Math.round(L.tile.width)).toBe(180)
  expect(L.tile.height).toBe(116)
  const edge = 2 * (focus.ringWidth + TILE_PADDING)
  expect(TILE_PADDING).toBe(4)
  expect(L.tileInner).toEqual({ width: L.tile.width - edge, height: L.tile.height - edge })
  expect(Math.round(L.tileInner.width)).toBe(166)
  expect(L.tileInner.height).toBe(102)
  // the panel's inside: its 8 dp padding all round
  expect(L.panelInner).toEqual({
    width: L.panel.width - 2 * spacing.sm,
    height: L.panel.height - 2 * spacing.sm,
  })
})

/** The lines `text` takes at `size` in `width`, broken between words as Android breaks them. */
const wrap = (text: string, size: number, width: number): string[] => {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines.at(-1)
    if (last !== undefined && textWidth(`${last} ${word}`, size) <= width) {
      lines[lines.length - 1] = `${last} ${word}`
    } else lines.push(word)
  }
  return lines
}

/**
 * Every string `levelQty` can return, computed: each quantity below 2,000, then each with four
 * figures at every size from 1,000 to 10^13 (so every rounding, and every carry to the next unit),
 * past the cap, below 0, and none.
 */
const allLevelQuantities = (): string[] => {
  const out = new Set<string>()
  for (let n = 0; n < 2_000; n++) out.add(levelQty(n))
  for (let e = 0; e <= 10; e++) {
    for (let k = 1_000; k < 10_000; k++) out.add(levelQty(k * 10 ** e))
  }
  for (const n of [-1, 1e15, Number.MAX_SAFE_INTEGER, undefined]) out.add(levelQty(n))
  return [...out]
}

test('the fullest panel fits', () => {
  const { width, height } = L.panelInner
  const size = DEPTH_TEXT
  // all at the hint line's size (design 5.2), never below it (5.0), but the live price, larger
  expect(size).toBe(type.caption)
  expect(DEPTH_PRICE_TEXT).toBe(type.body)
  const fits = (line: string, w: number, room: number) =>
    expect({ line, fits: w <= room }).toEqual({ line, fits: true })

  // the header: the name and the contract, bold (NFO:BAJAJ-AUTO30DEC2610000CE)
  const m = tileModel(
    { exchange: 'NFO', symbol: 'BAJAJ-AUTO30DEC2610000CE' },
    undefined,
    Date.UTC(2026, 11, 1, 5, 12, 13),
  )
  const header = `${m.name} ${m.detail}`
  expect(header).toBe('BAJAJ-AUTO 10000 CE 30 Dec')
  fits(header, bold(header, size), width)

  // under it (design 5.2: "the symbol, price and change"): the live price large and bold, and the
  // day's change with its percentage beside it, as the tile words them
  const price = fmtPrice(130_000)
  const change = `${fmtSigned(-12_345.6)} (${fmtPct(-10)})`
  expect([price, change]).toEqual(['1,30,000.00', '-12,345.60 (-10.00%)'])
  fits(
    `${price} | ${change}`,
    bold(price, DEPTH_PRICE_TEXT) + QUOTE_GAP + textWidth(change, size),
    width,
  )

  // the status line: the sentence on the left, the time on the right, 8 dp at least between them
  const updated = DEPTH_COPY.updated(Date.UTC(2026, 11, 1, 5, 12, 13))
  expect(updated).toBe('Updated 10:42:13')
  fits(
    `${DEPTH_COPY.closed} | ${updated}`,
    textWidth(DEPTH_COPY.closed, size) + spacing.sm + textWidth(updated, size),
    width,
  )

  // under the levels (the owner's sketch, design 5.2): 'Buy <total> [ratio bar] Sell <total>' on
  // one line, the totals in the levels' short units, so the bar keeps room at the fullest
  const most = levelQty(123_456_789)
  expect(most).toBe('12Cr')
  const fullest = allLevelQuantities().reduce((a, b) =>
    textWidth(b, size) > textWidth(a, size) ? b : a,
  )
  const buy = `${DEPTH_COPY.buy} ${fullest}`
  const sell = `${DEPTH_COPY.sell} ${fullest}`
  expect(RATIO_MIN).toBeGreaterThanOrEqual(80)
  fits(
    `${buy} [ratio] ${sell}`,
    textWidth(buy, size) + TOTALS_GAP + RATIO_MIN + TOTALS_GAP + textWidth(sell, size),
    width,
  )
  // the head over the levels: 'Qty  Bid' over the bids, 'Ask  Qty' over the asks
  fits(
    `head half: ${DEPTH_COPY.qty} ${DEPTH_COPY.bid}`,
    textWidth(DEPTH_COPY.qty, size) + DEPTH_COLUMN_GAP + textWidth(DEPTH_COPY.bid, size),
    depthHalf(width),
  )

  // a level row: the bid half (quantity, then price) and the ask half (price, then quantity), at
  // least 16 dp apart in the middle, so the two prices never read as one run of digits from 3 m
  expect(DEPTH_MIDDLE).toBeGreaterThanOrEqual(16)
  expect(DEPTH_COLUMN_GAP).toBe(4)
  const half = depthHalf(width)
  expect(2 * half + DEPTH_MIDDLE).toBeCloseTo(width, 6)
  // the widest quantity the ladder can show, computed over every quantity, not picked
  const quantities = allLevelQuantities()
  expect(quantities.length).toBeGreaterThan(100)
  const widest = quantities.reduce((a, b) => (textWidth(b, size) > textWidth(a, size) ? b : a))
  fits(
    `level half: ${widest} ${price}`,
    textWidth(widest, size) + DEPTH_COLUMN_GAP + textWidth(price, size),
    half,
  )

  // a stats cell, half the width: a label over its value. The Volume is written whole (fmtQty, as
  // DepthPanel shows it), not in the levels' short units (task 9a)
  const cell = statsCell(width)
  expect(2 * cell + STATS_GAP).toBeCloseTo(width, 6)
  const volume = fmtQty(123_456_789)
  expect(volume).toBe('12,34,56,789')
  for (const text of [DEPTH_COPY.prevClose, price, DEPTH_COPY.volume, volume]) {
    fits(`stats cell: ${text}`, textWidth(text, size), cell)
  }

  // the circuit line
  const circuit = `${DEPTH_COPY.circuit} ${DEPTH_COPY.range(fmtPrice(117_000), fmtPrice(143_000))}`
  expect(circuit).toBe('Circuit 1,17,000.00 to 1,43,000.00')
  fits(circuit, textWidth(circuit, size), width)

  // the lines' heights, top to bottom, 2 dp between the blocks: the header, the price and change,
  // the status line, the ladder (the head, 5 levels, then Buy, the ratio bar and Sell on one
  // line, with no gaps inside it), three rows of stats, the circuit
  const line = lineOf(size)
  expect(DEPTH_ROWS.header).toBe(line)
  expect(DEPTH_ROWS.quote).toBe(lineOf(DEPTH_PRICE_TEXT))
  expect(DEPTH_ROWS.head).toBe(line)
  expect(DEPTH_ROWS.level).toBe(line)
  expect(DEPTH_ROWS.totals).toBe(line)
  expect(DEPTH_ROWS.ratio).toBeLessThan(line)
  expect(DEPTH_LEVELS).toBe(5)
  expect(LEVELS_HEIGHT).toBe(DEPTH_LEVELS * DEPTH_ROWS.level)
  expect(LADDER_HEIGHT).toBe(DEPTH_ROWS.head + LEVELS_HEIGHT + DEPTH_ROWS.totals)
  expect(STATS_ROWS).toBe(3)
  const blocks = [
    DEPTH_ROWS.header,
    DEPTH_ROWS.quote,
    DEPTH_ROWS.status,
    LADDER_HEIGHT,
    STATS_ROWS * DEPTH_ROWS.stats,
    DEPTH_ROWS.circuit,
  ]
  expect(DEPTH_ROWS.stats).toBe(2 * line)
  expect(DEPTH_GAP).toBe(2)
  const total = blocks.reduce((a, b) => a + b, 0) + (blocks.length - 1) * DEPTH_GAP
  expect(total).toBeLessThanOrEqual(height)

  // a sentence in the levels' place (index, no depth, read failed) takes up to two lines, and two
  // lines fit there; so do the panel's sentences with no symbol to show
  for (const sentence of [
    DEPTH_COPY.noDepth,
    DEPTH_COPY.index,
    DEPTH_COPY.readFailed,
    DEPTH_COPY.closed,
    DEPTH_COPY.none,
    DEPTH_COPY.emptyList,
  ]) {
    const lines = wrap(sentence, size, width)
    expect({ sentence, lines: lines.length <= 2 }).toEqual({ sentence, lines: true })
  }
  expect(DEPTH_COPY.noDepth).toBe('Your broker sends no depth for this symbol')
  expect(wrap(DEPTH_COPY.noDepth, size, width)).toHaveLength(2)
  expect(2 * line).toBeLessThanOrEqual(LEVELS_HEIGHT)
})
