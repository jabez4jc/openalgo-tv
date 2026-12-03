// What the grid page may ask of native (TV design 6.1): its history and search over the chart's
// allowlist, an OpenScript source and an instrument's facts from chart sync, and its WebSocket
// emulated over the app's own feed. Its events go to the screen. Adapted from the phone's
// useChartGateway: no storage, no intents, no order frames.
// - A hidden chart sends nothing: its requests wait for the next focus (one shared wait per hidden
//   period, not a listener per request), and its polled quotes stop (TV design 6.3).
// - Under polling the emulation relays polled quotes, framed only while the instrument's exchange
//   is in session by the server's calendar; the defaults stand in until that is read, and an
//   exchange it does not list is not filtered.
// - The page is a chart host: one frame per tick, with the tick's own time and traded quantity,
//   and FEED_OPEN when the app's feed is live again (OpenAlgo web's /trading, replicated).
// - `reset` lets go of everything a page holds: the WebView died, or the screen reloads it or goes.
//   A page that loads again on the same host restarts its socket ids at 1, so its holds go then
//   too.
// - Chart sync's routes answer only while chart sync has a setup to give a page (its status is
//   synced, changed or empty: prepareGrid answers one then); the sync itself serves only the
//   OpenScript hashes that setup lists.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ChartSyncStatus, useChartSync } from '~/core/chartsync/contract'
import { useServices } from '~/core/services/services'
import type { DomHandlers } from '~/dom/bridge/DomHost'
import type { Outbox } from '~/dom/bridge/outbox'
import type { CalendarSpecJson, DomEvent } from '~/dom/bridge/protocol'
import { createChartRoutes } from '~/dom/gateway/chartRoutes'
import { createRequestRouter } from '~/dom/gateway/requests'
import { createWsEmulation } from '~/dom/gateway/wsEmulation'
import { calendarExchange, DEFAULT_CALENDARS, inSession } from '~/market/chart/calendar'
import { chartSourcesFor } from '~/market/chart/sources'

/** The statuses whose setup a grid page is given (the contract's prepareGrid). */
const WITH_SETUP: ReadonlySet<ChartSyncStatus['kind']> = new Set(['synced', 'changed', 'empty'])

export type GridGatewayOptions = {
  /** The current page's outbox; a new page (a new host) comes with a new one. */
  outbox: Outbox
  /** The screen is in front and the app in the foreground. */
  active: boolean
  /** The app is polling for prices. */
  polling: boolean
  onEvent: (e: DomEvent) => void
}

/** Resolves the requests that wait for the screen to be shown again. */
type Waiting = { promise: Promise<void>; resolve: () => void }

function waiting(): Waiting {
  let resolve = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

export function useGridGateway(o: GridGatewayOptions): { handlers: DomHandlers; reset(): void } {
  const s = useServices()
  const sync = useChartSync()
  const latest = useRef(o)
  latest.current = o

  // The server's calendars once they are read, for the emulation's open-hours filter.
  const sessions = useRef<Record<string, CalendarSpecJson>>(DEFAULT_CALENDARS)
  useEffect(() => {
    let live = true
    void chartSourcesFor(s)
      .get(Date.now(), o.polling)
      .then((r) => {
        if (live) sessions.current = r.calendars
      })
    return () => {
      live = false
    }
  }, [s, o.polling])

  // The emulation and the hidden-period wait read the screen's state when they run.
  const shown = useRef<{ active: boolean; waiting: Waiting | null }>({
    active: o.active,
    waiting: null,
  })
  useEffect(() => {
    const g = shown.current
    g.active = o.active
    if (!o.active || g.waiting === null) return
    g.waiting.resolve()
    g.waiting = null
  }, [o.active])

  const [emulation] = useState(() =>
    createWsEmulation({
      realtime: s.realtime,
      store: s.store,
      polling: s.polling,
      // the same feed status the polling consumers and the app's badges follow
      feedMode: () =>
        latest.current.polling || s.realtime.status().state === 'polling' ? 'polling' : 'live',
      whenPolling: 'relay',
      active: () => shown.current.active,
      post: (m) => latest.current.outbox.post(m),
      isOpen: (exchange, now) => {
        const spec = sessions.current[calendarExchange(exchange)]
        return spec ? inSession(spec, now) : null
      },
      // The chart page builds and repairs its candles as OpenAlgo web's /trading does: from every
      // tick with its own time, and at once when the app's feed is live again (FEED_OPEN).
      everyTick: true,
      feedOpen: true,
    }),
  )

  const reset = useCallback(() => {
    emulation.closeAll()
    latest.current.outbox.clear()
  }, [emulation])
  // the screen goes: nothing it held stays
  useEffect(() => reset, [reset])

  const whenActive = useCallback((): Promise<void> => {
    const g = shown.current
    if (g.active) return Promise.resolve()
    g.waiting ??= waiting()
    return g.waiting.promise
  }, [])

  // One set per page: its requests are counted against the per-page cap on their own. Once a new
  // page has the outbox, the old page's late events and socket messages are dropped: its 'loaded'
  // would queue the new page a second init, and its socket ids are the new page's too. A new
  // outbox is a new page, which gets its own set.
  const handlers = useMemo<DomHandlers>(() => {
    let loaded = false
    const outbox = o.outbox
    const current = () => latest.current.outbox === outbox
    const routes = createChartRoutes(s.api, {
      sync,
      hasSetup: () => sync !== null && WITH_SETUP.has(sync.getState().status.kind),
    })
    return {
      request: createRequestRouter(routes, { whenActive }),
      socket: (m) => {
        if (current()) emulation.handle(m)
      },
      event: (e) => {
        if (!current()) return
        if (e.name === 'loaded') {
          // the page loaded again on this host: what the last load held goes first
          if (loaded) reset()
          loaded = true
        }
        latest.current.onEvent(e)
      },
    }
  }, [o.outbox, s.api, sync, whenActive, emulation, reset])

  return { handlers, reset }
}
