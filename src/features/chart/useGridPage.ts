// The grid page's life on the chart screen (TV design 5.3, 6.1, 6.2), from the phone's ChartScreen
// for one page over the grid.
// - The page is keyed `epoch:n`: chart sync's epoch, and the count of pages this screen made. An
//   apply moves the epoch, so the page is built again once over the web's setup; Reload makes a
//   new page under the epoch then.
// - Each page reads its sources as it is made: the server's intervals and calendars (once per
//   IST day, shared with the gateway), chart sync's prepared grid, and the TV's grid lines choice
//   for this profile (task 8; the chart tools show it). Once the page has loaded it gets
//   `grid.init`, when every source is in or SOURCE_WAIT_MS after the load, whichever is first:
//   a source still out goes as its fallback (the default intervals and calendars; no web setup,
//   one NSE_INDEX:NIFTY pane; the web's grid lines). Calendars that come later follow as
//   `grid.calendars`; nothing else builds the page again.
// - Never a grid.init for a stale epoch, and never a page built twice for one epoch: prepareGrid
//   may apply a stored copy itself (a slow start), so its answer can be newer than the page's key.
//   Then this page gets nothing, and the page made for that epoch gets the init.
// - `grid.visible` follows the screen being in front and the app in the foreground; back in front,
//   `grid.redraw` loads a pane in error again and refreshes a stale one.
// - OpenAlgo reachable again (task 7b: the feed back to live or polling, the broker's session not
//   logged out, no ban, the sign-in fine, after any of those was not): when a pane is in error or
//   stale, `grid.redraw` once, so a load that failed while OpenAlgo restarted loads by itself.
//   A pane's notice asks the same for its pane alone (`redraw`).
// - A page not ready GRID_READY_TIMEOUT_MS after it was made (counted while in front), one whose
//   first load failed, or one whose renderer the OS killed, gives its message and Reload. A first
//   load that failed while the chart was hidden (its requests wait for the chart) loads again once
//   the chart is back in front. Any other page error is only logged.
// - An app open puts the web's setup back (TV design 5.3.1): chart sync's long open moves the
//   epoch, which builds the page again. Where it does not (chart sync off, or nothing saved on the
//   web), a layout the TV picked goes on its own: LONG_RETURN_WAIT_MS after a return from at least
//   LONG_BACKGROUND_MS in the background, a page still on the epoch it had is built again.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import {
  type GridPrepared,
  LONG_BACKGROUND_MS,
  OPEN_WAIT_MS,
  useChartSync,
  useChartSyncState,
} from '~/core/chartsync/contract'
import { log } from '~/core/log/logger'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { type ConnectionState, useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import type { DomHandlers } from '~/dom/bridge/DomHost'
import { createOutbox, type Outbox } from '~/dom/bridge/outbox'
import {
  type DomEvent,
  GRID_TOPICS,
  type GridCommand,
  type GridInit,
  type GridRedraw,
  type Inst,
  type JSONValue,
} from '~/dom/bridge/protocol'
import { DEFAULT_CALENDARS } from '~/market/chart/calendar'
import { chartIntervals } from '~/market/chart/intervals'
import type { ChartSources } from '~/market/chart/sources'
import { GONE_COPY, TIMEOUT_COPY } from './copy'
import { readGridLines } from './gridLines'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { webLayoutOf } from './layouts'
import { chartSourcesFor, useGridGateway } from './useGridGateway'

/** How long a loaded page waits for a source before it opens with that source's fallback. */
export const SOURCE_WAIT_MS = 3_000
/** How long a page has to say ready, counted while the chart is in front. */
export const GRID_READY_TIMEOUT_MS = 45_000
/** The one pane a grid opens on when the web has no workspace for it (Global Constraints). */
export const FALLBACK_INST: Inst = Object.freeze({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
/**
 * How long after a long return the page waits for chart sync's open to move the epoch (its own
 * OPEN_WAIT_MS, and time for the apply to land) before it puts the web layout back itself.
 */
export const LONG_RETURN_WAIT_MS = OPEN_WAIT_MS + 2_000
/** At most one line per 10 s for the errors a page reports. */
const ERROR_LOG_EVERY_MS = 10_000

export type GridPhase = 'loading' | 'ready' | 'failed' | 'gone'

/**
 * OpenAlgo answers the app: its feed is live or polling, the broker's session is not logged out,
 * no ban stops traffic and the device's sign-in works.
 */
export function openAlgoReachable(c: ConnectionState): boolean {
  return (
    (c.feed === 'live' || c.feed === 'polling') &&
    c.brokerSession !== 'logged_out' &&
    c.banned === null &&
    c.signIn === 'ok'
  )
}

/**
 * One page: its number, the epoch it was made under, its outbox and when it was made; and its
 * sources as they come in (undefined while out). The object is the page's for its whole life.
 */
type Page = {
  n: number
  epoch: number
  outbox: Outbox
  at: number
  sources?: ChartSources
  prepared?: GridPrepared | null
  /** The TV's grid lines choice for this profile; null for none. */
  gridLines?: boolean | null
}
const newPage = (n: number, epoch: number): Page => ({
  n,
  epoch,
  outbox: createOutbox(),
  at: Date.now(),
})

/** What the current page was sent since it last loaded: the init, the calendars, its visibility. */
type Sent = { init?: true; calendars?: string; visible?: boolean }

export type GridPage = {
  /** The host's key: a new key is a new page. */
  key: string
  outbox: Outbox
  handlers: DomHandlers
  /** A command for the page; dropped until the page has its init. */
  post(c: GridCommand): void
  /** Load one pane again (its notice's Reload); dropped until the page has its init. */
  redraw(pane: string): void
  phase: GridPhase
  /** Why the page is not shown (`failed`, `gone`); null otherwise. */
  message: string | null
  /** A new page under the epoch now. */
  reload(): void
  /** The host's: the OS killed the page's renderer. */
  onGone(): void
}

export function useGridPage(): GridPage {
  const s = useServices()
  const sync = useChartSync()
  const syncState = useChartSyncState()
  /** Chart sync's epoch now: 0 without chart sync. */
  const epoch = syncState?.epoch ?? 0
  const epochRef = useRef(epoch)
  epochRef.current = epoch
  const active = useScreenActive()
  const activeRef = useRef(active)
  activeRef.current = active
  const polling = useConnection((c) => c.feed === 'polling')
  const pollingRef = useRef(polling)
  pollingRef.current = polling
  const reachable = useConnection(openAlgoReachable)

  const [page, setPage] = useState(() => newPage(0, epoch))
  const pageRef = useRef(page)
  pageRef.current = page
  const [phase, setPhase] = useState<GridPhase>('loading')
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const [message, setMessage] = useState<string | null>(null)
  /** Each 'loaded' of a page counts one: the page wants its init again. */
  const [loads, setLoads] = useState(0)
  /** The load whose wait for its sources is over. */
  const [waited, setWaited] = useState(0)
  /** A source of the current page came in. */
  const [arrivals, setArrivals] = useState(0)
  /** Each grid.init posted counts one. */
  const [inits, setInits] = useState(0)
  /**
   * The page on screen has sent 'loaded'. A new page has not: until it does, `loads` and `waited`
   * are the last page's, and nothing of them may reach the new page's outbox.
   */
  const pageLoaded = useRef(false)
  const sent = useRef<Sent>({})
  const lastErrorLog = useRef(Number.NEGATIVE_INFINITY)
  /** The first load failed while the chart was hidden: a new page once it is back in front. */
  const reloadInFront = useRef(false)

  const push = useCallback((topic: string, payload: JSONValue) => {
    pageRef.current.outbox.post({ kind: 'push', topic, payload })
  }, [])

  /** The page cannot be shown: its message instead, and what it held is let go of. */
  const fail = useRef<(next: 'failed' | 'gone', copy: string) => void>(() => {})
  const onEvent = (e: DomEvent) => {
    useGridStore.getState().fromEvent(e)
    switch (e.name) {
      case 'loaded':
        // a page that loads again on its host is a new grid: init again, and ready again
        sent.current = {}
        pageLoaded.current = true
        setLoads((n) => n + 1)
        setPhase('loading')
        return
      case 'ready': {
        if (phaseRef.current !== 'loading') return
        const ms = Date.now() - pageRef.current.at
        const { panes, csp } = e.info
        log.info('chart', `open ${ms} ms, panes ${panes.length}, csp ${csp ? 'on' : 'off'}`)
        setPhase('ready')
        return
      }
      case 'error': {
        // A page's own error (a window error, a pane's, a command's) ends nothing: it is logged.
        if (phaseRef.current === 'loading' && e.load) {
          log.warn('chart', `the chart did not load: ${e.message}`)
          // its requests waited for the chart to be in front, and timed out meanwhile
          if (!activeRef.current) reloadInFront.current = true
          else fail.current('failed', e.message === '' ? TIMEOUT_COPY : e.message)
          return
        }
        const now = Date.now()
        if (now - lastErrorLog.current < ERROR_LOG_EVERY_MS) return
        lastErrorLog.current = now
        log.warn('chart', `page error: ${e.message}`)
        return
      }
      default:
        return
    }
  }

  const gateway = useGridGateway({ outbox: page.outbox, active, polling, onEvent })
  const { reset } = gateway
  fail.current = (next, copy) => {
    reset()
    setPhase(next)
    setMessage(copy)
  }
  const onGone = useCallback(() => fail.current('gone', GONE_COPY), [])

  const reload = useCallback(() => {
    reset()
    sent.current = {}
    // this is the new page a failed hidden load waited for: back in front makes no other
    reloadInFront.current = false
    // the new page gets its init from its own load: the last load's wait is not its
    pageLoaded.current = false
    setPage((p) => newPage(p.n + 1, epochRef.current))
    setPhase('loading')
    setMessage(null)
  }, [reset])

  // A new page starts the top bar over, and reads its sources.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new page starts the store over
  useLayoutEffect(() => {
    useGridStore.setState(EMPTY_GRID)
  }, [page])
  useEffect(() => {
    const p = page
    let live = true
    const arrived = () => {
      if (live && pageRef.current === p) setArrivals((n) => n + 1)
    }
    void chartSourcesFor(s)
      .get(Date.now(), pollingRef.current)
      .then((r) => {
        p.sources = r
        arrived()
      })
    if (sync) {
      void sync.prepareGrid().then((a) => {
        p.prepared = a
        arrived()
      })
    } else p.prepared = null
    void readGridLines(s.storage).then((on) => {
      p.gridLines = on
      // the chart tools say what this page is built with
      if (live && pageRef.current === p) useGridStore.getState().setGridLines(on)
      arrived()
    })
    return () => {
      live = false
    }
  }, [page, s, sync])

  // The one rebuild an apply asks for: the epoch moved while this page was up. A failed page waits
  // for Reload, which makes its page under the epoch then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an epoch change starts a page
  useEffect(() => {
    if (pageRef.current.epoch === epoch || phaseRef.current === 'failed') return
    if (phaseRef.current === 'gone') return
    reload()
  }, [epoch])

  useEffect(() => {
    if (!active || !reloadInFront.current) return
    reload()
  })

  // The timeout counts while the chart is in front: a hidden page's requests wait for it. Each
  // page gets its own: a new page while the last was still loading starts it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page restarts the timeout
  useEffect(() => {
    if (phase !== 'loading' || !active) return
    const t = setTimeout(() => {
      log.warn('chart', `the chart was not ready in ${GRID_READY_TIMEOUT_MS / 1000} s`)
      fail.current('failed', TIMEOUT_COPY)
    }, GRID_READY_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [phase, active, page.n])

  useEffect(() => {
    if (loads === 0) return
    const t = setTimeout(() => setWaited(loads), SOURCE_WAIT_MS)
    return () => clearTimeout(t)
  }, [loads])

  // grid.init once every source is in, or the wait is over; then the calendars when they change.
  // Only to a page that has loaded, and only under the epoch it was made for.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `arrivals` is when a source came in
  useEffect(() => {
    if (!pageLoaded.current) return
    const p = pageRef.current
    // a new page for the epoch now is on its way: this one gets nothing
    if (p.epoch !== epochRef.current) return
    if (!sent.current.init) {
      const pending =
        p.sources === undefined || p.prepared === undefined || p.gridLines === undefined
      if (pending && waited !== loads) return
      const prepared = p.prepared ?? null
      // prepareGrid applied a newer copy itself: the page made for that epoch builds it
      if (prepared !== null && prepared.epoch !== p.epoch) return
      const grid = prepared?.grid ?? null
      const init: GridInit = {
        intervals: [...(p.sources?.intervals ?? chartIntervals(null, polling))],
        calendars: { ...(p.sources?.calendars ?? DEFAULT_CALENDARS) },
        polling,
        source: grid?.workspace ? 'web' : 'none',
        workspace: grid?.workspace ?? null,
        settings: grid?.settings ?? {},
        drawings: grid?.drawings ?? {},
        fallback: { ...FALLBACK_INST },
        setup: prepared?.setup ?? null,
        gridLines: p.gridLines ?? null,
      }
      push(GRID_TOPICS.init, init)
      // the web layout the Layout menu fills from, and goes back to
      useGridStore.getState().setWeb(webLayoutOf(init.workspace, init.fallback))
      // the pane menu's intervals: the web's favourites first, then the server's (task 9a)
      useGridStore.getState().setIntervals(init.intervals, grid?.favorites ?? [])
      sent.current = { init: true, calendars: JSON.stringify(init.calendars), visible: true }
      setInits((n) => n + 1)
    }
    const calendars = p.sources?.calendars
    if (calendars === undefined) return
    const json = JSON.stringify(calendars)
    if (sent.current.calendars === json) return
    sent.current.calendars = json
    push(GRID_TOPICS.calendars, { ...calendars })
  }, [loads, waited, arrivals, push])

  // The page is on while the chart is in front and the app in the foreground; back in front it
  // draws again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `inits` is a page that just got its init
  useEffect(() => {
    if (!sent.current.init || sent.current.visible === active) return
    sent.current.visible = active
    push(GRID_TOPICS.visible, active)
    if (active) push(GRID_TOPICS.redraw, null)
  }, [active, inits, push])

  // OpenAlgo reachable again: the panes it failed reload once, by themselves. A page that has not
  // had its init builds them fresh anyway; a hidden screen redraws on its way back to the front.
  const wasReachable = useRef(reachable)
  useEffect(() => {
    const was = wasReachable.current
    wasReachable.current = reachable
    if (was || !reachable || !sent.current.init || !activeRef.current) return
    const panes = Object.values(useGridStore.getState().panes)
    if (!panes.some((p) => p.status === 'error' || p.status === 'stale')) return
    log.info('chart', 'OpenAlgo is reachable again: reloading the panes in error')
    push(GRID_TOPICS.redraw, null satisfies GridRedraw)
  }, [reachable, push])

  // An app open with a layout the TV picked: back to the web's, when chart sync's open has not
  // built the page again by then. Either clock, as chart sync counts a long background.
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  useEffect(() => {
    let since: [number, number] | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        since ??= [performance.now(), Date.now()]
        return
      }
      if (next !== 'active' || since === null) return
      const mono = performance.now() - since[0]
      const wall = Date.now() - since[1]
      since = null
      if (!(wall < 0 || Math.max(mono, wall) >= LONG_BACKGROUND_MS)) return
      const p = pageRef.current
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        if (pageRef.current !== p || epochRef.current !== p.epoch) return
        if (phaseRef.current !== 'ready' || useGridStore.getState().tvLayout === 'web') return
        sync?.clearTvChange()
        reloadRef.current()
      }, LONG_RETURN_WAIT_MS)
    })
    return () => {
      sub.remove()
      if (timer !== null) clearTimeout(timer)
    }
  }, [sync])

  const post = useCallback(
    (c: GridCommand) => {
      if (sent.current.init) push(GRID_TOPICS.command, c)
    },
    [push],
  )
  const redraw = useCallback(
    (pane: string) => {
      if (sent.current.init) push(GRID_TOPICS.redraw, { pane } satisfies GridRedraw)
    },
    [push],
  )

  return {
    key: `${page.epoch}:${page.n}`,
    outbox: page.outbox,
    handlers: gateway.handlers,
    post,
    redraw,
    phase,
    message,
    reload,
    onGone,
  }
}
