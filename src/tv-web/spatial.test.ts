import { type Box, type Guide, nextFocus } from './spatial'

const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})
const box = (id: string, r: Box['rect'], extra: Partial<Box> = {}): Box => ({
  id,
  rect: r,
  guides: [],
  ...extra,
})
const guide = (id: string, r: Guide['rect'], extra: Partial<Guide> = {}): Guide => ({
  id,
  rect: r,
  guides: [],
  destinations: [],
  autoFocus: false,
  trap: {},
  ...extra,
})

describe("geometry, as Android's FocusFinder", () => {
  test('a box in the beam beats a nearer one off it', () => {
    const boxes = [
      box('a', rect(0, 0, 100, 50)),
      box('far', rect(400, 0, 100, 50)),
      box('near', rect(120, 200, 100, 50)),
    ]
    expect(nextFocus(boxes, [], 'a', 'right')).toBe('far')
  })

  test('among boxes in the beam, the nearest', () => {
    const boxes = [
      box('a', rect(0, 0, 100, 50)),
      box('b', rect(300, 0, 100, 50)),
      box('c', rect(150, 10, 100, 50)),
    ]
    expect(nextFocus(boxes, [], 'a', 'right')).toBe('c')
  })

  test('with none in the beam, the least 13 x major squared plus minor squared', () => {
    // Down from a, both off its beam: d is 50 below and 450 across centres (13 x 2,500 + 202,500 =
    // 235,000), e is 200 below and 200 across (13 x 40,000 + 40,000 = 560,000): d, though e is nearer
    // across.
    const boxes = [
      box('a', rect(0, 0, 100, 50)),
      box('d', rect(450, 100, 100, 50)),
      box('e', rect(200, 250, 100, 50)),
    ]
    expect(nextFocus(boxes, [], 'a', 'down')).toBe('d')
  })

  test('a box behind the source or level with it is no candidate', () => {
    const boxes = [box('a', rect(200, 0, 100, 50)), box('left', rect(0, 0, 100, 50))]
    expect(nextFocus(boxes, [], 'a', 'right')).toBeNull()
    expect(nextFocus(boxes, [], 'a', 'up')).toBeNull()
    expect(nextFocus(boxes, [], 'a', 'left')).toBe('left')
  })
})

describe('nextFocus props', () => {
  const boxes = [
    box('a', rect(0, 0, 100, 50), { next: { right: 'c', left: 'a' } }),
    box('b', rect(150, 0, 100, 50)),
    box('c', rect(0, 300, 100, 50)),
  ]

  test('a named next focus wins over geometry', () => {
    expect(nextFocus(boxes, [], 'a', 'right')).toBe('c')
  })

  test('a box that names itself keeps the focus', () => {
    expect(nextFocus(boxes, [], 'a', 'left')).toBe('a')
  })

  test('a name that is not on screen falls back to geometry', () => {
    const gone = [{ ...boxes[0], next: { right: 'zz' } }, boxes[1], boxes[2]] as Box[]
    expect(nextFocus(gone, [], 'a', 'right')).toBe('b')
  })

  test('a name that is a guide enters the guide', () => {
    const g = guide('g', rect(0, 400, 300, 50), { destinations: ['t2'] })
    const withGuide = [
      box('a', rect(0, 0, 100, 50), { next: { down: 'g' } }),
      box('t1', rect(0, 400, 100, 50), { guides: ['g'] }),
      box('t2', rect(150, 400, 100, 50), { guides: ['g'] }),
    ]
    expect(nextFocus(withGuide, [g], 'a', 'down')).toBe('t2')
  })
})

describe('a guide with destinations (a tab row)', () => {
  const row = guide('tabs', rect(0, 0, 600, 50), {
    destinations: ['t1'],
    trap: { left: true, right: true },
  })
  const boxes = [
    box('t1', rect(0, 0, 100, 50), { guides: ['tabs'] }),
    box('t2', rect(200, 0, 100, 50), { guides: ['tabs'] }),
    box('t3', rect(400, 0, 100, 50), { guides: ['tabs'] }),
    box('tile', rect(400, 200, 100, 50)),
    box('side', rect(700, 0, 100, 50)),
  ]

  test('entering from outside goes to its destination, not the nearest tab', () => {
    expect(nextFocus(boxes, [row], 'tile', 'up')).toBe('t1')
  })

  test('inside, the tabs are ordinary boxes', () => {
    expect(nextFocus(boxes, [row], 't1', 'right')).toBe('t2')
  })

  test('a trapped side keeps the focus on the row', () => {
    expect(nextFocus(boxes, [row], 't3', 'right')).toBeNull()
  })

  test('an untrapped side leaves the row', () => {
    expect(nextFocus(boxes, [row], 't3', 'down')).toBe('tile')
  })

  test('an empty guide with a destination is a bridge to it', () => {
    const bridge = guide('bridge', rect(0, 100, 800, 50), { destinations: ['side'] })
    const two = [box('t1', rect(0, 0, 100, 50)), box('side', rect(700, 300, 100, 50))]
    expect(nextFocus(two, [bridge], 't1', 'down')).toBe('side')
  })
})

describe('an autoFocus guide (a menu)', () => {
  const menu = guide('menu', rect(0, 0, 300, 300), {
    autoFocus: true,
    trap: { up: true, down: true, left: true, right: true },
  })
  const items = [
    box('m1', rect(0, 0, 300, 50), { guides: ['menu'] }),
    box('m2', rect(0, 100, 300, 50), { guides: ['menu'] }),
    box('m3', rect(0, 200, 300, 50), { guides: ['menu'] }),
  ]
  const below = box('below', rect(0, 500, 300, 50))
  const above = box('above', rect(0, -200, 300, 50))

  test('entering goes back to the item last focused in it', () => {
    const g = { ...menu, lastFocused: 'm2' }
    expect(nextFocus([...items, below], [g], 'below', 'up')).toBe('m2')
  })

  test('with none, up enters at its last item and down at its first', () => {
    expect(nextFocus([...items, below], [menu], 'below', 'up')).toBe('m3')
    expect(nextFocus([above, ...items], [menu], 'above', 'down')).toBe('m1')
  })

  test('a last focus no longer in it is forgotten', () => {
    const g = { ...menu, lastFocused: 'gone' }
    expect(nextFocus([...items, below], [g], 'below', 'up')).toBe('m3')
  })

  test('traps on every side hold the focus inside', () => {
    expect(nextFocus([...items, below], [menu], 'm3', 'down')).toBeNull()
    expect(nextFocus([...items, below], [menu], 'm2', 'down')).toBe('m3')
  })
})

test('a guide with only traps is no target of its own: its boxes are found as they are', () => {
  const trapOnly = guide('t', rect(0, 0, 300, 100), { trap: { left: true } })
  const boxes = [
    box('in1', rect(0, 0, 100, 50), { guides: ['t'] }),
    box('in2', rect(200, 0, 100, 50), { guides: ['t'] }),
    box('out', rect(200, 300, 100, 50)),
  ]
  expect(nextFocus(boxes, [trapOnly], 'out', 'up')).toBe('in2')
})

test('a guide inside a closed guide is hidden with it', () => {
  const outer = guide('outer', rect(0, 0, 600, 200), { destinations: ['o1'] })
  const inner = guide('inner', rect(300, 0, 300, 50), { guides: ['outer'], destinations: ['i1'] })
  const boxes = [
    box('o1', rect(0, 0, 100, 50), { guides: ['outer'] }),
    box('i1', rect(300, 0, 100, 50), { guides: ['inner', 'outer'] }),
    box('out', rect(300, 400, 100, 50)),
  ]
  expect(nextFocus(boxes, [outer, inner], 'out', 'up')).toBe('o1')
})
