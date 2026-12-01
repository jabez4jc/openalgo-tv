// Each pane's session (task 7b, rulings M2-R8 and M2-R11): whether its market is open now and when
// that next changes, from the calendars native pushes, and whether a live bar lies in a session at
// all. A pre-open tick (a broker's snapshot of the last price) must not become a bar of its own, or
// every tail refresh after it asks history for a day that has no candles yet.
import { sessionCalendarOf } from './calendars'
import {
  barInSession,
  completedBarIn,
  nextLookMs,
  SESSION_LOOK_MAX_MS,
  SESSION_SETTLE_MS,
  sessionNow,
} from './sessions'
import { NSE } from './testSync'

const utc = (iso: string) => Date.parse(iso) / 1000
const NIFTY = { symbol: 'NIFTY', exchange: 'NSE_INDEX' }
const calendars = sessionCalendarOf({ NSE })

/** Tuesday 1 December 2026, IST. */
const TUE_0825 = utc('2026-12-01T02:55:00Z')
const TUE_0900 = utc('2026-12-01T03:30:00Z')
const TUE_0915 = utc('2026-12-01T03:45:00Z')
const TUE_1030 = utc('2026-12-01T05:00:00Z')
const TUE_1525 = utc('2026-12-01T09:55:00Z')
const TUE_1530 = utc('2026-12-01T10:00:00Z')
const TUE_MIDNIGHT = utc('2026-11-30T18:30:00Z')
const SAT_1000 = utc('2026-12-05T04:30:00Z')
const SAT_MIDNIGHT = utc('2026-12-04T18:30:00Z')

test("before the open a pane's market is closed until the pre-open; in the session it is open until the close", () => {
  expect(sessionNow(calendars, NIFTY, TUE_0825)).toEqual({ open: false, changesAt: TUE_0900 })
  // the pre-open is not the session: history has no candles there
  expect(sessionNow(calendars, NIFTY, TUE_0900 + 60)).toEqual({
    open: false,
    changesAt: TUE_0915,
  })
  expect(sessionNow(calendars, NIFTY, TUE_1030)).toEqual({ open: true, changesAt: TUE_1530 })
  expect(sessionNow(calendars, { symbol: 'INFY', exchange: 'NSE' }, SAT_1000).open).toBe(false)
})

test('an exchange without a calendar, or no calendars at all, is always open and never changes', () => {
  expect(sessionNow(calendars, { symbol: 'CRUDEOIL', exchange: 'MCX' }, TUE_0825)).toEqual({
    open: true,
    changesAt: null,
  })
  expect(sessionNow(null, NIFTY, TUE_0825)).toEqual({ open: true, changesAt: null })
})

test('a bar is in the session when any of its span is: a pre-open, post-close or weekend bar is not', () => {
  const at = (interval: string, time: number) =>
    barInSession(calendars, { ...NIFTY, interval }, time)
  // the TV's pre-open tick, bucketed at 08:25 IST
  expect(at('5m', TUE_0825)).toBe(false)
  expect(at('5m', TUE_0900)).toBe(false)
  expect(at('5m', TUE_0915)).toBe(true)
  expect(at('5m', TUE_1525)).toBe(true)
  expect(at('5m', TUE_1530)).toBe(false)
  expect(at('1m', SAT_1000)).toBe(false)
  // an hour bar that opens before the session and reaches into it
  expect(at('1h', TUE_0825)).toBe(true)
  // a day bar opens at IST midnight: it is in the session on a trading day, not on a Saturday
  expect(at('D', TUE_MIDNIGHT)).toBe(true)
  expect(at('D', SAT_MIDNIGHT)).toBe(false)
  // a calendar period has no fixed length: it is never held back
  expect(at('M', SAT_MIDNIGHT)).toBe(true)
})

test('a bar of an exchange without a calendar, or of an interval the library does not know, is in the session', () => {
  expect(barInSession(calendars, { symbol: 'X', exchange: 'MCX', interval: '5m' }, TUE_0825)).toBe(
    true,
  )
  expect(barInSession(null, { ...NIFTY, interval: '5m' }, TUE_0825)).toBe(true)
  expect(barInSession(calendars, { ...NIFTY, interval: '10T' }, TUE_0825)).toBe(true)
})

test('a page looks at its sessions again a little after the soonest change, and at least hourly', () => {
  const now = TUE_0825 * 1000
  expect(SESSION_SETTLE_MS).toBe(5_000)
  expect(SESSION_LOOK_MAX_MS).toBe(3_600_000)
  // 09:15 is 50 minutes away: an hour is the most a page waits
  expect(nextLookMs([TUE_0915, null], now)).toBe(50 * 60_000 + SESSION_SETTLE_MS)
  expect(nextLookMs([TUE_0915, TUE_0900], now)).toBe(35 * 60_000 + SESSION_SETTLE_MS)
  expect(nextLookMs([utc('2026-12-07T03:30:00Z')], now)).toBe(SESSION_LOOK_MAX_MS)
  expect(nextLookMs([null], now)).toBe(SESSION_LOOK_MAX_MS)
  expect(nextLookMs([], now)).toBe(SESSION_LOOK_MAX_MS)
  // a change that is already due is looked at once history has had its moment
  expect(nextLookMs([TUE_0825 - 1], now)).toBe(SESSION_SETTLE_MS)
})

// Fix round 1 (finding 3): a broker whose history holds only completed candles answers a tail read
// in the first bar of the session with nothing, and nothing is missing then.
test('a tail window holds a completed session bar only once a bar of the session has closed in it', () => {
  const at = (interval: string, from: number, to: number, now: number) =>
    completedBarIn(calendars, { ...NIFTY, interval, from, to }, now)
  const TUE_0850 = utc('2026-12-01T03:20:00Z')
  const MON_1500 = utc('2026-11-30T09:30:00Z')
  // 09:15:30, the stream's 09:15 bar held: the window from 08:50 holds no closed session bar
  expect(at('5m', TUE_0850, TUE_0915 + 30, TUE_0915 + 30)).toBe(false)
  expect(at('5m', TUE_0850, TUE_0915 + 299, TUE_0915 + 299)).toBe(false)
  // 09:20:01: the 09:15 bar has closed
  expect(at('5m', TUE_0850, TUE_0915 + 301, TUE_0915 + 301)).toBe(true)
  // a 1-minute chart: 09:16:05 has the 09:15 bar closed, 09:15:30 has none
  expect(at('1m', TUE_0915 - 240, TUE_0915 + 30, TUE_0915 + 30)).toBe(false)
  expect(at('1m', TUE_0915 - 180, TUE_0915 + 65, TUE_0915 + 65)).toBe(true)
  // a window reaching back into the last session holds its closed bars
  expect(at('5m', MON_1500, TUE_0825, TUE_0825)).toBe(true)
  // the request's end, when it is before now, bounds the window
  expect(at('5m', TUE_0850, TUE_0915 + 30, TUE_1030)).toBe(false)
})

test('a window the page cannot judge is taken to hold closed bars, as before', () => {
  const now = TUE_0915 + 30
  const req = { ...NIFTY, interval: '5m', from: TUE_0900, to: now }
  expect(completedBarIn(null, req, now)).toBe(true)
  expect(completedBarIn(calendars, { ...req, exchange: 'MCX' }, now)).toBe(true)
  expect(completedBarIn(calendars, { ...req, interval: 'M' }, now)).toBe(true)
  expect(completedBarIn(calendars, { ...NIFTY, interval: '5m' }, now)).toBe(true)
})
