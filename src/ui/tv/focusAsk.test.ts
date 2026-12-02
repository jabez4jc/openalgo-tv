// A focus ask repeated until the view it asks reports the focus (task 9b, from the owner's TV): on
// Android TV a request on a view whose screen is not attached yet is lost, so the ask is made
// again every FOCUS_ASK_EVERY_MS until the view holds the focus, the remote moves on from it, or
// FOCUS_ASK_BOUND_MS passes (then `onBound`, the screen's safety net).
import { FOCUS_ASK_BOUND_MS, FOCUS_ASK_EVERY_MS, startFocusAsk } from './focusAsk'

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

/** A target the test plays: its asks counted, its focus and the remote's move set by the test. */
function target() {
  const t = { asks: 0, holds: false, done: false, bound: 0 }
  const stop = startFocusAsk({
    ask: () => {
      t.asks++
    },
    holds: () => t.holds,
    done: () => t.done,
    onBound: () => {
      t.bound++
    },
  })
  return { t, stop }
}

test('the bound is 1.5 s and the ask is made every 100 ms', () => {
  expect(FOCUS_ASK_EVERY_MS).toBe(100)
  expect(FOCUS_ASK_BOUND_MS).toBe(1_500)
})

test('the ask is made at once, then again every 100 ms until the target reports the focus, and then stops', () => {
  const { t } = target()
  expect(t.asks).toBe(1)
  jest.advanceTimersByTime(99)
  expect(t.asks).toBe(1)
  jest.advanceTimersByTime(1)
  expect(t.asks).toBe(2)
  jest.advanceTimersByTime(200)
  expect(t.asks).toBe(4)
  // the target has the focus: the next look stops the ask
  t.holds = true
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS)
  expect(t.asks).toBe(4)
  expect(t.bound).toBe(0)
})

test('a focus that comes and goes before the next look is asked for again (Android put another view back)', () => {
  const { t } = target()
  t.holds = true
  t.holds = false
  jest.advanceTimersByTime(FOCUS_ASK_EVERY_MS)
  expect(t.asks).toBe(2)
  t.holds = true
  jest.advanceTimersByTime(FOCUS_ASK_EVERY_MS * 3)
  expect(t.asks).toBe(2)
})

test('it stops at the bound with no focus reported: the safety net is called once', () => {
  const { t } = target()
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS - 1)
  expect(t.asks).toBe(FOCUS_ASK_BOUND_MS / FOCUS_ASK_EVERY_MS)
  expect(t.bound).toBe(0)
  jest.advanceTimersByTime(1)
  expect(t.bound).toBe(1)
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS)
  expect(t.asks).toBe(FOCUS_ASK_BOUND_MS / FOCUS_ASK_EVERY_MS)
  expect(t.bound).toBe(1)
})

test('the remote moved on from the target: the ask stops, with no safety net', () => {
  const { t } = target()
  jest.advanceTimersByTime(FOCUS_ASK_EVERY_MS)
  t.done = true
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS)
  expect(t.asks).toBe(2)
  expect(t.bound).toBe(0)
})

test('stopped (another ask, or the screen went): nothing more is asked, and no safety net', () => {
  const { t, stop } = target()
  stop()
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS * 2)
  expect(t.asks).toBe(1)
  expect(t.bound).toBe(0)
})

test('a target that already holds the focus is not asked at all', () => {
  const t = { asks: 0 }
  startFocusAsk({
    ask: () => {
      t.asks++
    },
    holds: () => true,
    done: () => false,
    onBound: () => {},
  })
  jest.advanceTimersByTime(FOCUS_ASK_BOUND_MS)
  expect(t.asks).toBe(0)
})
