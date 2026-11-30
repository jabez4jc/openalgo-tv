// The chart's two native reads (design 7.9): the interval list and every exchange's session
// calendar. The phone keeps them in TanStack Query (market/chart/queries.ts); the TV has no query
// client, so they are kept here, per services container: read once per IST day, and after a
// failure the defaults stand for 5 minutes before the next read.
import type { Api } from '~/core/http/api'
import { log } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
import type { CalendarSpecJson } from '~/dom/bridge/protocol'
import { type Calendars, loadCalendars } from './calendar'
import { chartIntervals } from './intervals'
import { IntervalsSchema } from './schemas'

/** How long the defaults stand after a failed read (the phone's calendar staleTime for them). */
export const SOURCES_RETRY_MS = 300_000

export type ChartSources = {
  intervals: readonly string[]
  calendars: Record<string, CalendarSpecJson>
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
      return { intervals: chartIntervals(data, polling), calendars: cal.calendars }
    },
  }
}

export type ChartSourcesReader = ReturnType<typeof createChartSources>
