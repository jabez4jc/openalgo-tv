// "Market closed" on the watchlist and the option chain (Milestone 3, task 3b; Review Focus 4): the
// server's holiday-aware calendars that the chart already reads once per services container, with
// the fixed hours standing in until they are read. No answer depends on the hour CI runs at: every
// case sets its clock.
import { act, render } from '@testing-library/react-native'
import { useEffect } from 'react'
import type { z } from 'zod'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { CalendarSpecJson } from '~/dom/bridge/protocol'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { IST_OFFSET_MS } from './calendar'
import { isMarketOpen, MARKET_OPEN_RECHECK_MS, useMarketOpen } from './marketOpen'
import { chartSourcesFor, SOURCES_RETRY_MS } from './sources'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn(() => true) }))

/** Tuesday 2026-12-01 10:42:13 IST, NSE open (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)
/** Tuesday 2026-12-01 18:00 IST. */
const EVENING = Date.UTC(2026, 11, 1, 12, 30)
/** Saturday 2026-12-05 11:00 IST. */
const SATURDAY = Date.UTC(2026, 11, 5, 5, 30)
/** Tuesday 2026-12-01 03:00 IST. */
const NIGHT = Date.UTC(2026, 10, 30, 21, 30)
/** Friday 2026-12-25 11:00 IST, an NSE holiday. */
const HOLIDAY = Date.UTC(2026, 11, 25, 5, 30)

/** The holidays fixture: 2026-12-25 closes NSE, BSE, NFO and BFO; MCX trades. */
const HOLIDAYS: Record<number, unknown[]> = {
  2026: [
    {
      date: '2026-12-25',
      description: 'Christmas',
      holiday_type: 'TRADING_HOLIDAY',
      closed_exchanges: ['NSE', 'BSE', 'NFO', 'BFO'],
      open_exchanges: [],
    },
  ],
  2027: [],
}

const midnightIst = (date: string) => Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS
const H = 3_600_000
const M = 60_000
/** A date's sessions as the server sends them: MCX closes at 23:30 (the fixed hours say 23:55). */
const timings = (date: string) => {
  const m = midnightIst(date)
  const at = (h: number, min = 0) => m + h * H + min * M
  return [
    { exchange: 'NSE', start_time: at(9, 15), end_time: at(15, 30) },
    { exchange: 'BSE', start_time: at(9, 15), end_time: at(15, 30) },
    { exchange: 'NFO', start_time: at(9, 15), end_time: at(15, 30) },
    { exchange: 'BFO', start_time: at(9, 15), end_time: at(15, 30) },
    { exchange: 'MCX', start_time: at(9), end_time: at(23, 30) },
    { exchange: 'CRYPTO', start_time: m, end_time: m + 24 * H - 1_000 },
  ]
}

type Held = { release: () => void }

/**
 * The calendar routes behind the API; `hold` keeps market/timings out until released, and
 * `failFirst` gives the first market/holidays read no answer (the defaults stand then).
 */
function fakeApi(o: { hold?: boolean; failFirst?: boolean } = {}) {
  const calls: { id: string; body: Record<string, unknown> }[] = []
  let unanswered = o.failFirst === true
  let release = () => {}
  const gate = o.hold
    ? new Promise<void>((r) => {
        release = r
      })
    : Promise.resolve()
  const api = {
    async call<T>(id: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
      calls.push({ id, body })
      if (id === 'market/holidays') {
        if (unanswered) {
          unanswered = false
          throw new Error('no answer')
        }
        return schema.parse({ status: 'success', data: HOLIDAYS[Number(body.year)] ?? [] })
      }
      if (id === 'market/timings') {
        await gate
        return schema.parse({ status: 'success', data: timings(String(body.date)) })
      }
      if (id === 'intervals') return schema.parse({ status: 'success', data: { minutes: ['1m'] } })
      throw new Error(`unexpected call ${id}`)
    },
  }
  const held: Held = { release: () => release() }
  return { api, calls, held }
}

/** A services container as these hooks see it: the API the chart's sources read through. */
const servicesWith = (api: ReturnType<typeof fakeApi>['api']) => ({ api }) as unknown as Services

/** The server's calendars, built from the fixture as the chart reads them. */
async function serverCalendars(): Promise<Record<string, CalendarSpecJson>> {
  const f = fakeApi()
  return (await chartSourcesFor(servicesWith(f.api)).get(NOW, false)).calendars
}

beforeEach(() => jest.useFakeTimers({ now: NOW }))
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('isMarketOpen', () => {
  test('NSE at 18:00 IST is closed; MCX at 18:00 IST is open; MCX_INDEX follows MCX', async () => {
    const cal = await serverCalendars()
    for (const c of [cal, null]) {
      expect(isMarketOpen(c, 'NSE', EVENING)).toBe(false)
      expect(isMarketOpen(c, 'NSE_INDEX', EVENING)).toBe(false)
      expect(isMarketOpen(c, 'MCX', EVENING)).toBe(true)
      expect(isMarketOpen(c, 'MCX_INDEX', EVENING)).toBe(true)
    }
    // 23:45 IST: the server's MCX closed at 23:30, and MCX_INDEX with it; the fixed hours run to 23:55
    const late = Date.UTC(2026, 11, 1, 18, 15)
    expect(isMarketOpen(cal, 'MCX', late)).toBe(false)
    expect(isMarketOpen(cal, 'MCX_INDEX', late)).toBe(false)
    expect(isMarketOpen(null, 'MCX', late)).toBe(true)
    expect(isMarketOpen(null, 'MCX_INDEX', late)).toBe(true)
  })

  test('CRYPTO is open on Saturday 11:00 and at 03:00 IST', async () => {
    const cal = await serverCalendars()
    for (const c of [cal, null]) {
      expect(isMarketOpen(c, 'CRYPTO', SATURDAY)).toBe(true)
      expect(isMarketOpen(c, 'CRYPTO', NIGHT)).toBe(true)
      expect(isMarketOpen(c, 'NSE', SATURDAY)).toBe(false)
      expect(isMarketOpen(c, 'MCX', NIGHT)).toBe(false)
    }
  })

  test("NSE_INDEX at 11:00 IST on 2026-12-25 is closed with the server's calendars, and open by the fixed hours alone", async () => {
    const cal = await serverCalendars()
    expect(isMarketOpen(cal, 'NSE_INDEX', HOLIDAY)).toBe(false)
    expect(isMarketOpen(cal, 'NSE', HOLIDAY)).toBe(false)
    expect(isMarketOpen(cal, 'NFO', HOLIDAY)).toBe(false)
    // the holiday closes only the exchanges it lists
    expect(isMarketOpen(cal, 'MCX', HOLIDAY)).toBe(true)
    expect(isMarketOpen(null, 'NSE_INDEX', HOLIDAY)).toBe(true)
    expect(isMarketOpen(null, 'NSE', HOLIDAY)).toBe(true)
  })

  test('an exchange the calendars do not list answers by the fixed hours; one neither knows is closed', async () => {
    const cal = await serverCalendars()
    expect(isMarketOpen({ NSE: cal.NSE as CalendarSpecJson }, 'MCX', EVENING)).toBe(true)
    expect(isMarketOpen(cal, 'NOPE', NOW)).toBe(false)
    expect(isMarketOpen(null, 'NOPE', NOW)).toBe(false)
  })
})

/** Shows useMarketOpen's answer, and counts its commits. */
function Probe(props: { exchange: string | null; seen: boolean[] }) {
  const open = useMarketOpen(props.exchange)
  useEffect(() => {
    props.seen.push(open)
  })
  return null
}

const settle = () => act(async () => {})
const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))

describe('useMarketOpen', () => {
  test("useMarketOpen('NSE') answers from the fixed hours until the calendars land, then from them, and turns false at 15:30 IST within 60,000 ms", async () => {
    // A case about another day sets its own clock: the NSE holiday, where the two answers differ.
    jest.setSystemTime(HOLIDAY)
    const f = fakeApi({ hold: true })
    const seen: boolean[] = []
    await render(
      <ServicesProvider value={servicesWith(f.api)}>
        <Probe exchange="NSE" seen={seen} />
      </ServicesProvider>,
    )
    await settle()
    // the calendars are being read: Friday 11:00 is open by the fixed hours
    expect(f.calls.some((c) => c.id === 'market/timings')).toBe(true)
    expect(seen.at(-1)).toBe(true)
    // they land: the server's calendar says the NSE is shut for the holiday
    f.held.release()
    await settle()
    expect(seen.at(-1)).toBe(false)
    // Monday 2026-12-28 15:29:59 IST: open again, by the same calendars
    await advance(Date.UTC(2026, 11, 28, 9, 59, 59) - HOLIDAY)
    expect(seen.at(-1)).toBe(true)
    // 15:30: closed within one recheck
    await advance(MARKET_OPEN_RECHECK_MS + 1)
    expect(seen.at(-1)).toBe(false)
    // the calendars were read once for the whole mount
    expect(f.calls.filter((c) => c.id === 'market/timings')).toHaveLength(1)
  })

  test("a first read that fell back to the defaults is read again at the sources' retry (5 minutes), and the server's calendars answer from then on (Milestone 3, task 4)", async () => {
    // the NSE holiday: the defaults say open, the server's calendar says closed
    jest.setSystemTime(HOLIDAY)
    keepExpectedLogs({ info: /\[chart\] calendar read failed: defaults/ })
    const f = fakeApi({ failFirst: true })
    const seen: boolean[] = []
    await render(
      <ServicesProvider value={servicesWith(f.api)}>
        <Probe exchange="NSE" seen={seen} />
      </ServicesProvider>,
    )
    await settle()
    const holidays = () => f.calls.filter((c) => c.id === 'market/holidays').length
    const first = holidays()
    expect(first).toBeGreaterThanOrEqual(1)
    expect(seen.at(-1)).toBe(true)
    // the rechecks within the retry ask again, and the sources answer with the defaults they hold
    await advance(SOURCES_RETRY_MS - MARKET_OPEN_RECHECK_MS)
    expect(holidays()).toBe(first)
    expect(seen.at(-1)).toBe(true)
    // the recheck at the retry reads them again: the holiday closes the NSE
    await advance(MARKET_OPEN_RECHECK_MS)
    expect(holidays()).toBeGreaterThan(first)
    expect(seen.at(-1)).toBe(false)
    // a good read is not asked for again
    const timings = f.calls.filter((c) => c.id === 'market/timings').length
    const after = holidays()
    await advance(20 * MARKET_OPEN_RECHECK_MS)
    expect(holidays()).toBe(after)
    expect(f.calls.filter((c) => c.id === 'market/timings')).toHaveLength(timings)
  })

  test('it re-renders only when the answer changes, rechecking every 60,000 ms', async () => {
    expect(MARKET_OPEN_RECHECK_MS).toBe(60_000)
    const f = fakeApi()
    const seen: boolean[] = []
    await render(
      <ServicesProvider value={servicesWith(f.api)}>
        <Probe exchange="NSE" seen={seen} />
      </ServicesProvider>,
    )
    await settle()
    const before = seen.length
    // 10:42:13 to 15:29:13: open all along, nothing to re-render
    await advance(287 * MARKET_OPEN_RECHECK_MS)
    expect(seen.length).toBe(before)
    expect(seen.at(-1)).toBe(true)
    // 15:30:13
    await advance(MARKET_OPEN_RECHECK_MS)
    expect(seen.at(-1)).toBe(false)
    expect(seen.length).toBe(before + 1)
  })

  test('no exchange is never open', async () => {
    const f = fakeApi()
    const seen: boolean[] = []
    await render(
      <ServicesProvider value={servicesWith(f.api)}>
        <Probe exchange={null} seen={seen} />
      </ServicesProvider>,
    )
    await settle()
    expect(seen.at(-1)).toBe(false)
  })

  test('a new exchange answers for itself on its first render', async () => {
    jest.setSystemTime(EVENING)
    const s = servicesWith(fakeApi().api)
    const seen: boolean[] = []
    const ui = (exchange: string) => (
      <ServicesProvider value={s}>
        <Probe exchange={exchange} seen={seen} />
      </ServicesProvider>
    )
    const r = await render(ui('NSE'))
    await settle()
    expect(seen.at(-1)).toBe(false)
    const before = seen.length
    await r.rerender(ui('MCX'))
    // the first commit for MCX is already MCX's answer: no frame of the NSE's
    expect(seen.slice(before)).toEqual([true])
  })

  test('the chart and useMarketOpen share one calendar read per services container (one market/holidays request)', async () => {
    const f = fakeApi()
    const s = servicesWith(f.api)
    const seen: boolean[] = []
    await render(
      <ServicesProvider value={s}>
        <Probe exchange="NSE" seen={seen} />
        <Probe exchange="MCX" seen={seen} />
      </ServicesProvider>,
    )
    // the chart reads its sources as useGridPage and useGridGateway do
    await act(async () => {
      await chartSourcesFor(s).get(Date.now(), false)
      await chartSourcesFor(s).get(Date.now(), true)
    })
    await settle()
    // one read: one market/holidays request for each year a December calendar needs, one timings
    const holidays = f.calls.filter((c) => c.id === 'market/holidays').map((c) => c.body.year)
    expect(holidays).toEqual([2026, 2027])
    expect(f.calls.filter((c) => c.id === 'market/timings')).toHaveLength(1)
    // another container reads its own
    const g = fakeApi()
    await render(
      <ServicesProvider value={servicesWith(g.api)}>
        <Probe exchange="NSE" seen={seen} />
      </ServicesProvider>,
    )
    await settle()
    expect(g.calls.filter((c) => c.id === 'market/holidays')).toHaveLength(2)
    expect(f.calls.filter((c) => c.id === 'market/holidays')).toHaveLength(2)
  })
})
