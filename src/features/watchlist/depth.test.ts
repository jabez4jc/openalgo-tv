// The depth panel's numbers (Milestone 3, task 6; TV design 5.2's depth panel). The ladder's cases
// are the phone's (openalgo-mobile 77b8a83, src/features/depth/model.test.ts): its first case
// changed for the panel-wide scale (a bar is a level's quantity over the largest on either side),
// one case's ask share changed with it, and two unchanged; the ticket case is not copied (the TV
// opens no ticket).
import {
  buyShare,
  DEPTH_LEVELS,
  DEPTH_STREAM_WAIT_MS,
  depthLine,
  hasPricedLevel,
  isIndex,
  LEVEL_QTY_MAX,
  ladderRows,
  levelQty,
} from './depth'

describe('ladderRows', () => {
  const depth = {
    buy: [
      { price: 1423.9, quantity: 200, orders: 4 },
      { price: 1423.8, quantity: 50, orders: 1 },
      { price: 1423.7, quantity: 100 },
    ],
    sell: [
      { price: 1424, quantity: 10, orders: 2 },
      { price: 1424.1, quantity: 40, orders: 3 },
    ],
  }

  test('bids of quantity 400 and asks of 1000 give shares 0.4 and 1: one scale for the whole panel', () => {
    const r = ladderRows(
      { buy: [{ price: 99.5, quantity: 400 }], sell: [{ price: 99.6, quantity: 1000 }] },
      5,
    )
    expect(r.bids.map((l) => l.share)).toEqual([0.4])
    expect(r.asks.map((l) => l.share)).toEqual([1])
  })

  test('keeps price, quantity and orders; a level without orders has none', () => {
    const r = ladderRows(depth, 5)
    expect(r.bids[0]).toEqual({ price: 1423.9, quantity: 200, orders: 4, share: 1 })
    expect(r.bids[2]).toEqual({ price: 1423.7, quantity: 100, share: 0.5 })
  })

  test('at most n levels a side, the share taken over those shown', () => {
    const r = ladderRows(depth, 1)
    expect(r.bids).toEqual([{ price: 1423.9, quantity: 200, orders: 4, share: 1 }])
    // the panel-wide scale: the one ask shown is 10 of the largest shown, the bid's 200
    expect(r.asks).toEqual([{ price: 1424, quantity: 10, orders: 2, share: 0.05 }])
  })

  test('an empty side, or a side of zero quantities, has no bars', () => {
    const r = ladderRows({ buy: [{ price: 10, quantity: 0 }], sell: [] }, 5)
    expect(r.bids).toEqual([{ price: 10, quantity: 0, share: 0 }])
    expect(r.asks).toEqual([])
    expect(ladderRows(undefined, 5)).toEqual({ bids: [], asks: [] })
  })

  test('five price-0 levels a side give no rows, and hasPricedLevel is false', () => {
    const zero = Array.from({ length: 5 }, () => ({ price: 0, quantity: 0 }))
    const padded = { buy: zero, sell: zero }
    expect(ladderRows(padded, DEPTH_LEVELS)).toEqual({ bids: [], asks: [] })
    expect(hasPricedLevel(padded)).toBe(false)
    expect(hasPricedLevel(undefined)).toBe(false)
    expect(hasPricedLevel({ buy: [], sell: [] })).toBe(false)
    // a price-0 level among priced ones is dropped, and takes no place in the scale
    const mixed = {
      buy: [
        { price: 100, quantity: 300 },
        { price: 0, quantity: 900 },
      ],
      sell: [{ price: 101, quantity: 150 }],
    }
    expect(hasPricedLevel(mixed)).toBe(true)
    expect(ladderRows(mixed, DEPTH_LEVELS)).toEqual({
      bids: [{ price: 100, quantity: 300, share: 1 }],
      asks: [{ price: 101, quantity: 150, share: 0.5 }],
    })
    // one priced level on either side is a book
    expect(hasPricedLevel({ buy: zero, sell: [{ price: 5, quantity: 1 }] })).toBe(true)
  })
})

describe('the panel', () => {
  test('the constants: 5 levels a side, and 2,000 ms for the stream before one REST read', () => {
    expect(DEPTH_LEVELS).toBe(5)
    expect(DEPTH_STREAM_WAIT_MS).toBe(2_000)
  })

  test('buyShare(120_000, 90_000) is 120/210, and buyShare(0, 0) is null', () => {
    expect(buyShare(120_000, 90_000)).toBe(120 / 210)
    expect(buyShare(0, 0)).toBeNull()
    expect(buyShare(undefined, 90_000)).toBeNull()
    expect(buyShare(120_000, undefined)).toBeNull()
    expect(buyShare(5, 0)).toBe(1)
    expect(buyShare(Number.NaN, 1)).toBeNull()
  })

  test("isIndex('NSE_INDEX') and isIndex('MCX_INDEX') are true; isIndex('NSE') is false", () => {
    expect(isIndex('NSE_INDEX')).toBe(true)
    expect(isIndex('MCX_INDEX')).toBe(true)
    expect(isIndex('BSE_INDEX')).toBe(true)
    expect(isIndex('NSE')).toBe(false)
    expect(isIndex('NFO')).toBe(false)
    expect(isIndex('INDEX_NSE')).toBe(false)
  })

  test('depthLine: index over closed, closed over noDepth, noDepth over readFailed', () => {
    const none = { index: false, closed: false, noDepth: false, readFailed: false }
    expect(depthLine(none)).toBeNull()
    expect(depthLine({ ...none, readFailed: true })).toBe('readFailed')
    expect(depthLine({ ...none, noDepth: true, readFailed: true })).toBe('noDepth')
    expect(depthLine({ ...none, closed: true, noDepth: true, readFailed: true })).toBe('closed')
    expect(depthLine({ index: true, closed: true, noDepth: true, readFailed: true })).toBe('index')
    expect(depthLine({ ...none, index: true })).toBe('index')
    expect(depthLine({ ...none, closed: true })).toBe('closed')
    expect(depthLine({ ...none, noDepth: true })).toBe('noDepth')
  })
})

describe('levelQty (task 6b: a quantity that fits the ladder at any size)', () => {
  test('exact below 1,000; then two figures and the Indian unit, rounded, carried to the next unit when it rounds up to it', () => {
    const cases: [number, string][] = [
      [0, '0'],
      [80, '80'],
      [999, '999'],
      [999.4, '999'],
      [1_000, '1.0K'],
      [1_234, '1.2K'],
      [1_250, '1.3K'],
      [9_949, '9.9K'],
      [9_950, '10K'],
      [45_600, '46K'],
      [99_499, '99K'],
      // fmtOi says '100.0K' here, too wide for the column
      [99_950, '1.0L'],
      [99_999, '1.0L'],
      [1_23_456, '1.2L'],
      // fmtOi: '10.00L'
      [9_99_500, '10L'],
      [12_50_000, '13L'],
      // fmtOi: '100.0L'
      [99_95_000, '1.0Cr'],
      [1_50_00_000, '1.5Cr'],
      [12_00_00_000, '12Cr'],
      [LEVEL_QTY_MAX, '99Cr'],
    ]
    for (const [n, out] of cases) expect({ n, out: levelQty(n) }).toEqual({ n, out })
  })

  test('a level of 99 crore or more shows 99Cr (no wider figure fits), a negative 0, and no number --', () => {
    expect(LEVEL_QTY_MAX).toBe(99_00_00_000)
    expect(levelQty(99_60_00_000)).toBe('99Cr')
    expect(levelQty(1e15)).toBe('99Cr')
    expect(levelQty(-5)).toBe('0')
    expect(levelQty(undefined)).toBe('--')
    expect(levelQty(Number.NaN)).toBe('--')
    expect(levelQty(Number.POSITIVE_INFINITY)).toBe('--')
  })
})
