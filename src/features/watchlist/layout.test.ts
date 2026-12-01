// The watchlist at TV size (Milestone 3, task 4; Review Focus 1; TV design 5.0's text size and
// 5.2's rows): the fullest tile, measured in Roboto, fits its tile, and three rows of tiles with the
// window's inset fit the grid beside a panel a third of the width. Jest lays nothing out, so the
// words are measured with Roboto Regular's advance widths (bold at 1.05 times their Regular width).
import { focus, spacing, type } from '~/ui/tokens'
import { CONTENT, lineOf } from '~/ui/tv/box'
import { windowInset } from '~/ui/tv/WindowedRows'
import { textWidth } from '../../../test/helpers/textWidth'
import {
  PANEL_GAP,
  RANGE_BAR_HEIGHT,
  TILE_GAP,
  TILE_PADDING,
  TILE_TEXT,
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
