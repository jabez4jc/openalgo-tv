// A value once the focus has rested on it (Milestone 3, task 3c; TV design 5.2: "switched once focus
// has rested on a tile for about 300 ms"): a value the focus only passed is never returned.
import { act, renderHook } from '@testing-library/react-native'
import { useRested } from './useRested'

type Item = { key: string; n?: number }
const key = (v: Item) => v.key

beforeEach(() => jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 12, 13) }))
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

/** Every value the hook returned, render by render. */
async function setup(first: Item | null) {
  const returned: (Item | null)[] = []
  const h = await renderHook(
    ({ v }: { v: Item | null }) => {
      const r = useRested(v, 300, key)
      returned.push(r)
      return r
    },
    { initialProps: { v: first } },
  )
  const at = (ms: number) => act(() => jest.advanceTimersByTime(ms))
  return { ...h, returned, at }
}

test('A at 0 ms, B at 100 ms and C at 200 ms give null until 500 ms, then C; A and B are never returned', async () => {
  const A = { key: 'A' }
  const B = { key: 'B' }
  const C = { key: 'C' }
  const h = await setup(A)
  await h.at(100)
  await h.rerender({ v: B })
  await h.at(100)
  await h.rerender({ v: C })
  await h.at(299)
  expect(h.result.current).toBeNull()
  expect(h.returned.every((r) => r === null)).toBe(true)
  await h.at(1)
  expect(h.result.current).toBe(C)
  expect(h.returned).not.toContain(A)
  expect(h.returned).not.toContain(B)
})

test('a value already rested stays until the next one rests; one only passed never shows', async () => {
  const C = { key: 'C' }
  const D = { key: 'D' }
  const E = { key: 'E' }
  const h = await setup(C)
  await h.at(300)
  expect(h.result.current).toBe(C)
  await h.rerender({ v: D })
  expect(h.result.current).toBe(C)
  await h.at(200)
  await h.rerender({ v: E })
  await h.at(299)
  expect(h.result.current).toBe(C)
  await h.at(1)
  expect(h.result.current).toBe(E)
  expect(h.returned).not.toContain(D)
})

test('a new object with the same id keeps the rest, and is the one returned', async () => {
  const h = await setup({ key: 'A', n: 1 })
  await h.at(200)
  await h.rerender({ v: { key: 'A', n: 2 } })
  await h.at(100)
  expect(h.result.current).toEqual({ key: 'A', n: 2 })
  await h.rerender({ v: { key: 'A', n: 3 } })
  expect(h.result.current).toEqual({ key: 'A', n: 3 })
})

test('null rests like any value: the last one stays for 300 ms, then null', async () => {
  const A = { key: 'A' }
  const h = await setup(A)
  await h.at(300)
  await h.rerender({ v: null })
  await h.at(299)
  expect(h.result.current).toBe(A)
  await h.at(1)
  expect(h.result.current).toBeNull()
})

test('unmounting with a value not yet rested clears its timer', async () => {
  const set = jest.spyOn(global, 'setTimeout')
  const clear = jest.spyOn(global, 'clearTimeout')
  const h = await setup({ key: 'A' })
  const rest = set.mock.calls.flatMap((c, i) => (c[1] === 300 ? [set.mock.results[i]?.value] : []))
  expect(rest).toHaveLength(1)
  await h.unmount()
  expect(clear).toHaveBeenCalledWith(rest[0])
})
