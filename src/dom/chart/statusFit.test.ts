// Each pane's info line never cuts a number or a word (Milestone 3, task 9c, from the owner's TV: at
// 2 x 2 the line read "MCX:CRUDEOIL18DEC26FUT 15m O 8,103.00 H 8,118.00 L 8,090.00 C 8", the close
// cut at the cell's edge). openalgo-charts 2.7.5's status line (widget statusline.ts) is one flex row
// that clips at its right edge and offers no compact form, so the page drops whole items from the
// least useful end until the row fits. The rule is pure here and measured in Roboto; the grid
// page's tests run it over the widget's own status lines.
import { formatZonedCrosshairLabel } from 'openalgo-charts'
import { textWidthAtMost } from '../../../test/helpers/textWidth'
import { LINE_DROPS, type LineParts, lineDrops, lineWidth } from './statusFit'

/** The status line's text size, its padding (10 px a side) and its gap, as the widget styles it. */
const SIZE = 11.5
const PAD = 20
const GAP = 12
/** A cell's width at 960 x 540: about 430 in a 2 x 2 grid, the whole width in a 1 x 1. */
const QUAD = 430
const SINGLE = 960

/** The symbol and the values are drawn at 600 and 500: measured a tenth wider than Roboto Regular. */
const strong = (text: string) => textWidthAtMost(text, SIZE) * 1.1
/** The symbol's letter spacing, 0.3 px a character. */
const sym = (text: string) => strong(text) + 0.3 * [...text].length
const plain = (text: string) => textWidthAtMost(text, SIZE)
/** A field: its dim label, a 4 px gap and its value. */
const field = (label: string, value: string) => plain(label) + 4 + strong(value)

type Quote = {
  exchange: string
  symbol: string
  o: string
  h: string
  l: string
  c: string
  chg: string
  vol: string
}

/** The fullest line the widget draws for a quote: every item it shows on the TV. */
function lineOf(cell: number, q: Quote): LineParts {
  const time = formatZonedCrosshairLabel(Date.UTC(2026, 11, 2, 5, 45) / 1000, 'Asia/Kolkata')
  return {
    room: cell - PAD,
    gap: GAP,
    prefix: sym(`${q.exchange}:`),
    items: [
      { key: 'title', width: sym(`${q.exchange}:${q.symbol}`) + 4 + strong('15m') },
      { key: 'o', width: field('O', q.o) },
      { key: 'h', width: field('H', q.h) },
      { key: 'l', width: field('L', q.l) },
      { key: 'c', width: field('C', q.c) },
      { key: 'chg', width: 4 + strong(q.chg) },
      { key: 'vol', width: field('Vol', q.vol) },
      { key: 'time', width: plain(time) },
      { key: 'market', width: plain('Market open · closes 23:30') },
      { key: 'msg', width: 0 },
      { key: 'tz', width: plain('Asia/Kolkata') },
    ],
  }
}

/** The owner's 2 x 2 MCX desk at its widest Indian-grouped prices, and a long option. */
const OWNER: Quote[] = [
  {
    exchange: 'MCX',
    symbol: 'CRUDEOIL18DEC26FUT',
    o: '9,999.00',
    h: '9,999.00',
    l: '9,999.00',
    c: '9,999.00',
    chg: '-999.00 (-9.99%)',
    vol: '99.99K',
  },
  {
    exchange: 'MCX',
    symbol: 'SILVER05MAR27FUT',
    o: '1,55,899.00',
    h: '1,55,899.00',
    l: '1,55,899.00',
    c: '1,55,899.00',
    chg: '-9,999.00 (-9.99%)',
    vol: '99.99K',
  },
  {
    exchange: 'MCX',
    symbol: 'GOLD05FEB27FUT',
    o: '1,25,995.00',
    h: '1,25,995.00',
    l: '1,25,995.00',
    c: '1,25,995.00',
    chg: '-9,999.00 (-9.99%)',
    vol: '99.99K',
  },
  {
    exchange: 'MCX',
    symbol: 'NATURALGAS28DEC26FUT',
    o: '999.90',
    h: '999.90',
    l: '999.90',
    c: '999.90',
    chg: '-99.90 (-9.99%)',
    vol: '99.99K',
  },
]
const OPTION: Quote = {
  exchange: 'MCX',
  symbol: 'NATURALGAS23DEC26330CE',
  o: '999.90',
  h: '999.90',
  l: '999.90',
  c: '999.90',
  chg: '-99.90 (-9.99%)',
  vol: '99.99L',
}

test('the line gives way from its least useful end: the message, the time zone, the time, OI, volume, the market, O, H and L, the exchange, and last the change', () => {
  expect(LINE_DROPS).toEqual(['msg', 'tz', 'time', 'oi', 'vol', 'market', 'o', 'hl', 'ex', 'chg'])
})

test('a line that fits drops nothing', () => {
  const line: LineParts = {
    room: 900,
    gap: GAP,
    prefix: 30,
    items: [
      { key: 'title', width: 150 },
      { key: 'c', width: 80 },
    ],
  }
  expect(lineDrops(line)).toEqual([])
  expect(lineWidth(line, [])).toBe(150 + GAP + 80)
})

test.each(OWNER.map((q) => [q.symbol, q] as const))(
  'at 2 x 2, %s keeps its symbol, interval, C and change whole, and every item it shows fits',
  (_symbol, q) => {
    const line = lineOf(QUAD, q)
    const drops = lineDrops(line)
    expect(lineWidth(line, drops)).toBeLessThanOrEqual(line.room)
    // the close and the change are never what gives way here
    expect(drops).not.toContain('chg')
    // the open went before the high and low; nothing went that the row had room for
    expect(drops).toContain('o')
    expect(lineWidth(line, drops.slice(0, -1))).toBeGreaterThan(line.room)
  },
)

test('at 2 x 2 the long option NATURALGAS23DEC26330CE keeps C whole', () => {
  const line = lineOf(QUAD, OPTION)
  const drops = lineDrops(line)
  expect(lineWidth(line, drops)).toBeLessThanOrEqual(line.room)
  expect(drops).not.toContain('chg')
})

test.each([...OWNER, OPTION].map((q) => [q.symbol, q] as const))(
  'at 1 x 1, %s shows all of O, H, L and C',
  (_symbol, q) => {
    const line = lineOf(SINGLE, q)
    const drops = lineDrops(line)
    expect(lineWidth(line, drops)).toBeLessThanOrEqual(line.room)
    expect(drops).not.toContain('o')
    expect(drops).not.toContain('hl')
    expect(drops).not.toContain('ex')
  },
)

test('only the items the line holds are dropped, and the exchange only when the title has one', () => {
  const line: LineParts = {
    room: 200,
    gap: GAP,
    prefix: 0,
    items: [
      { key: 'title', width: 120 },
      { key: 'o', width: 60 },
      { key: 'c', width: 60 },
    ],
  }
  expect(lineDrops(line)).toEqual(['o'])
  // narrower still: nothing else it holds can go, and the close is never dropped
  expect(lineDrops({ ...line, room: 100 })).toEqual(['o'])
})
