// The chart's two native reads (design 7.9): the interval list and every exchange's session
// calendar. The phone keeps them in TanStack Query (market/chart/queries.ts); the TV has no query
// client, so they are kept here, per services container: read once per IST day, and after a
// failure the defaults stand for 5 minutes before the next read. `chartSourcesFor` gives the one
// reader of a container (moved here from the chart's useGridGateway in Milestone 3, task 3b), so
// the chart, the watchlist and the option chain share one calendar read.
import type { Api } from '~/core/http/api'
import { log } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
import type { Services } from '~/core/services/services'
import type { CalendarSpecJson } from '~/dom/bridge/protocol'
import { type Calendars, loadCalendars } from './calendar'
import { chartIntervals } from './intervals'
import { IntervalsSchema } from './schemas'

/** How long the defaults stand after a failed read (the phone's calendar staleTime for them). */
export const SOURCES_RETRY_MS = 300_000

export type ChartSources = {
  intervals: readonly string[]
  calendars: Record<string, CalendarSpecJson>
  /**
   * The calendars are the server's default hours because the read failed (they are read again
   * SOURCES_RETRY_MS after it): a screen that keeps them asks again (useMarketOpen, Milestone 3).
   */
  calendarsFallback: boolean
}

type IntervalsData = Parameters<typeof chartIntervals>[0]

/** One read: the IST day it is for, when it started, and whether it failed (null while out). */
type Read<T> = { day: string; at: number; failed: boolean | null; value: Promise<T> }

export function createChartSources(api: Pick<Api, 'call'>) {
  let intervals: Read<IntervalsData> | null = null
  let calendars: Read<Calendars> | null = null

  /** A read still good at `now`: today's, and not a failure older than SOURCES_RETRY_MS. */
  const good = <T>(r: Read<T> | null, day: string, now: number): r is Read<T> =>
    r !== null && r.day === day && (r.failed !== true || now - r.at < SOURCES_RETRY_MS)

  /** Starts a read; `load` never rejects, and `isFailure` says whether its answer is a fallback. */
  function start<T>(
    day: string,
    now: number,
    load: () => Promise<T>,
    isFailure: (v: T) => boolean,
  ): Read<T> {
    const value = load()
    const r: Read<T> = { day, at: now, failed: null, value }
    value.then(
      (v) => {
        r.failed = isFailure(v)
      },
      () => {
        r.failed = true
      },
    )
    return r
  }

  return {
    /** The interval codes (without seconds when `polling`) and the calendars, for `now`. */
    async get(now: number, polling: boolean): Promise<ChartSources> {
      const day = istDate(now)
      if (!good(intervals, day, now)) {
        intervals = start(
          day,
          now,
          () =>
            api.call('intervals', {}, IntervalsSchema).catch((e: unknown) => {
              log.info('chart', 'intervals read failed: the fallback list', e)
              return null
            }),
          (v) => v === null,
        )
      }
      if (!good(calendars, day, now)) {
        calendars = start(
          day,
          now,
          () => loadCalendars(api, now),
          (v) => v.source === 'defaults',
        )
      }
      const [data, cal] = await Promise.all([intervals.value, calendars.value])
      return {
        intervals: chartIntervals(data, polling),
        calendars: cal.calendars,
        calendarsFallback: cal.source === 'defaults',
      }
    },
  }
}

export type ChartSourcesReader = ReturnType<typeof createChartSources>

/** The chart's interval list and calendars, read once per services container (each IST day). */
const sourcesByServices = new WeakMap<Services, ChartSourcesReader>()
export function chartSourcesFor(s: Services): ChartSourcesReader {
  let r = sourcesByServices.get(s)
  if (!r) {
    r = createChartSources(s.api)
    sourcesByServices.set(s, r)
  }
  return r
}
