// The remote's steps inside a pane (TV design 6.2; Global Constraints "Remote steps"): pan is 20%
// of the visible span and at least one bar, zoom is x1.25 about the right edge between 20 bars and
// the most a pane holds, and older history is asked for once the view's left edge is within 10
// bars of the first bar.
import {
  HISTORY_EDGE,
  MAX_SPAN,
  MIN_SPAN,
  needsOlder,
  PAN_FRACTION,
  panRange,
  ZOOM_FACTOR,
  zoomRange,
} from './navigate'

test('the steps are the plan: 20%, x1.25, 20 bars at the least, 10,000 at the most, 10 bars from the edge', () => {
  expect(PAN_FRACTION).toBe(0.2)
  expect(ZOOM_FACTOR).toBe(1.25)
  expect(MIN_SPAN).toBe(20)
  expect(MAX_SPAN).toBe(10_000)
  expect(HISTORY_EDGE).toBe(10)
})

test('a pan moves both ends by 20% of the span: left back in time, right forward', () => {
  expect(panRange({ from: 400, to: 500 }, -1)).toEqual({ from: 380, to: 480 })
  expect(panRange({ from: 400, to: 500 }, 1)).toEqual({ from: 420, to: 520 })
})

test('a pan over a 3-bar span still moves one bar', () => {
  expect(panRange({ from: 10, to: 13 }, -1)).toEqual({ from: 9, to: 12 })
  expect(panRange({ from: 10, to: 13 }, 1)).toEqual({ from: 11, to: 14 })
})

test('a zoom keeps the right edge: in shows a fifth fewer bars, out a quarter more', () => {
  expect(zoomRange({ from: 400, to: 500 }, 1)).toEqual({ from: 420, to: 500 })
  expect(zoomRange({ from: 400, to: 500 }, -1)).toEqual({ from: 375, to: 500 })
})

test('zoom in stops at 20 bars and zoom out at the most a pane may show', () => {
  expect(zoomRange({ from: 476, to: 500 }, 1)).toEqual({ from: 480, to: 500 })
  expect(zoomRange({ from: 480, to: 500 }, 1)).toEqual({ from: 480, to: 500 })
  expect(zoomRange({ from: 400, to: 500 }, -1, { maxSpan: 110 })).toEqual({ from: 390, to: 500 })
  expect(zoomRange({ from: 0, to: MAX_SPAN }, -1)).toEqual({ from: 0, to: MAX_SPAN })
  // a factor and floor of the caller's own
  expect(zoomRange({ from: 0, to: 100 }, 1, { factor: 2, minSpan: 60 })).toEqual({
    from: 40,
    to: 100,
  })
})

test('older history is wanted once the left edge is within 10 bars of the first bar', () => {
  expect(needsOlder({ from: 9, to: 100 })).toBe(true)
  expect(needsOlder({ from: -40, to: 60 })).toBe(true)
  expect(needsOlder({ from: 10, to: 100 })).toBe(false)
  expect(needsOlder({ from: 400, to: 500 })).toBe(false)
})
