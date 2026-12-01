// The option chain's model (TV design 5.4; Milestone 3, task 7). The OC-3 case is the phone's
// (openalgo-mobile 77b8a83 src/features/optionchain/optionchain.test.tsx), unchanged; the poll's
// rate and the nearest strike are the TV's.
import { chainEveryMs, type LadderRow, ladderItems, nearestStrike } from './model'

describe('the ladder', () => {
  test('one live spot marks ATM, the money and its own place (ux OC-3)', () => {
    const rows = [24400, 24500, 24600].map((strike) => ({ strike, ce: null, pe: null }))
    const { items, atmIndex } = ladderItems(rows, 24567.8)
    expect(items.map((i) => (i.kind === 'spot' ? 'spot' : i.row.strike))).toEqual([
      24400,
      24500,
      'spot',
      24600,
    ])
    expect(atmIndex).toBe(3)
    const marks = items.filter((i): i is LadderRow => i.kind === 'row')
    expect(marks.map((m) => [m.atm, m.ceItm, m.peItm])).toEqual([
      [false, true, false],
      [false, true, false],
      [true, false, true],
    ])
    expect(ladderItems(rows, 24300).items[0]).toEqual({ kind: 'spot', spot: 24300 })
    expect(ladderItems(rows, 24700).items.at(-1)).toEqual({ kind: 'spot', spot: 24700 })
  })
})

describe('the poll', () => {
  test('30,000 ms while the feed is live, 5,000 home or 10,000 tunnel while polling, none while the market is closed', () => {
    expect(chainEveryMs(true, 'home', true)).toBe(30_000)
    expect(chainEveryMs(true, 'tunnel', true)).toBe(30_000)
    expect(chainEveryMs(false, 'home', true)).toBe(5_000)
    expect(chainEveryMs(false, 'tunnel', true)).toBe(10_000)
    expect(chainEveryMs(false, 'home', false)).toBeNull()
    expect(chainEveryMs(true, 'tunnel', false)).toBeNull()
  })
})

describe('the focus after a refresh', () => {
  test('the strike nearest a strike no longer listed; the first of two as near; none in an empty chain', () => {
    expect(nearestStrike([24500, 24550, 24600], 24560)).toBe(24550)
    expect(nearestStrike([24500, 24550, 24600], 24550)).toBe(24550)
    expect(nearestStrike([24500, 24600], 24550)).toBe(24500)
    expect(nearestStrike([24500, 24550, 24600], 30000)).toBe(24600)
    expect(nearestStrike([83.25, 83.5], 83.4)).toBe(83.5)
    expect(nearestStrike([], 1)).toBeNull()
  })
})
