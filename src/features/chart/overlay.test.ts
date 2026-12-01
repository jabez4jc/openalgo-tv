// The pane overlays' places (TV design 6.2): the page reports each visible cell in its own CSS
// pixels; native scales them by the host's size over the page's.
import { overlayRects } from './overlay'

const CELLS = [
  { id: 'p0', x: 0, y: 0, w: 400, h: 200 },
  { id: 'p1', x: 404, y: 0, w: 396, h: 200 },
  { id: 'p2', x: 0, y: 204, w: 400, h: 196 },
]

test('same sizes give the same rects', () => {
  expect(overlayRects(CELLS, { w: 800, h: 400 }, { width: 800, height: 400 })).toEqual([
    { id: 'p0', left: 0, top: 0, width: 400, height: 200 },
    { id: 'p1', left: 404, top: 0, width: 396, height: 200 },
    { id: 'p2', left: 0, top: 204, width: 400, height: 196 },
  ])
})

test('a 2x host doubles each', () => {
  expect(overlayRects(CELLS, { w: 800, h: 400 }, { width: 1600, height: 800 })).toEqual([
    { id: 'p0', left: 0, top: 0, width: 800, height: 400 },
    { id: 'p1', left: 808, top: 0, width: 792, height: 400 },
    { id: 'p2', left: 0, top: 408, width: 800, height: 392 },
  ])
  // each axis by its own ratio
  expect(overlayRects(CELLS.slice(1, 2), { w: 800, h: 400 }, { width: 400, height: 400 })).toEqual([
    { id: 'p1', left: 202, top: 0, width: 198, height: 200 },
  ])
})

test('a zero viewport gives []', () => {
  expect(overlayRects(CELLS, { w: 0, h: 400 }, { width: 800, height: 400 })).toEqual([])
  expect(overlayRects(CELLS, { w: 800, h: 0 }, { width: 800, height: 400 })).toEqual([])
})
