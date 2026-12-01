// What the chart is built from besides its bars: the server's interval list and every exchange's
// session calendar, each read once per IST day (the phone keeps them in TanStack Query).
import type { z } from 'zod'
import { ApiError } from '~/core/http/errors'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { DEFAULT_CALENDARS, IST_OFFSET_MS } from './calendar'
import { FALLBACK_INTERVALS } from './intervals'
import { createChartSources } from './sources'

const ok = (data: unknown) => ({ status: 'success', data })
/** Monday 2026-11-30, 10:00 IST. */
const T0 = Date.UTC(2026, 10, 30, 4, 30)
const midnightIst = (date: string) => Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS
const MIDNIGHT_IST = midnightIst('2026-11-30')
/**
 * A date's sessions: NSE at its usual hours, MCX closing at 23:30 (the default is 23:55), so the
 * server's read shows.
 */
const timings = (date: string) => {
  const m = midnightIst(date)
  return [
    { exchange: 'NSE', start_time: m + 33_300_000, end_time: m + 55_800_000 },
    { exchange: 'MCX', start_time: m + 32_400_000, end_time: m + 84_600_000 },
  ]
}
const INTERVALS = {
  seconds: ['1s', '5s'],
  minutes: ['1m', '5m', '15m'],
  hours: ['1h'],
  days: ['D'],
}

function fakeApi() {
  const control = { intervals: 'ok' as 'ok' | 'fail', timings: 'ok' as 'ok' | 'fail' }
  const calls: string[] = []
  const fail = (endpoint: string) => new ApiError({ kind: 'Network', status: 0, endpoint })
  const api = {
    async call<T>(id: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
      calls.push(id)
      if (id === 'intervals') {
        if (control.intervals === 'fail') throw fail(id)
        return schema.parse(ok(INTERVALS))
      }
      if (id === 'market/holidays') return schema.parse(ok([]))
      if (id === 'market/timings') {
        if (control.timings === 'fail') throw fail(id)
        return schema.parse(ok(timings(String(body.date))))
      }
      throw new Error(`unexpected call ${id}`)
    },
  }
  const count = (id: string) => calls.filter((c) => c === id).length
  return { api, control, count }
}

beforeEach(() => keepExpectedLogs({ info: /\[chart\] (calendar|intervals) read failed/ }))
afterEach(() => jest.restoreAllMocks())

test('two get calls on one IST day send intervals once', async () => {
  const f = fakeApi()
  const sources = createChartSources(f.api)
  const a = await sources.get(T0, false)
  const b = await sources.get(T0 + 6 * 3_600_000, false)
  expect(f.count('intervals')).toBe(1)
  expect(f.count('market/timings')).toBe(1)
  expect(a.intervals).toEqual(['1s', '5s', '1m', '5m', '15m', '1h', 'D'])
  expect(b).toEqual(a)
  expect(a.calendars.MCX?.sessions).toEqual(['0900-2330:23456'])
  expect(a.calendarsFallback).toBe(false)
})

test('calls that overlap share one read', async () => {
  const f = fakeApi()
  const sources = createChartSources(f.api)
  const [a, b] = await Promise.all([sources.get(T0, false), sources.get(T0, true)])
  expect(f.count('intervals')).toBe(1)
  expect(f.count('market/timings')).toBe(1)
  expect(a.calendars).toEqual(b.calendars)
})

test('the next IST day reads both again', async () => {
  const f = fakeApi()
  const sources = createChartSources(f.api)
  await sources.get(T0, false)
  // 2026-12-01 00:05 IST
  const next = await sources.get(MIDNIGHT_IST + 86_400_000 + 300_000, false)
  expect(f.count('intervals')).toBe(2)
  expect(f.count('market/timings')).toBe(2)
  expect(next.calendars.MCX?.sessions).toEqual(['0900-2330:23456'])
})

test('a failed market/timings gives the defaults and is read again after 300,000 ms', async () => {
  const f = fakeApi()
  f.control.timings = 'fail'
  const sources = createChartSources(f.api)
  const a = await sources.get(T0, false)
  expect(a.calendars).toEqual(DEFAULT_CALENDARS)
  // the answer says they are the defaults, so a screen that keeps them knows to ask again (task 4)
  expect(a.calendarsFallback).toBe(true)
  expect(f.count('market/timings')).toBe(1)
  f.control.timings = 'ok'
  const b = await sources.get(T0 + 299_999, false)
  expect(f.count('market/timings')).toBe(1)
  expect(b.calendars).toEqual(DEFAULT_CALENDARS)
  expect(b.calendarsFallback).toBe(true)
  const c = await sources.get(T0 + 300_000, false)
  expect(f.count('market/timings')).toBe(2)
  expect(c.calendars.MCX?.sessions).toEqual(['0900-2330:23456'])
  expect(c.calendarsFallback).toBe(false)
  // the server's calendar holds for the rest of the day
  await sources.get(T0 + 3_600_000, false)
  expect(f.count('market/timings')).toBe(2)
  // the interval list was read once all along
  expect(f.count('intervals')).toBe(1)
})

test('a failed intervals read gives the fallback list and is read again after 300,000 ms', async () => {
  const f = fakeApi()
  f.control.intervals = 'fail'
  const sources = createChartSources(f.api)
  expect((await sources.get(T0, false)).intervals).toEqual(FALLBACK_INTERVALS)
  f.control.intervals = 'ok'
  expect((await sources.get(T0 + 299_999, false)).intervals).toEqual(FALLBACK_INTERVALS)
  expect(f.count('intervals')).toBe(1)
  expect((await sources.get(T0 + 300_000, false)).intervals).toContain('15m')
  expect(f.count('intervals')).toBe(2)
})

test('polling: true drops second intervals', async () => {
  const f = fakeApi()
  const sources = createChartSources(f.api)
  expect((await sources.get(T0, true)).intervals).toEqual(['1m', '5m', '15m', '1h', 'D'])
  expect((await sources.get(T0, false)).intervals).toEqual([
    '1s',
    '5s',
    '1m',
    '5m',
    '15m',
    '1h',
    'D',
  ])
  expect(f.count('intervals')).toBe(1)
})
