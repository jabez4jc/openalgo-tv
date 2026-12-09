// The polyfills as the language defines them. The engine's own are not taken away to test them:
// jest runs in this realm and calls them itself.
import {
  at,
  canParse,
  fill,
  findLast,
  findLastIndex,
  hasOwn,
  randomUUID,
  replaceChildren,
  timeout,
  toSpliced,
} from './polyfills'

test("fill adds what is missing, out of a for-in, and leaves the engine's own", () => {
  const o: Record<string, unknown> = { a: 1 }
  const mine = () => 0
  fill(o, 'b', mine)
  fill(o, 'a', mine)
  expect(o.b).toBe(mine)
  expect(o.a).toBe(1)
  expect(Object.keys(o)).toEqual(['a'])
})

test('none calls the API it stands in for', () => {
  const own = Object.hasOwn
  try {
    ;(Object as { hasOwn?: unknown }).hasOwn = undefined
    expect(hasOwn({ a: 1 }, 'a')).toBe(true)
  } finally {
    Object.hasOwn = own
  }
})

test('Object.hasOwn, at, findLast, findLastIndex, toSpliced', () => {
  expect(hasOwn({ a: 1 }, 'a')).toBe(true)
  expect(hasOwn(Object.create({ a: 1 }), 'a')).toBe(false)
  expect(at.call([1, 2, 3], -1)).toBe(3)
  expect(at.call([1, 2, 3], 3)).toBeUndefined()
  expect(at.call([1, 2, 3], -4)).toBeUndefined()
  expect(at.call([1, 2], 1.7)).toBe(2)
  expect(at.call('abc', -1)).toBe('c')
  const odd = (x: unknown) => (x as number) % 2 === 1
  expect(findLast.call([1, 2, 3, 4], odd)).toBe(3)
  expect(findLastIndex.call([1, 2, 3, 4], odd)).toBe(2)
  expect(findLastIndex.call([2, 4], odd)).toBe(-1)
  const xs = [1, 2, 3]
  expect(toSpliced.call(xs, 1, 1, 8, 9)).toEqual([1, 8, 9, 3])
  expect(toSpliced.call(xs, 1)).toEqual([1])
  expect(xs).toEqual([1, 2, 3])
})

test('replaceChildren, crypto.randomUUID, URL.canParse', () => {
  const el = document.createElement('div')
  el.append('a', document.createElement('b'))
  replaceChildren.call(el, 'x', document.createElement('i'))
  expect(el.innerHTML).toBe('x<i></i>')
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  expect(randomUUID()).toMatch(uuid)
  expect(randomUUID()).not.toBe(randomUUID())
  expect(canParse('https://a.b/c')).toBe(true)
  expect(canParse('c', 'https://a.b/')).toBe(true)
  expect(canParse('nope')).toBe(false)
})

test('AbortSignal.timeout aborts after its time', () => {
  jest.useFakeTimers()
  try {
    const signal = timeout(50)
    jest.advanceTimersByTime(49)
    expect(signal.aborted).toBe(false)
    jest.advanceTimersByTime(1)
    expect(signal.aborted).toBe(true)
  } finally {
    jest.useRealTimers()
  }
})
