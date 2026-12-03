// One trailing ticker per screen (Milestone 3, task 4; carried from tasks 3a to 3c's review): the
// tiles of a screen are told of their ticks together, at most once per window, so a screen of
// ticking tiles is one commit per 250 ms window rather than one per tile. Its clock is monotonic,
// so a wall clock set back never holds a window shut.
import { createQuoteTicker, monotonicNow } from './ticker'

/** Tuesday 2026-12-01 10:42:13 IST (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)

beforeEach(() => jest.useFakeTimers({ now: NOW }))
afterEach(() => jest.useRealTimers())

/** Lets the microtasks of the current task run, as at the end of a JS task. */
const endOfTask = () => Promise.resolve().then(() => Promise.resolve())

/** A notify that records when it ran (the monotonic clock) under its name. */
const recorder = () => {
  const log: string[] = []
  const at: number[] = []
  const notify = (name: string) => () => {
    log.push(name)
    at.push(monotonicNow())
  }
  return { log, at, notify }
}

test('after a quiet window, what was asked in one task is told together at its end', async () => {
  const t = createQuoteTicker(250)
  const r = recorder()
  const a = r.notify('a')
  const b = r.notify('b')
  t.schedule(a)
  t.schedule(b)
  t.schedule(a)
  // not inside the task that asked (a tick store flush tells every key in one loop)
  expect(r.log).toEqual([])
  await endOfTask()
  expect(r.log).toEqual(['a', 'b'])
})

test("within a window, everything asked waits for the window's end and is told once, together", async () => {
  const t = createQuoteTicker(250)
  const r = recorder()
  const [a, b, c] = [r.notify('a'), r.notify('b'), r.notify('c')]
  t.schedule(a)
  await endOfTask()
  const start = monotonicNow()
  jest.advanceTimersByTime(40)
  t.schedule(b)
  jest.advanceTimersByTime(100)
  t.schedule(c)
  t.schedule(b)
  jest.advanceTimersByTime(109)
  await endOfTask()
  expect(r.log).toEqual(['a'])
  jest.advanceTimersByTime(1)
  await endOfTask()
  expect(r.log).toEqual(['a', 'b', 'c'])
  expect(r.at.slice(1)).toEqual([start + 250, start + 250])
})

test('no two flushes are closer than the window, however the asks come', async () => {
  const t = createQuoteTicker(250)
  const flushes: number[] = []
  const notify = () => {
    if (flushes.at(-1) !== monotonicNow()) flushes.push(monotonicNow())
  }
  for (let i = 0; i < 200; i++) {
    t.schedule(i % 2 === 0 ? notify : () => notify())
    jest.advanceTimersByTime(7)
    await endOfTask()
  }
  jest.advanceTimersByTime(250)
  await endOfTask()
  expect(flushes.length).toBeGreaterThan(4)
  for (let i = 1; i < flushes.length; i++) {
    expect((flushes[i] ?? 0) - (flushes[i - 1] ?? 0)).toBeGreaterThanOrEqual(250)
  }
})

test('cancel drops a waiting notify, and with nothing left to tell no timer stays', async () => {
  const t = createQuoteTicker(250)
  const r = recorder()
  const [a, b] = [r.notify('a'), r.notify('b')]
  t.schedule(a)
  await endOfTask()
  t.schedule(b)
  expect(jest.getTimerCount()).toBe(1)
  t.cancel(b)
  expect(jest.getTimerCount()).toBe(0)
  jest.advanceTimersByTime(500)
  await endOfTask()
  expect(r.log).toEqual(['a'])
  // a cancelled immediate ask is not told either
  t.schedule(b)
  t.cancel(b)
  await endOfTask()
  expect(r.log).toEqual(['a'])
})

test('a wall clock set back a minute does not hold the window shut (a monotonic clock)', async () => {
  const t = createQuoteTicker(250)
  const r = recorder()
  const [a, b] = [r.notify('a'), r.notify('b')]
  t.schedule(a)
  await endOfTask()
  jest.advanceTimersByTime(50)
  // the TV's clock is corrected backwards by a minute (NTP), between two ticks
  jest.setSystemTime(Date.now() - 60_000)
  t.schedule(b)
  jest.advanceTimersByTime(200)
  await endOfTask()
  expect(r.log).toEqual(['a', 'b'])
})

test('dispose drops everything waiting', async () => {
  const t = createQuoteTicker(250)
  const r = recorder()
  t.schedule(r.notify('a'))
  await endOfTask()
  t.schedule(r.notify('b'))
  t.dispose()
  expect(jest.getTimerCount()).toBe(0)
  jest.advanceTimersByTime(500)
  await endOfTask()
  expect(r.log).toEqual(['a'])
})
