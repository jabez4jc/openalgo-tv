// "Market closed" on the watchlist and the option chain (Milestone 3, task 3b; TV design 5.2):
// whether an exchange is in session now, by the server's holiday-aware calendars the chart already
// reads once per services container (chartSourcesFor), and by the fixed hours until they are read.
import { useCallback, useEffect, useRef, useState } from 'react'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useServices } from '~/core/services/services'
import type { CalendarSpecJson } from '~/dom/bridge/protocol'
import { calendarExchange, inSession } from './calendar'
import { chartSourcesFor } from './sources'

/** How often an open screen checks again whether its market is open. */
export const MARKET_OPEN_RECHECK_MS = 60_000

type Calendars = Readonly<Record<string, CalendarSpecJson>>

/**
 * Whether `exchange` is in session at `now`: by the server's calendar for the exchange it follows
 * (an index its exchange's), else by the fixed hours (an exchange the calendars do not list, or no
 * calendars yet).
 */
export function isMarketOpen(calendars: Calendars | null, exchange: string, now: number): boolean {
  const spec = calendars?.[calendarExchange(exchange)]
  return spec ? inSession(spec, now) : isExchangeOpen(exchange, now)
}

/**
 * Whether `exchange` is open now (false for none). It reads the container's calendars once per
 * mount, answering by the fixed hours until they land, and checks again every
 * MARKET_OPEN_RECHECK_MS while the screen is active. Each render answers for the time it renders
 * at, and a check re-renders only when the answer changed. A read that fell back to the default
 * hours is asked for again at each check (Milestone 3, task 4): the sources answer with the
 * defaults they hold until their retry (SOURCES_RETRY_MS), then read the server's again.
 */
export function useMarketOpen(exchange: string | null): boolean {
  const services = useServices()
  const active = useScreenActive()
  const [read, setRead] = useState<{ calendars: Calendars; fallback: boolean } | null>(null)
  const calendars = read?.calendars ?? null
  const [, recheck] = useState(0)
  /** The mount is still here, for a read that lands after it went. */
  const live = useRef(true)

  const load = useCallback(() => {
    void chartSourcesFor(services)
      .get(Date.now(), false)
      .then((r) => {
        if (!live.current) return
        setRead((was) =>
          was?.calendars === r.calendars && was.fallback === r.calendarsFallback
            ? was
            : { calendars: r.calendars, fallback: r.calendarsFallback },
        )
      })
  }, [services])

  useEffect(() => {
    live.current = true
    load()
    return () => {
      live.current = false
    }
  }, [load])

  const open = exchange !== null && isMarketOpen(calendars, exchange, Date.now())
  const shown = useRef(open)
  shown.current = open
  const fallback = read?.fallback === true

  useEffect(() => {
    if (!active || exchange === null) return
    const id = setInterval(() => {
      if (fallback) load()
      if (isMarketOpen(calendars, exchange, Date.now()) !== shown.current) recheck((n) => n + 1)
    }, MARKET_OPEN_RECHECK_MS)
    return () => clearInterval(id)
  }, [active, exchange, calendars, fallback, load])

  return open
}
