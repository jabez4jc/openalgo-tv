// The grid page once mounted (TV design 6.1, 7): the grid is built on `grid.init`, then follows
// native's pushes. All panes share one bar cache over one history feed, and one emulated socket
// (liveSocket.ts) whose subscriptions they share by count; each pane builds and repairs its live
// candles as OpenAlgo web's /trading does (liveCandles.ts), and its live subscription can be
// switched off. The page holds no token, no server address and no real socket, it saves nothing,
// and it places nothing.
//
// On `grid.init`:
// 1. the trader's OpenScript studies register (custom JavaScript is off on the TV);
// 2. the web's workspace is filtered per pane (setup.ts) and the grid is built, on the fallback
//    pane when there is no workspace, else empty and then given the workspace (with a retry
//    without what it refuses), each pane's flat settings, and each pane's drawings for its other
//    instruments;
// 3. ready, once every pane's first load has settled, its candles are painted, and the policy is
//    seen to be in force: every pane's state, what was left out with its pane, and the catalog.
//
// Then native drives it (task 7): `active` when the active pane changes; `layout` (each visible
// cell's rectangle, for native's focus overlays) after the grid's own layout events, a resize
// and ready; and `pane` for each pane a layout change made or a fill changed. A pane not shown
// (another one maximized, or the chart screen off) gives up its live subscription and its polls;
// shown again it reseeds its candle builder and refreshes once, as the web's page coming back.
//
// Live candles and their repair (OpenAlgo web's /trading, replicated; liveCandles.ts): each shown
// pane polls its tail every 30 s, repairs 2.5 s after each bar closes and at once after a gap, and
// refreshes at once when the page's socket opens or native's feed is live again (FEED_OPEN), in
// session or not, as the web does: a tick outside the session has no bucket, so no pre-open candle
// forms and a tail read always reaches the last session's candles (task 7b's cause). Where the web
// leans on its browser tab, the TV takes the closest thing it has:
// - The tab hidden and shown again (visibilitychange, terminal.ts:1581-1585, 8066) is native's
//   `grid.visible`: the chart screen behind another one or the app in the background
//   (useScreenActive), which is also where Android TV's sleep takes it. Back from sleep each shown
//   pane refreshes once; native's feed coming back live then sends FEED_OPEN, a refresh at once
//   with the builder reseeded; and the first tick that skips a bucket repairs the gap at once.
//   Each widget still follows the WebView's own document too (widget.ts: a visibilitychange shows
//   its data owner), which can show again before native does: each pane's candles let that show
//   the data owner only while the pane is shown (liveCandles.ts), so Settings on top of the chart
//   or a pane behind a maximized one stays off. Nothing stops the event, so each widget's saves on
//   hiding and its bottom bar's clock hear it as they would.
// - The web's socket closing and opening again (terminal.ts:8104-8118) is native's feed: the
//   page's socket stays open across native's reconnects, and FEED_OPEN (wsEmulation.ts) is the
//   web's 'open'.
// - The web's 4 s quote polling while its socket is down (startLtpFallback, terminal.ts:6578-6626,
//   8107) is native's: while its feed is not live, native polls each of the page's symbols every
//   2 s at home and 5 s over a tunnel (polling.ts POLL_RATES) and relays the quotes to the page
//   (useGridGateway.ts, whenPolling 'relay'), each stamped with the time native took it, as the web
//   stamps a polled quote on receipt (terminal.ts:6612): a quote delivered late keeps its bucket.
// A pane's problem reaches native as its `pane` event, once per change and never once per poll:
// `error` (no candles, its load failed) or `stale` (its candles kept, a refresh failed in session,
// or after the close before a refresh brought that session's last candles), with the reason. A
// refresh that came back empty while the market is closed, or before a bar of the session has
// closed in its window, is nothing new, and so is one that failed while the market is closed once a
// refresh after the close answered: the pane polls on and repairs itself when history answers
// again (the owner's server ends its broker session at 03:00 IST). The page still looks at each
// pane's session a little after each open and close, for its countdown (task 11a). The widget's
// own toasts and status rows are hidden (GridDom.tsx): their buttons sit in the WebView, where the
// remote never goes.
//
// The remote inside a pane and the chart tools (task 8): pan, zoom and fit move one pane's window
// (navigate.ts), and an older page asked for that way that fails is that pane's `error`. Grid lines
// are the TV's for every pane when native has a choice: the grid is built with them, they are put
// over the web's workspace and settings before the first frame, and each pane a layout makes gets
// them too. Without a choice the web's setting is the page's: lines when any pane shows some once
// the web's workspace and settings are on, and ready says it, as the chart tools' Grid lines does.
// Each pane keeps its own lines while they agree with it; one that does not (a pane with none
// beside panes with some, as a desk 0.1.0's Layout made has) takes it, and so does each pane a
// layout makes or brings back (0.1.1, from the owner's TV: those took the library's lines, on,
// while Grid lines said Off). So the label and every pane agree, and a snapshot keeps it.
//
// The pane menu (task 9a): a symbol, interval, chart type, study or study setting the remote
// changed is said at once as that pane's `pane` event (loading again for a new symbol or
// interval), with each study's settings the TV can change (catalog.ts). SNAPSHOT_MS after the
// last such change the grid's workspace follows as a `snapshot`, when its JSON is at most
// MAX_SNAPSHOT_CHARS (task 10 keeps it on the TV); a larger one is not sent. A layout the TV
// picked and the panes it filled are such changes too (task 10, ruling M2-R13).
//
// The bar countdown (task 11a): a pane's countdown to its bar's close, where the web turned it on,
// shows only while its market is in session (countdown.ts): the page switches it off when it puts a
// closed pane's polls right, and on again in session; a snapshot keeps the web's countdown on.
//
// A layout pick keeps the TV's chart choices (task 11b, owner's TV 2026-12-01): the panes a smaller
// layout drops are kept off screen (`hidden`, at most MAX_GRID_PANES, the latest to go first) and a
// larger layout brings them back (commands.ts). They go with each snapshot, so the TV's desk keeps
// them, and come back with `grid.init` (filtered as the workspace is: what this TV cannot run is
// left out, and each links with no other pane). The `layout` event after a TV layout comes once the
// panes it made are said, and names the ones native is to fill. Native's `snapshot` command sends
// the snapshot at once.
//
// Each pane's read-outs at its cell's size (task 9c, from the owner's TV): a study's own pane keeps
// at least 64 px of plot while the price pane keeps half (paneFit.ts), and the info line drops whole
// items from its least useful end rather than cut a number (statusFit.ts). Both are the page's own
// acts on what it shows: the snapshot carries the web's pane weights and folds.
import { type DataFeed, registeredIndicators } from 'openalgo-charts'
import { type ChartGrid, type ChartGridCell, createChartGrid } from 'openalgo-charts/widget'
import {
  type CalendarSpecJson,
  type CellRect,
  type ChartSetupInit,
  type DomEvent,
  GRID_TOPICS,
  type GridInit,
  type GridReady,
  type JSONValue,
  MAX_GRID_PANES,
  MAX_SNAPSHOT_CHARS,
  type PaneDropped,
} from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { probeCsp } from '~/dom/web/csp'
import { createBridgedSocketFactory } from '~/dom/web/socket'
import type { SessionCalendars } from './calendars'
import { catalog, type PaneStatus, paneInfo } from './catalog'
import { type CommandPage, isGridCommand, runCommand } from './commands'
import { createCountdowns, keepCountdowns } from './countdown'
import { createChartFeeds } from './feeds'
import { gridOptions } from './gridOptions'
import { attachLiveCandles, type LiveCandles } from './liveCandles'
import { createLiveSocket, type LiveSocket } from './liveSocket'
import { createNavigator } from './navigate'
import { createFacts, registerScripts } from './openscript'
import { createPaneFeeds, type PaneFeeds } from './paneFeeds'
import { createPaneFitter, keepWebPanes } from './paneFit'
import {
  completedBarIn,
  nextLookMs,
  SESSION_SETTLE_MS,
  type SessionNow,
  sessionNow,
  sessionRanBetween,
} from './sessions'
import {
  applyPaneSettings,
  applyWithRetry,
  filterWorkspace,
  NOTHING_REGISTERED,
  type Registration,
} from './setup'
import { createLineFitter } from './statusFit'
import { chartTheme } from './theme'
import { createViewKeeper } from './viewport'

type Scheme = 'dark' | 'light'

/** The bridge's cap on an event message (MAX_MESSAGE in dom/bridge/schemas.ts, native only). */
export const MAX_MESSAGE = 500
/** The most dropped studies `ready` carries (dom/bridge/schemas.ts). */
const DROPPED_MAX = 256
/** How long after the pane menu's last change the grid's snapshot goes (Global Constraints). */
export const SNAPSHOT_MS = 2_000
const ignore = () => {}

export const messageOf = (x: unknown): string =>
  (x instanceof Error ? x.message : String(x)).slice(0, MAX_MESSAGE)

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** A chart sync setup as the page reads it (design 11.4); anything else is no setup. */
function isSetup(x: unknown): x is ChartSetupInit {
  return (
    isObj(x) &&
    Number.isInteger(x.epoch) &&
    isObj(x.customIds) &&
    isObj(x.modules) &&
    Array.isArray(x.modules.openscript)
  )
}

/** The fields of grid.init the page reads before it builds anything. */
function isGridInit(x: unknown): x is GridInit {
  return (
    isObj(x) &&
    Array.isArray(x.intervals) &&
    x.intervals.every((c) => typeof c === 'string') &&
    isObj(x.calendars) &&
    (x.workspace === null || isObj(x.workspace)) &&
    isObj(x.settings) &&
    isObj(x.drawings) &&
    isObj(x.fallback) &&
    typeof x.fallback.symbol === 'string' &&
    typeof x.fallback.exchange === 'string'
  )
}

/** A place or size in whole CSS pixels, never below 0 (the bridge's schema). */
const px = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0)

/** A cell's rectangle on the page, in its CSS pixels. */
function rectOf(cell: ChartGridCell): CellRect {
  const r = cell.element.getBoundingClientRect()
  return { id: cell.id, x: px(r.left), y: px(r.top), w: px(r.width), h: px(r.height) }
}

/** The library's words for a pane that failed without saying why. */
const NO_REASON = 'The chart could not load this instrument.'

/** Two frames: the first paints the candles, the second runs after that paint. */
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

/** The TV's grid lines on these panes: both axes, shown or hidden. */
function applyGridLines(cells: readonly ChartGridCell[], on: boolean) {
  for (const cell of cells) {
    try {
      cell.widget.chart.setGridOptions({ vertLines: on, horzLines: on })
    } catch {
      // a chart the grid is taking down keeps what it had
    }
  }
}

/** The pane shows grid lines, on either axis. */
function showsLines(cell: ChartGridCell): boolean {
  const o = cell.widget.chart.gridOptions()
  return o.vertLines || o.horzLines
}

/** Some pane shows grid lines, on either axis. */
function gridLinesShow(grid: ChartGrid): boolean {
  return grid.cells().some(showsLines)
}

/**
 * The page's lines with no TV choice (0.1.1): a pane that shows lines while `on` says none, or none
 * while `on` says some, takes `on`; one that agrees keeps its own (the web's horizontal ones only).
 */
function agreeGridLines(cells: readonly ChartGridCell[], on: boolean) {
  applyGridLines(
    cells.filter((cell) => showsLines(cell) !== on),
    on,
  )
}

/** Each pane's drawings for its other instruments, shown when the pane moves there. */
function setOtherDrawings(grid: ChartGrid, drawings: GridInit['drawings']) {
  for (const cell of grid.cells()) {
    const docs = drawings[cell.id]
    if (!Array.isArray(docs)) continue
    for (const d of docs) {
      try {
        cell.widget.instrumentDrawings?.setDocument(
          { symbol: d.symbol, exchange: d.exchange },
          d.doc,
        )
      } catch {
        // a document the library cannot read leaves that instrument without drawings
      }
    }
  }
}

/**
 * The panes kept off screen, each with an id of its own (task 11b fix round 1, finding 1). The grid
 * names a layout's new cells "p<n>" past the ids on screen only, and a pane brought back takes the
 * new cell's id, so a cell can take the id of a pane still kept: that pane (or one whose id an
 * earlier kept pane has, as a desk kept before this may) takes the first "p<n>" no pane has.
 */
function idsApart(
  hidden: ReadonlyArray<{ [k: string]: JSONValue }>,
  onScreen: readonly string[],
): Array<{ [k: string]: JSONValue }> {
  const seen = new Set(onScreen)
  const taken = new Set([...onScreen, ...hidden.map((p) => String(p.id))])
  return hidden.map((pane) => {
    let id = String(pane.id)
    if (seen.has(id)) {
      let n = 0
      while (taken.has(`p${n}`)) n++
      id = `p${n}`
      taken.add(id)
    }
    seen.add(id)
    return id === pane.id ? pane : { ...pane, id }
  })
}

/**
 * The panes the TV's desk kept off screen (task 11b), as this page can bring them back: filtered as
 * the workspace is (a study this TV cannot run, an interval the server no longer offers, a chart
 * type it lacks), each in no link group, at most MAX_GRID_PANES; none for anything else.
 */
function keptOffScreen(
  panes: unknown,
  setup: ChartSetupInit | null,
  reg: Registration,
  intervals: readonly string[],
): Array<{ [k: string]: JSONValue }> {
  if (!Array.isArray(panes)) return []
  const valid = panes
    .filter(
      (p): p is Record<string, unknown> =>
        isObj(p) &&
        typeof p.id === 'string' &&
        typeof p.symbol === 'string' &&
        typeof p.exchange === 'string' &&
        isObj(p.chart),
    )
    .slice(0, MAX_GRID_PANES)
  const filtered = filterWorkspace({ panes: valid, sync: {} }, setup, reg, intervals).workspace
  const out = Array.isArray(filtered?.panes) ? filtered.panes : []
  return out.flatMap((p) => {
    if (!isObj(p)) return []
    const { linkGroup: _none, ...pane } = p
    return [pane as { [k: string]: JSONValue }]
  })
}

export type GridPage = { setScheme(scheme: Scheme): void; dispose(): void }

export function openGridPage(
  client: DomClient,
  root: HTMLElement,
  scheme: () => Scheme,
  send: (e: DomEvent) => void,
): GridPage {
  let started = false
  let disposed = false
  let grid: ChartGrid | null = null
  // The page's one socket, every pane's live candles on it.
  let socket: LiveSocket | null = null
  let feeds: PaneFeeds | null = null
  let calendars: SessionCalendars | null = null
  // A calendars push that comes before the grid exists, for the grid to open with.
  let pendingCalendars: Record<string, CalendarSpecJson> | null = null
  // The chart screen is showing: while it is not, every pane is off.
  let visible = true
  // Each pane's live candles, by pane id.
  const liveCandles = new Map<string, LiveCandles>()
  // The page looks at its panes' sessions again (sessions.ts nextLookMs).
  let lookTimer: ReturnType<typeof setTimeout> | null = null
  let ready = false
  // Each pane's load, by pane id, and the listener on each pane's chart.
  const statuses = new Map<string, PaneStatus>()
  // Each pane's last load or refresh that answered: when (epoch ms) and for which load.
  const answered = new Map<string, { at: number; request: unknown }>()
  const cellOffs = new Map<string, () => void>()
  // Each pane's first load, until it settles: a pane the grid drops first settles it too.
  const firstSettled = new Map<string, () => void>()
  // The grid's own listeners.
  const gridOffs: Array<() => void> = []
  // The page's live panes put right once the listeners on what happened now have run.
  let liveTimer: ReturnType<typeof setTimeout> | null = null
  // The first load could not be built: the one error that ends the page (a window error does not).
  const fail = (e: unknown) =>
    send({ v: 1, kind: 'event', name: 'error', message: messageOf(e), load: true })
  // The grid lines the page shows (0.1.1): the TV's choice for every pane, from grid.init or the
  // chart tools (`chosen`), else the web's as the page found them once its workspace and settings
  // were on (some pane shows them). Ready says it, and every pane agrees with it.
  let lines = true
  let chosen = false
  /** The page's lines on these panes: the TV's choice on both axes, else the web's where not so. */
  const putLines = (cells: readonly ChartGridCell[]) =>
    chosen ? applyGridLines(cells, lines) : agreeGridLines(cells, lines)
  // The snapshot due after the pane menu's last change.
  let snapshotTimer: ReturnType<typeof setTimeout> | null = null
  // The panes a smaller layout took off the grid, kept to come back, the next first (task 11b),
  // each with an id no cell on screen and no other kept pane has (`keepApart`).
  let hidden: Array<{ [k: string]: JSONValue }> = []
  /** The kept panes' ids apart from the cells' once a layout or a workspace made cells. */
  const keepApart = (g: ChartGrid) => {
    hidden = idsApart(
      hidden,
      g.cells().map((cell) => cell.id),
    )
  }
  // A TV layout is laid out: the `layout` event waits for the panes it made (task 11b).
  let holding = 0
  let layoutDue = false
  // The panes the last TV layout made that wait for native's fill, for its `layout` event.
  let toFill: string[] | null = null
  // The panes' countdowns, off while their market is closed (task 11a).
  const countdowns = createCountdowns()
  // Each cell's study panes and info line, fitted to its size (task 9c).
  const paneFit = createPaneFitter()
  const lineFit = createLineFitter()
  /** The cells' panes and info lines fitted now, and followed from now on. */
  function fitCells(cells: readonly ChartGridCell[]) {
    for (const cell of cells) {
      const w = cell.widget
      if (w.isDestroyed) continue
      paneFit.watch(w)
      paneFit.fit(w)
      const line = w.root.querySelector<HTMLElement>(':scope > .oac-statusline')
      if (line !== null) lineFit.watch(line)
    }
  }
  // The remote inside a pane. An older page that failed is said once, as that pane's error: the
  // widget's own line for it is hidden with its other status rows.
  const nav = createNavigator({
    olderFailed(pane, reason) {
      const cell = grid?.cells().find((c) => c.id === pane)
      const name = cell ? `${cell.widget.symbol()} ${cell.widget.interval()}` : pane
      const why = reason.replace(/^openalgo-charts:\s*/, '')
      send({
        v: 1,
        kind: 'event',
        name: 'error',
        message: messageOf(`Could not load older history for ${name}: ${why}`),
        pane,
      })
    },
  })

  const statusOf = (cell: ChartGridCell): PaneStatus =>
    statuses.get(cell.id) ?? { status: 'loading' }

  /** The pane's market at `nowMs`, by the calendars in force. */
  const sessionOf = (cell: ChartGridCell, nowMs: number): SessionNow =>
    sessionNow(
      calendars,
      { symbol: cell.widget.symbol(), exchange: cell.widget.exchange() },
      nowMs / 1000,
    )

  /**
   * Each pane shown while the screen shows and no other pane is maximized. A shown pane is live
   * and its controller visible: the web's tab in front (terminal.ts:1581-1585), polling every 30 s
   * and repairing after a bar closes or a gap, whatever its session (the TV's one-time session gate,
   * task 7b, is gone with its cause: no candle forms outside the session now). A pane not shown
   * lets its subscription go and its polls and repairs stop (design 6.3); shown again it reseeds
   * and refreshes once (liveCandles.ts). Its countdown to the bar's close follows its session
   * (task 11a).
   */
  function applyLive() {
    const g = grid
    if (g === null || g.isDestroyed) return
    const maxed = g.maximized()
    const nowMs = Date.now()
    const changes: Array<number | null> = []
    for (const cell of g.cells()) {
      const shown = visible && (maxed === null || maxed === cell.id)
      const session = sessionOf(cell, nowMs)
      changes.push(session.changesAt)
      if (!cell.widget.isDestroyed) countdowns.follow(cell.widget.chart, session.open)
      const candles = liveCandles.get(cell.id)
      candles?.setLive(shown)
      candles?.setVisible(shown)
    }
    lookAgain(changes, nowMs)
  }

  /**
   * The sessions' next change, a little after it: the panes' countdowns are put right then. Only
   * while the screen shows: hidden (another screen in front, the app in the background) nothing
   * waits, and grid.visible true looks again at once.
   */
  function lookAgain(changes: ReadonlyArray<number | null>, nowMs: number) {
    if (lookTimer !== null) clearTimeout(lookTimer)
    lookTimer = null
    if (disposed || !visible) return
    lookTimer = setTimeout(
      () => {
        lookTimer = null
        applyLive()
      },
      nextLookMs(changes, nowMs),
    )
  }

  /** applyLive in a task of its own: after the listeners still to run on what happened now. */
  function applyLiveSoon() {
    if (liveTimer !== null) return
    liveTimer = setTimeout(() => {
      liveTimer = null
      applyLive()
    }, 0)
  }

  /**
   * A pane's status from its chart's data event. A failure that left the pane its candles is
   * stale. One that came back empty while its market is closed, or with no session bar closed in
   * its window yet (the first bar of the day, from a broker whose history holds closed candles
   * only), is nothing new (the library reports any empty refresh while it holds bars,
   * data-controller.ts:317), so the pane is ready. So is any failure while its market is closed
   * once this load had an answer after the session closed (SESSION_SETTLE_MS after, when history
   * has its last bar): the pane holds that session's candles, and it polls on, as the web's tab
   * does, until history answers again. A failure after the close with no such answer yet may miss
   * the session's last candles, and is stale.
   */
  function statusFrom(cell: ChartGridCell, e: { bars: number; error?: string }): PaneStatus {
    if (e.error === undefined && !('error' in e)) return { status: e.bars > 0 ? 'ready' : 'empty' }
    const message = e.error ?? NO_REASON
    const state = cell.widget.dataController?.getState()
    if (state?.status !== 'stale') return { status: 'error', message }
    const nowMs = Date.now()
    const closed = !sessionOf(cell, nowMs).open
    const empty = feeds?.emptyReply(cell.id) ?? null
    if (empty !== null && (closed || !completedBarIn(calendars, empty, nowMs / 1000))) {
      return { status: 'ready' }
    }
    const last = answered.get(cell.id)
    if (closed && last !== undefined && last.request === state.request) {
      const inst = { symbol: cell.widget.symbol(), exchange: cell.widget.exchange() }
      const since = (last.at - SESSION_SETTLE_MS) / 1000
      if (!sessionRanBetween(calendars, inst, since, nowMs / 1000)) return { status: 'ready' }
    }
    return { status: 'stale', message }
  }

  const openView = createViewKeeper()

  /**
   * A pane's live candles on the page's socket, built and repaired as OpenAlgo web's /trading does,
   * bucketing by its exchange's calendar in force.
   */
  function attachCandles(cell: ChartGridCell): (() => void) | null {
    const controller = cell.widget.dataController
    const cal = calendars
    if (socket === null || cal === null || controller === null) return null
    const candles = attachLiveCandles(controller, {
      socket,
      calendar: (inst) => cal.calendarOf(inst),
    })
    liveCandles.set(cell.id, candles)
    return () => {
      candles.dispose()
      if (liveCandles.get(cell.id) === candles) liveCandles.delete(cell.id)
    }
  }

  /**
   * A pane's loads, from its chart's data events: settled once its first load has (ready, empty
   * or in error with its message). After ready, a pane whose status changed says so: once per
   * change, so a failure every poll is said once. Each load puts the pane's countdown right for
   * the instrument it shows now. Its live candles are attached with it, and go with it.
   */
  function watch(cell: ChartGridCell): Promise<void> {
    cellOffs.get(cell.id)?.()
    const candlesOff = attachCandles(cell)
    return new Promise<void>((resolve) => {
      firstSettled.set(cell.id, resolve)
      const off = cell.widget.on('data', (e) => {
        // The web's first view, once for each symbol and interval the pane opens on.
        if (e.bars > 0 && e.error === undefined) {
          openView(cell.widget.chart, `${e.symbol}|${e.interval}`)
          const request = cell.widget.dataController?.getState().request
          answered.set(cell.id, { at: Date.now(), request })
        }
        const next = statusFrom(cell, e)
        const was = statuses.get(cell.id)
        statuses.set(cell.id, next)
        resolve()
        firstSettled.delete(cell.id)
        if (ready && (was?.status !== next.status || was.message !== next.message)) {
          send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, next) })
        }
        applyLiveSoon()
      })
      cellOffs.set(cell.id, () => {
        off()
        candlesOff?.()
      })
    })
  }

  /** Every pane's first load, settled. */
  function firstLoads(g: ChartGrid): Promise<void> {
    return Promise.all(g.cells().map(watch)).then(ignore)
  }

  /**
   * What a layout change dropped: its listener and live candles, its load and its feed. A first
   * load it never finished counts as settled, so ready still comes for the panes left.
   */
  function forgetDropped(g: ChartGrid) {
    const ids = new Set(g.cells().map((cell) => cell.id))
    for (const [id, off] of cellOffs) {
      if (ids.has(id)) continue
      off()
      cellOffs.delete(id)
      firstSettled.get(id)?.()
      firstSettled.delete(id)
      statuses.delete(id)
      answered.delete(id)
      feeds?.forget(id)
    }
  }

  /**
   * The cells native's overlays sit on: every one, or the maximized one alone. Held while a TV
   * layout is laid out, and then sent once, naming the panes it made for native to fill.
   */
  function sendLayout() {
    if (holding > 0) {
      layoutDue = true
      return
    }
    const g = grid
    if (g === null || g.isDestroyed || disposed) return
    const maxed = g.maximized()
    const fill = toFill
    toFill = null
    send({
      v: 1,
      kind: 'event',
      name: 'layout',
      cells: g
        .cells()
        .filter((cell) => maxed === null || cell.id === maxed)
        .map(rectOf),
      maximized: maxed,
      viewport: { w: px(window.innerWidth), h: px(window.innerHeight) },
      ...(fill === null ? {} : { fill }),
    })
  }
  const onResize = () => sendLayout()
  window.addEventListener('resize', onResize)

  /**
   * The grid's workspace now, as the TV keeps it: plain JSON, with the web's countdown where the
   * page has it off while a market is closed (task 11a). Null when there is none to read.
   */
  function workspaceNow(): { [k: string]: JSONValue } | null {
    const g = grid
    if (g === null || g.isDestroyed || disposed) return null
    let workspace: { [k: string]: JSONValue }
    try {
      workspace = JSON.parse(JSON.stringify(g.getWorkspace())) as { [k: string]: JSONValue }
    } catch {
      return null
    }
    const off = g
      .cells()
      .filter((cell) => !cell.widget.isDestroyed && countdowns.hidden(cell.widget.chart))
      .map((cell) => cell.id)
    keepCountdowns(workspace, new Set(off))
    keepWebPanes(
      workspace,
      new Map(
        g
          .cells()
          .filter((cell) => !cell.widget.isDestroyed)
          .map((cell) => [cell.id, paneFit.webPanes(cell.widget.chart)]),
      ),
    )
    return workspace
  }

  /**
   * The grid's snapshot: its workspace and the panes kept off screen, sent when their JSON is at
   * most MAX_SNAPSHOT_CHARS, else not at all.
   */
  function snapshot() {
    if (snapshotTimer !== null) clearTimeout(snapshotTimer)
    snapshotTimer = null
    const workspace = workspaceNow()
    if (workspace === null) return
    const kept = hidden.length > 0 ? { hidden: [...hidden] } : {}
    if (JSON.stringify({ workspace, ...kept }).length > MAX_SNAPSHOT_CHARS) return
    send({ v: 1, kind: 'event', name: 'snapshot', workspace, ...kept })
  }

  /** The snapshot, SNAPSHOT_MS after the pane menu's last change. */
  function snapshotSoon() {
    if (snapshotTimer !== null) clearTimeout(snapshotTimer)
    snapshotTimer = setTimeout(snapshot, SNAPSHOT_MS)
  }

  /** Native's side of a command: the panes a layout made or a fill changed, as they load now. */
  const commandPage: CommandPage = {
    grid: () => grid,
    stillActive: (id) => send({ v: 1, kind: 'event', name: 'active', id }),
    made(cells, fill) {
      // the cells the layout made may have taken the ids of panes still kept off screen
      if (grid !== null && !grid.isDestroyed) keepApart(grid)
      // the lines the page shows, on a new cell and on one brought back with its own (0.1.1)
      putLines(cells)
      fitCells(cells)
      for (const cell of cells) {
        statuses.set(cell.id, { status: 'loading' })
        void watch(cell)
        send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, statusOf(cell)) })
      }
      toFill = [...fill]
      // the layout it changed says so, even when nothing else moved it (no event is due)
      layoutDue = true
      applyLiveSoon()
      snapshotSoon()
    },
    paneStates() {
      const panes = workspaceNow()?.panes
      const out = new Map<string, { [k: string]: JSONValue }>()
      if (!Array.isArray(panes)) return out
      for (const p of panes) {
        if (isObj(p) && typeof p.id === 'string') out.set(p.id, p as { [k: string]: JSONValue })
      }
      return out
    },
    hide(panes) {
      const off = panes.map(({ linkGroup: _none, ...pane }) => pane as { [k: string]: JSONValue })
      hidden = [...off, ...hidden].slice(0, MAX_GRID_PANES)
    },
    unhide: () => hidden.shift(),
    hold(fn) {
      holding += 1
      try {
        return fn()
      } finally {
        holding -= 1
        if (holding === 0 && layoutDue) {
          layoutDue = false
          sendLayout()
        }
      }
    },
    snapshotNow: snapshot,
    filled(cells) {
      for (const cell of cells) {
        statuses.set(cell.id, { status: 'loading' })
        send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, statusOf(cell)) })
      }
      applyLiveSoon()
      if (cells.length > 0) snapshotSoon()
    },
    nav,
    setGridLines(on) {
      lines = on
      chosen = true
      if (grid !== null && !grid.isDestroyed) applyGridLines(grid.cells(), on)
    },
    changed(cells, loads) {
      for (const cell of cells) {
        if (loads) statuses.set(cell.id, { status: 'loading' })
        send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, statusOf(cell)) })
      }
      if (loads) applyLiveSoon()
      snapshotSoon()
    },
  }

  /** The trader's OpenScript studies; custom JavaScript indicators never run on the TV. */
  async function register(setup: ChartSetupInit | null): Promise<Registration> {
    if (setup === null) return NOTHING_REGISTERED
    const scripts = await registerScripts(client, setup.modules.openscript, createFacts(client))
    return { customJs: 'off', scripts }
  }

  async function build(init: GridInit) {
    // a setup the page cannot read is none: the grid builds as without chart sync
    const setup = isSetup(init.setup) ? init.setup : null
    const reg = await register(setup).catch(() => NOTHING_REGISTERED)
    if (disposed) return
    const shared = createChartFeeds(client)
    // One socket for every pane, as the web's one (terminal.ts:8101-8103).
    socket = createLiveSocket(createBridgedSocketFactory(client))
    const paneFeeds = createPaneFeeds(shared.cached)
    feeds = paneFeeds
    const feed = (c: { id: string }): DataFeed => paneFeeds.forPane(c.id)
    // a grid lines choice the page cannot read is none: the web's lines are the page's
    const choice = typeof init.gridLines === 'boolean' ? init.gridLines : null
    const options = gridOptions({ ...init, gridLines: choice }, { scheme: scheme(), feed })
    calendars = options.sessionCalendar
    if (pendingCalendars) calendars.replace(pendingCalendars)
    const filtered = filterWorkspace(init.workspace, setup, reg, options.intervals ?? [])
    hidden = keptOffScreen(init.hidden, setup, reg, options.intervals ?? [])
    // What was left out of the web's layout, once that layout is the one on screen.
    const dropped: PaneDropped[] = []
    // The panes whose web chart settings the library refused a field of.
    let settingsRefused: string[] = []
    // With a workspace, the grid starts with no instrument, so nothing loads before it lands.
    const g = createChartGrid(
      root,
      filtered.workspace === null ? options : { ...options, symbol: undefined },
    )
    grid = g
    gridOffs.push(
      g.on('active', ({ id }) => {
        send({ v: 1, kind: 'event', name: 'active', id })
        // Another pane maximized in place of the one that was: the grid shows the active pane
        // alone and says only that the active pane changed.
        if (g.maximized() !== null) {
          applyLive()
          sendLayout()
        }
      }),
      // A maximize, a restore, a layout or the web's workspace: which panes run, and where the
      // cells are now. The panes a layout dropped go with it.
      g.on('layout', () => {
        forgetDropped(g)
        fitCells(g.cells())
        applyLive()
        sendLayout()
      }),
    )
    if (filtered.workspace !== null) {
      const custom = (id: string) =>
        (setup !== null && Object.hasOwn(setup.customIds, id)) || id.startsWith('openscript:')
      const applied = applyWithRetry(g, filtered.workspace, custom)
      if (applied.applied) {
        dropped.push(...filtered.dropped, ...applied.dropped)
        settingsRefused = applyPaneSettings(g, init.settings)
        setOtherDrawings(g, init.drawings)
      } else {
        // the web's layout cannot be shown at all: the fallback pane, and why (and nothing of
        // that layout reported as left out of it)
        g.active().widget.setSymbol(init.fallback.symbol, init.fallback.exchange)
        send({
          v: 1,
          kind: 'event',
          name: 'error',
          message: messageOf(`The OpenAlgo web layout could not be shown: ${applied.reason}`),
        })
      }
    }
    // the panes the desk kept off screen apart from the cells the workspace made
    keepApart(g)
    // The TV's grid lines over the web's workspace and settings, before any frame paints them;
    // without a choice, the web's lines as they are now are the ones the page shows, and a pane
    // that disagrees with them takes them (0.1.1).
    chosen = choice !== null
    lines = choice ?? gridLinesShow(g)
    putLines(g.cells())
    fitCells(g.cells())
    // each pane's live candles attach with its first load, before the page puts them on or off
    const loads = firstLoads(g)
    applyLive()
    await loads
    await twoFrames()
    const csp = disposed ? null : await probeCsp(window)
    if (csp === null || disposed) return
    const info: GridReady = {
      panes: g.cells().map((cell) => paneInfo(cell, statusOf(cell))),
      active: g.active().id,
      csp,
      indicators: registeredIndicators().length,
      dropped: dropped.slice(0, DROPPED_MAX),
      ...(settingsRefused.length > 0 ? { settingsRefused } : {}),
      ...(setup === null ? {} : { customJs: reg.customJs }),
      catalog: catalog(),
      // what the chart tools' Grid lines says, and the lines each pane a layout makes takes
      gridLines: lines,
    }
    ready = true
    send({ v: 1, kind: 'event', name: 'ready', info })
    // the cells as the painted page has them
    sendLayout()
  }

  function setCalendars(next: Record<string, CalendarSpecJson>) {
    if (calendars === null) {
      pendingCalendars = next
      return
    }
    calendars.replace(next)
    const g = grid
    if (g === null || g.isDestroyed) return
    for (const cell of g.cells()) {
      const w = cell.widget
      if (!w.isDestroyed) {
        w.chart.setSessionCalendar(calendars({ symbol: w.symbol(), exchange: w.exchange() }))
      }
    }
    // the sessions may have moved: each pane's countdown follows
    applyLive()
  }

  /**
   * Back in front after a load failed (a request held while the screen was hidden times out in
   * the library), or OpenAlgo reachable again: load each pane in error again, and refresh each
   * stale one. For one pane (its notice's Reload): that pane alone, loaded again when empty too.
   */
  function redraw(payload: unknown) {
    const g = grid
    if (g === null || g.isDestroyed) return
    const only = isObj(payload) && typeof payload.pane === 'string' ? payload.pane : null
    for (const cell of g.cells()) {
      if (only !== null && cell.id !== only) continue
      const w = cell.widget
      const status = w.dataController?.getState().status
      if (status === 'error' || (only !== null && status === 'empty')) w.reload().catch(ignore)
      else if (status === 'stale') w.dataController?.refresh().catch(ignore)
    }
  }

  const offs = [
    client.onPush(GRID_TOPICS.init, (p) => {
      // Thrown here, out of deliver, where the page's error handler reports it.
      if (!isGridInit(p)) throw new Error('openalgo-tv: grid.init is not a GridInit')
      if (started) return
      started = true
      build(p).catch(fail)
    }),
    client.onPush(GRID_TOPICS.calendars, (p) => {
      if (isObj(p)) setCalendars(p as Record<string, CalendarSpecJson>)
    }),
    client.onPush(GRID_TOPICS.visible, (p) => {
      if (typeof p !== 'boolean' || p === visible) return
      visible = p
      applyLive()
    }),
    client.onPush(GRID_TOPICS.redraw, redraw),
    client.onPush(GRID_TOPICS.command, (p) => {
      if (!isGridCommand(p)) throw new Error('openalgo-tv: grid.command is not a GridCommand')
      const r = runCommand(commandPage, p)
      if (!r.ok) {
        send({
          v: 1,
          kind: 'event',
          name: 'error',
          message: messageOf(r.reason ?? 'The chart could not do that.'),
          ...(r.pane === undefined ? {} : { pane: r.pane }),
        })
      }
    }),
  ]

  return {
    setScheme(next) {
      if (grid && !grid.isDestroyed) grid.setTheme(chartTheme(next))
    },
    dispose() {
      disposed = true
      window.removeEventListener('resize', onResize)
      if (liveTimer !== null) clearTimeout(liveTimer)
      if (lookTimer !== null) clearTimeout(lookTimer)
      if (snapshotTimer !== null) clearTimeout(snapshotTimer)
      for (const off of offs) off()
      for (const off of gridOffs.splice(0)) off()
      for (const off of cellOffs.values()) off()
      cellOffs.clear()
      lineFit.dispose()
      grid?.destroy()
      socket?.close()
    },
  }
}
