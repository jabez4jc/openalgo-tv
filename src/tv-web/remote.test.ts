import { BackHandler, install, listen, onUnhandledBack, SETTLE_MS } from './remote'

/** jsdom lays nothing out: each element gets its rectangle here; one without is not shown. */
function place(id: string, left: number, top: number, width: number, height: number) {
  const el = document.getElementById(id) as HTMLElement
  el.getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect
  return el
}
const byId = (id: string) => document.getElementById(id) as HTMLElement
const activeId = () => (document.activeElement as HTMLElement | null)?.id
function key(keyCode: number, type = 'keydown', init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent(type, { keyCode, bubbles: true, cancelable: true, ...init })
  ;(document.activeElement ?? document.body).dispatchEvent(e)
  return e
}
const DOWN = 40
const LEFT = 37
const RIGHT = 39

let uninstall: () => void
beforeEach(() => {
  document.body.innerHTML = ''
  uninstall = install(document)
})
afterEach(() => uninstall())

test('an arrow moves the focus as the engine picks, and the page does not scroll', () => {
  document.body.innerHTML =
    '<div id="a" tabindex="0"></div><div id="b" tabindex="0"></div><div id="c" tabindex="0"></div>'
  place('a', 0, 0, 100, 40).focus()
  place('b', 0, 100, 100, 40)
  place('c', 200, 80, 100, 40)
  expect(key(DOWN).defaultPrevented).toBe(true)
  expect(activeId()).toBe('b')
  key(RIGHT)
  expect(activeId()).toBe('c')
})

test("a box's nextFocus (its data-tv-down, another's data-tv-id) wins over geometry", () => {
  document.body.innerHTML =
    '<div id="a" tabindex="0" data-tv-down="7"></div><div id="b" tabindex="0"></div>' +
    '<div id="c" tabindex="0" data-tv-id="7"></div>'
  place('a', 0, 0, 100, 40).focus()
  place('b', 0, 100, 100, 40)
  place('c', 600, 600, 100, 40)
  key(DOWN)
  expect(activeId()).toBe('c')
})

test("entering a guide goes to its destination; an autoFocus guide's to the box last focused", () => {
  document.body.innerHTML =
    '<div id="a" tabindex="0"></div>' +
    '<div id="g" data-tv-guide="" data-tv-dest="9"><div id="b" tabindex="0"></div>' +
    '<div id="c" tabindex="0" data-tv-id="9"></div></div>' +
    '<div id="z" tabindex="0"></div>' +
    '<div id="h" data-tv-guide="" data-tv-auto=""><div id="d" tabindex="0"></div>' +
    '<div id="e" tabindex="0"></div></div>'
  place('a', 0, 0, 300, 40).focus()
  place('g', 0, 100, 300, 40)
  place('b', 0, 100, 100, 40)
  place('c', 200, 100, 100, 40)
  place('z', 0, 200, 300, 40)
  place('h', 0, 300, 300, 40)
  place('d', 0, 300, 100, 40)
  place('e', 200, 300, 100, 40)
  key(DOWN)
  expect(activeId()).toBe('c')
  byId('e').focus()
  byId('z').focus()
  key(DOWN)
  expect(activeId()).toBe('e')
})

test('a trap keeps the focus in its guide that way', () => {
  document.body.innerHTML =
    '<div id="g" data-tv-guide="" data-tv-trap="up down"><div id="a" tabindex="0"></div></div>' +
    '<div id="b" tabindex="0"></div>'
  place('g', 0, 0, 100, 40)
  place('a', 0, 0, 100, 40).focus()
  place('b', 0, 100, 100, 40)
  key(DOWN)
  expect(activeId()).toBe('a')
})

test('with no focus, a key starts from the top left; a box not shown is passed by', () => {
  document.body.innerHTML =
    '<div id="a" tabindex="0"></div><div id="b" tabindex="0"></div><div id="c" tabindex="0"></div>'
  place('b', 60, 300, 100, 40)
  place('c', 60, 100, 100, 40)
  key(DOWN)
  expect(activeId()).toBe('c')
})

test('Left and Right move the caret in a text field until it is at the end', () => {
  document.body.innerHTML = '<div id="a" tabindex="0"></div><input id="i" value="abc" />'
  place('a', 0, 0, 100, 40)
  const input = place('i', 200, 0, 100, 40) as HTMLInputElement
  input.focus()
  input.setSelectionRange(1, 1)
  expect(key(LEFT).defaultPrevented).toBe(false)
  expect(activeId()).toBe('i')
  input.setSelectionRange(0, 0)
  key(LEFT)
  expect(activeId()).toBe('a')
})

test('handlers hear each key down and up before the focus moves; their own focus wins', () => {
  document.body.innerHTML =
    '<div id="a" tabindex="0"></div><div id="b" tabindex="0"></div><div id="c" tabindex="0"></div>'
  place('a', 0, 0, 100, 40).focus()
  place('b', 0, 100, 100, 40)
  place('c', 0, 200, 100, 40)
  const heard: unknown[] = []
  const stop = listen((e) => heard.push([e.eventType, e.eventKeyAction, activeId()]))
  key(DOWN)
  key(DOWN, 'keyup')
  key(13)
  expect(heard).toEqual([
    ['down', 0, 'a'],
    ['down', 1, 'b'],
    ['select', 0, 'b'],
  ])
  stop()
  key(DOWN, 'keyup')
  expect(heard).toHaveLength(3)

  const own = listen(() => byId('a').focus())
  key(DOWN)
  expect(activeId()).toBe('a')
  own()
})

test('Back asks the listeners last added first; none takes it: the app default', () => {
  const asked: number[] = []
  const unhandled = jest.fn()
  onUnhandledBack(unhandled)
  const first = BackHandler.addEventListener('hardwareBackPress', () => {
    asked.push(1)
    return true
  })
  const second = BackHandler.addEventListener('hardwareBackPress', () => {
    asked.push(2)
    return false
  })
  expect(key(10009).defaultPrevented).toBe(true)
  expect(asked).toEqual([2, 1])
  expect(unhandled).not.toHaveBeenCalled()
  first.remove()
  key(27)
  expect(asked).toEqual([2, 1, 2])
  expect(unhandled).toHaveBeenCalledTimes(1)
  key(10009, 'keydown', { repeat: true })
  key(10009, 'keyup')
  expect(unhandled).toHaveBeenCalledTimes(1)
  second.remove()
})

test('a focused box removed gives the focus to the first box shown', async () => {
  jest.useFakeTimers()
  try {
    document.body.innerHTML =
      '<div id="a" tabindex="0"></div><div id="b" tabindex="0"></div><div id="c" tabindex="0"></div>'
    place('b', 0, 100, 100, 40)
    place('c', 0, 200, 100, 40).focus()
    byId('c').remove()
    await Promise.resolve()
    jest.advanceTimersByTime(SETTLE_MS)
    expect(activeId()).toBe('b')
  } finally {
    jest.useRealTimers()
  }
})
