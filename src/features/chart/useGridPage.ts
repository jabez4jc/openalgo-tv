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
// - A page not ready GRID_READY_TIMEOUT_MS after it was made (counted while in front), or one whose
//   first load failed, gives its message and Reload. A first load that failed while the chart was
//   hidden (its requests wait for the chart) loads again once the chart is back in front. Any
//   other page error is only logged.
// - A page whose renderer the OS killed (task 10) is built again at once, at most once every
//   GONE_RELOAD_MS; a second loss within that time gives GONE_COPY and Reload.
//
// The TV keeps its changes (task 10; rulings M2-R12, M2-R13; tvDesk.ts):
// - Each page is built from the TV's desk when there is one: the page's last snapshot kept in
//   memory for this epoch (a page built again after a lost renderer or Reload), else the desk this
//   profile keeps on the TV. Its init is `source: 'tv'` with the desk's workspace, and the web's
//   settings, drawings and setup still come with it; the layout picked is the Layout menu's again,
//   and chart sync is told the grid shows the TV's changes, made over the desk's base. Without a
//   desk the page is the web's setup (`source: 'web'`, or `none`), and chart sync is told so.
//   An app open (chart sync moving the epoch) builds the page again the same way, so it never
//   wipes the TV's changes; nothing puts a layout back on a return any more.
// - Each `snapshot` the page sends (SNAPSHOT_MS after a change of the pane menu, a picked symbol,
//   a layout or a fill) is the TV's change: kept in memory and written as this profile's desk with
//   the layout picked and the web setup the page was built from (`base`). `markTvChange` writes the
//   desk again with the layout picked now, once the page has sent a workspace.
// - Sync now (`syncNow`, also Settings' and the sync line's) lets the desk go. While
//   Sync now runs, the page made before it keeps nothing and tells chart sync of nothing (its
//   changes are only held), so a newer web setup is applied over it. The page is built again over
//   the web's setup by chart sync's epoch, or, when that does not move, once Sync now has run, if
//   chart sync has the web's charts for it. Where Sync now found no web setup to build from, the
//   desk stays (tvDesk.ts): the page stays as it is, says again that it shows the TV's changes and
//   keeps the ones it held (fix round 1, finding 2). Either way a page that stays keeps the TV's
//   changes again from then on (fix round 1, finding 1).
// - Web layout keeps the TV's chart choices (task 11b, owner's TV 2026-12-01: it used to drop them
//   as Sync now does). It asks the page for its snapshot now (at most SNAPSHOT_FLUSH_MS), puts the
//   web's arrangement over it with the TV's panes in it (layouts.ts webArrangement), keeps that as
//   the desk with its layout `web`, and builds the page again from it. Each snapshot carries the
//   panes a smaller layout hid (`hidden`), the desk keeps them, and the next page's init brings
//   them, so a larger layout shows them again after an app open too.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  type DeskBase,
  type GridPrepared,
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
import { type ChartSources, chartSourcesFor } from '~/market/chart/sources'
import { GONE_COPY, TIMEOUT_COPY } from './copy'
import { readGridLines } from './gridLines'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { webArrangement, webLayoutOf } from './layouts'
import {
  asEntry,
  createTvDesk,
  type DeskEntry,
  deleteTvDesk,
  deskWithoutExpired,
  readTvDesk,
  saveTvDesk,
  settleDeskReset,
  startDeskReset,
  syncNowFromWeb,
  useDeskResets,
} from './tvDesk'
import { useGridGateway } from './useGridGateway'

/** How long a loaded page waits for a source before it opens with that source's fallback. */
export const SOURCE_WAIT_MS = 3_000
/** How long a page has to say ready, counted while the chart is in front. */
export const GRID_READY_TIMEOUT_MS = 45_000
/** The one pane a grid opens on when the web has no workspace for it (Global Constraints). */
export const FALLBACK_INST: Inst = Object.freeze({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
/** A page whose renderer the OS killed is built again at once at most this often (task 10). */
export const GONE_RELOAD_MS = 60_000
/** The base of a page with no web setup from chart sync: nothing saved on the web. */
const NO_BASE: DeskBase = Object.freeze({ revision: 0, storeId: null, at: null })
/** How long Web layout waits for the page's snapshot before it goes on with the last one (task 11b). */
export const SNAPSHOT_FLUSH_MS = 1_000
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
  /**
   * The last desk reset it reflects: it keeps the desk while no other has started. One made while
   * Sync now runs, before chart sync applied anything, waits for that reset as the page it
   * replaced does; one made after an apply already shows the web's setup.
   */
  gen: number
  sources?: ChartSources
  prepared?: GridPrepared | null
  /** The TV's grid lines choice for this profile; null for none. */
  gridLines?: boolean | null
  /** The TV's desk it is built from; null for none (the web's setup). */
  desk?: DeskEntry | null
  /** Once its init went: the web setup the TV's changes on it are made over. */
  base?: DeskBase
  /** Its latest workspace from the TV (its desk, then each snapshot); null for none yet. */
  entry?: DeskEntry | null
  /** It shows the TV's changes: built from the desk, or changed on the TV since. */
  changed?: boolean
  /** Once its init went: the web's workspace on the TV's grid (projected), null for none. */
  web?: { [k: string]: JSONValue } | null
}
const newPage = (n: number, epoch: number): Page => {
  const r = useDeskResets.getState()
  return {
    n,
    epoch,
    outbox: createOutbox(),
    at: Date.now(),
    gen: r.started > r.settled && r.from === epoch ? r.settled : r.started,
  }
}

/** The page keeps the TV's desk, and tells chart sync of its changes: no reset began since. */
const keeps = (p: Page) => p.gen === useDeskResets.getState().started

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
  /** The page shows a change the TV made (a menu's, a pick's, a layout's): chart sync is told. */
  markTvChange(): void
  /** Sync now: the TV's desk goes, and the page is built again over the web's setup. */
  syncNow(): Promise<void>
  /**
   * The Layout menu's Web layout: the web's arrangement with the TV's chart choices in it, kept as
   * the desk, and the page built again from it (task 11b).
   */
  webLayout(): Promise<void>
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
  /** The page's last snapshot for its epoch, for a page built again in it (task 10). */
  const memDesk = useRef(createTvDesk())
  /** The page a reload is replacing, until the new one is on screen. */
  const replacing = useRef<Page | null>(null)
  /** When a page was last built again by itself after its renderer was lost. */
  const lastGoneReload = useRef(Number.NEGATIVE_INFINITY)
  /** Web layout waits for the page's next snapshot (task 11b). */
  const snapshotWaits = useRef<Array<() => void>>([])
  /** The sign-in this profile's desk belongs to. */
  const signIn = s.profile.get().auth?.signedInAt ?? 0
  const signInRef = useRef(signIn)
  signInRef.current = signIn

  const push = useCallback((topic: string, payload: JSONValue) => {
    pageRef.current.outbox.post({ kind: 'push', topic, payload })
  }, [])

  /**
   * The page's workspace with what the TV changed on it, kept: in memory for its epoch, and as
   * this profile's desk. A page a reset of the desk (Sync now, Web layout) has begun over only
   * holds it, for the desk it may keep after all.
   */
  const keepEntry = (p: Page, entry: DeskEntry) => {
    p.entry = entry
    if (!keeps(p)) return
    memDesk.current.keep(p.epoch, entry)
    void saveTvDesk(s.storage, signInRef.current, entry)
  }
  const keepEntryRef = useRef(keepEntry)
  keepEntryRef.current = keepEntry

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
      case 'snapshot': {
        // the grid as the TV changed it (task 10): the TV's change, kept
        const p = pageRef.current
        if (!sent.current.init) return
        p.changed = true
        if (keeps(p)) sync?.markTvChange(p.base)
        const layout = useGridStore.getState().tvLayout
        const hidden = e.hidden !== undefined && e.hidden.length > 0 ? { hidden: e.hidden } : {}
        keepEntry(p, { base: p.base ?? NO_BASE, workspace: e.workspace, layout, ...hidden })
        for (const done of snapshotWaits.current.splice(0)) done()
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
  const reloadRef = useRef<() => void>(() => {})
  // A lost renderer: built again at once, with the TV's changes (the snapshot kept for this epoch,
  // or the desk); a second loss within GONE_RELOAD_MS is the message and Reload.
  const onGone = useCallback(() => {
    const now = Date.now()
    if (now - lastGoneReload.current < GONE_RELOAD_MS) {
      fail.current('gone', GONE_COPY)
      return
    }
    lastGoneReload.current = now
    log.warn('chart', 'the chart was closed to free memory: built again')
    reloadRef.current()
  }, [])

  const reload = useCallback(() => {
    // this page is on its way out: nothing else asks to replace it again
    replacing.current = pageRef.current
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
  reloadRef.current = reload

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
    // The TV's desk first (task 10): the snapshot kept for this epoch, else this profile's on the
    // TV. Chart sync hears of it before it prepares the grid, so it holds a newer revision rather
    // than apply it over the TV's changes.
    const kept = asEntry(memDesk.current.take(p.epoch))
    void (kept !== null ? Promise.resolve(kept) : readTvDesk(s.storage, signInRef.current))
      .then((desk) => {
        // a future the TV kept that has expired since shows as its index, as the web's does
        p.desk = desk === null ? null : deskWithoutExpired(desk)
        if (desk !== null && keeps(p)) sync?.markTvChange(desk.base)
        arrived()
        return sync ? sync.prepareGrid() : null
      })
      .then((a) => {
        p.prepared = a
        arrived()
      })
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
        p.sources === undefined ||
        p.prepared === undefined ||
        p.gridLines === undefined ||
        p.desk === undefined
      if (pending && waited !== loads) return
      const prepared = p.prepared ?? null
      // prepareGrid applied a newer copy itself: the page made for that epoch builds it
      if (prepared !== null && prepared.epoch !== p.epoch) return
      const grid = prepared?.grid ?? null
      // the TV's changes when it keeps some, else the web's setup (task 10)
      const desk = p.desk ?? null
      const init: GridInit = {
        intervals: [...(p.sources?.intervals ?? chartIntervals(null, polling))],
        calendars: { ...(p.sources?.calendars ?? DEFAULT_CALENDARS) },
        polling,
        source: desk !== null ? 'tv' : grid?.workspace ? 'web' : 'none',
        workspace: desk?.workspace ?? grid?.workspace ?? null,
        settings: grid?.settings ?? {},
        drawings: grid?.drawings ?? {},
        fallback: { ...FALLBACK_INST },
        setup: prepared?.setup ?? null,
        gridLines: p.gridLines ?? null,
        // the panes the TV's desk keeps off screen, for a larger layout (task 11b)
        ...(desk?.hidden !== undefined && desk.hidden.length > 0 ? { hidden: desk.hidden } : {}),
      }
      p.base = desk?.base ?? prepared?.base ?? NO_BASE
      p.web = grid?.workspace ?? null
      p.entry = desk
      p.changed = desk !== null
      push(GRID_TOPICS.init, init)
      const store = useGridStore.getState()
      // the web layout the Layout menu fills from, and goes back to
      store.setWeb(webLayoutOf(grid?.workspace ?? null, init.fallback))
      // the pane menu's intervals: the web's favourites first, then the server's (task 9a)
      store.setIntervals(init.intervals, grid?.favorites ?? [])
      // chart sync hears what the grid shows: the TV's changes over the desk's base, or the web's
      if (desk !== null) {
        store.setTvLayout(desk.layout)
        if (keeps(p)) sync?.markTvChange(desk.base)
      } else sync?.clearTvChange()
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

  // Sync now or Web layout (tvDesk.ts): as one starts, the page on screen keeps no more of the
  // desk. Once it has run, for a page made before it (unless chart sync moved the epoch: its page
  // is on its way, or a failed one waits for Reload):
  // - the desk went: one that still shows the TV's changes (or has not had its init) is built
  //   again over the web's setup;
  // - otherwise the page stays and keeps the TV's changes again from now on (finding 1); where the
  //   desk was kept, it says again that it shows them, and keeps what it held meanwhile.
  useEffect(
    () =>
      useDeskResets.subscribe((now, before) => {
        if (now.started !== before.started) memDesk.current.drop()
        if (now.settled === before.settled) return
        const p = pageRef.current
        if (p.gen >= now.settled || replacing.current === p) return
        if (p.epoch !== (sync?.getState().epoch ?? epochRef.current)) return
        if (!now.kept && (p.changed === true || !sent.current.init)) {
          reloadRef.current()
          return
        }
        // another reset is on its way: the page waits for that one
        if (now.started !== now.settled) return
        p.gen = now.settled
        if (!now.kept || p.changed !== true) return
        sync?.markTvChange(p.base)
        const entry = p.entry
        if (entry !== null && entry !== undefined) {
          keepEntryRef.current(p, { ...entry, layout: useGridStore.getState().tvLayout })
        }
      }),
    [sync],
  )

  /** The page shows a change the TV made: chart sync is told, and the desk keeps the layout. */
  const markTvChange = useCallback(() => {
    const p = pageRef.current
    p.changed = true
    if (keeps(p)) sync?.markTvChange(p.base)
    const entry = p.entry
    if (entry === null || entry === undefined) return
    keepEntryRef.current(p, { ...entry, layout: useGridStore.getState().tvLayout })
  }, [sync])

  const syncNow = useCallback(() => syncNowFromWeb(sync, s.storage), [sync, s])

  /** The page's snapshot now: the next one it sends, or nothing new after SNAPSHOT_FLUSH_MS. */
  const freshSnapshot = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          snapshotWaits.current = snapshotWaits.current.filter((w) => w !== done)
          resolve()
        }, SNAPSHOT_FLUSH_MS)
        const done = () => {
          clearTimeout(t)
          resolve()
        }
        snapshotWaits.current.push(done)
        if (sent.current.init) push(GRID_TOPICS.command, { op: 'snapshot' } satisfies GridCommand)
      }),
    [push],
  )

  const webLayout = useCallback(async () => {
    const p = pageRef.current
    await freshSnapshot()
    // a new page (an app open, Sync now) has the grid now: it is built as that one asked
    if (pageRef.current !== p || replacing.current === p) return
    const entry = p.entry
    if (entry === null || entry === undefined || !keeps(p)) {
      // nothing of the TV's reached native (or Sync now is replacing it): the web's setup
      log.warn('chart', "Web layout had no snapshot of the TV's chart: the web's setup is shown")
      const n = startDeskReset()
      void deleteTvDesk(s.storage)
      sync?.clearTvChange()
      reload()
      settleDeskReset(n)
      return
    }
    // the web's arrangement, the TV's chart choices in it: still the TV's change (task 11b)
    const next = webArrangement(
      { workspace: entry.workspace, hidden: entry.hidden ?? [] },
      p.web ?? null,
    )
    const desk: DeskEntry = {
      base: entry.base,
      workspace: next.workspace as DeskEntry['workspace'],
      layout: 'web',
      ...(next.hidden.length > 0
        ? { hidden: next.hidden as NonNullable<DeskEntry['hidden']> }
        : {}),
    }
    p.changed = true
    keepEntryRef.current(p, desk)
    sync?.markTvChange(p.base)
    reload()
  }, [freshSnapshot, sync, s, reload])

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
    markTvChange,
    syncNow,
    webLayout,
  }
}
