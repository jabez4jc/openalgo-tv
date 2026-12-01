// The grid page once mounted (TV design 6.1, 7): the grid is built on `grid.init`, then follows
// native's pushes. All panes share one bar cache over one live feed on one emulated socket; each
// pane's live feed can be switched off. The page holds no token, no server address and no socket,
// it saves nothing, and it places nothing.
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
// (another one maximized, or the chart screen off) gives up its live subscription and its polls.
import { type DataFeed, type OpenAlgoLiveDataFeed, registeredIndicators } from 'openalgo-charts'
import { type ChartGrid, type ChartGridCell, createChartGrid } from 'openalgo-charts/widget'
import {
  type CalendarSpecJson,
  type CellRect,
  type ChartSetupInit,
  type DomEvent,
  GRID_TOPICS,
  type GridInit,
  type GridReady,
  type PaneDropped,
} from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { probeCsp } from '~/dom/web/csp'
import type { SessionCalendars } from './calendars'
import { catalog, type PaneStatus, paneInfo } from './catalog'
import { type CommandPage, isGridCommand, runCommand } from './commands'
import { createChartFeeds } from './feeds'
import { gridOptions } from './gridOptions'
import { createFacts, registerScripts } from './openscript'
import { createPaneFeeds, type PaneFeeds } from './paneFeeds'
import {
  applyPaneSettings,
  applyWithRetry,
  filterWorkspace,
  NOTHING_REGISTERED,
  type Registration,
} from './setup'
import { chartTheme } from './theme'

type Scheme = 'dark' | 'light'

/** The bridge's cap on an event message (MAX_MESSAGE in dom/bridge/schemas.ts, native only). */
export const MAX_MESSAGE = 500
/** The most dropped studies `ready` carries (dom/bridge/schemas.ts). */
const DROPPED_MAX = 256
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

/** Two frames: the first paints the candles, the second runs after that paint. */
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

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
  let live: OpenAlgoLiveDataFeed | null = null
  let feeds: PaneFeeds | null = null
  let calendars: SessionCalendars | null = null
  // A calendars push that comes before the grid exists, for the grid to open with.
  let pendingCalendars: Record<string, CalendarSpecJson> | null = null
  // The chart screen is showing: while it is not, every pane is off.
  let visible = true
  // Whether the page last had each pane on (its controller shown, its live feed on).
  const paneOn = new Map<string, boolean>()
  let ready = false
  // Each pane's load, by pane id, and the listener on each pane's chart.
  const statuses = new Map<string, PaneStatus>()
  const cellOffs = new Map<string, () => void>()
  // Each pane's first load, until it settles: a pane the grid drops first settles it too.
  const firstSettled = new Map<string, () => void>()
  // The grid's own listeners.
  const gridOffs: Array<() => void> = []
  // The page's live panes put right once the widgets have followed the document's visibility.
  let liveTimer: ReturnType<typeof setTimeout> | null = null
  // The first load could not be built: the one error that ends the page (a window error does not).
  const fail = (e: unknown) =>
    send({ v: 1, kind: 'event', name: 'error', message: messageOf(e), load: true })

  const statusOf = (cell: ChartGridCell): PaneStatus =>
    statuses.get(cell.id) ?? { status: 'loading' }

  /**
   * Each pane live while the screen shows and the pane is shown; its polls stop when not. A pane
   * the page turns on refreshes once, even when something else showed its controller meanwhile
   * (DataLoadingController.setVisible refreshes only on a change).
   */
  function applyLive() {
    if (feeds === null) return
    if (grid === null || grid.isDestroyed) return feeds.setAllLive(visible)
    const maxed = grid.maximized()
    for (const cell of grid.cells()) {
      const on = visible && (maxed === null || maxed === cell.id)
      const was = paneOn.get(cell.id) ?? true
      paneOn.set(cell.id, on)
      feeds.setLive(cell.id, on)
      const controller = cell.widget.dataController
      if (!on) controller?.setVisible(false)
      else if (!was) {
        controller?.setVisible(false)
        controller?.setVisible(true)
      }
    }
  }

  /**
   * Each widget follows the document's visibility on its own (openalgo-charts widget.ts: a
   * visibilitychange shows its controller again, which refreshes it and starts its polls). While
   * native has the chart screen off, the page, not the document, decides: the event is kept from
   * the widgets, so the app coming back from the background with Settings on top sends no request
   * native would hold until it timed out. While the screen shows, the widgets handle it, and the
   * page puts back what it has off (a pane hidden behind a maximized one) once they have: in a
   * task of its own, since a browser runs a microtask queued here before the document's
   * listeners, the widgets', run at all.
   */
  const onVisibility = (e: Event) => {
    if (!visible && grid !== null) e.stopImmediatePropagation()
    if (liveTimer !== null) return
    liveTimer = setTimeout(() => {
      liveTimer = null
      applyLive()
    }, 0)
  }
  // On the window in the capture phase: before any listener on the document, the widgets' included.
  window.addEventListener('visibilitychange', onVisibility, true)

  /**
   * A pane's loads, from its chart's data events: settled once its first load has (ready, empty
   * or in error with its message). After ready, a pane whose load changed says so.
   */
  function watch(cell: ChartGridCell): Promise<void> {
    cellOffs.get(cell.id)?.()
    return new Promise<void>((resolve) => {
      firstSettled.set(cell.id, resolve)
      const off = cell.widget.on('data', (e) => {
        const next: PaneStatus =
          e.error !== undefined || 'error' in e
            ? { status: 'error', message: e.error ?? 'The chart could not load this instrument.' }
            : { status: e.bars > 0 ? 'ready' : 'empty' }
        const was = statuses.get(cell.id)
        statuses.set(cell.id, next)
        resolve()
        firstSettled.delete(cell.id)
        if (ready && (was?.status !== next.status || was.message !== next.message)) {
          send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, next) })
        }
      })
      cellOffs.set(cell.id, off)
    })
  }

  /** Every pane's first load, settled. */
  function firstLoads(g: ChartGrid): Promise<void> {
    return Promise.all(g.cells().map(watch)).then(ignore)
  }

  /**
   * What a layout change dropped: its listener, its load, whether the page had it on and its feed.
   * A first load it never finished counts as settled, so ready still comes for the panes left.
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
      paneOn.delete(id)
      feeds?.forget(id)
    }
  }

  /** The cells native's overlays sit on: every one, or the maximized one alone. */
  function sendLayout() {
    const g = grid
    if (g === null || g.isDestroyed || disposed) return
    const maxed = g.maximized()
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
    })
  }
  const onResize = () => sendLayout()
  window.addEventListener('resize', onResize)

  /** Native's side of a command: the panes a layout made or a fill changed, as they load now. */
  const commandPage: CommandPage = {
    grid: () => grid,
    stillActive: (id) => send({ v: 1, kind: 'event', name: 'active', id }),
    made(cells) {
      for (const cell of cells) {
        statuses.set(cell.id, { status: 'loading' })
        void watch(cell)
        send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, statusOf(cell)) })
      }
    },
    filled(cells) {
      for (const cell of cells) {
        statuses.set(cell.id, { status: 'loading' })
        send({ v: 1, kind: 'event', name: 'pane', pane: paneInfo(cell, statusOf(cell)) })
      }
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
    live = shared.live
    const paneFeeds = createPaneFeeds(shared.cached)
    feeds = paneFeeds
    paneFeeds.setAllLive(visible)
    const feed = (c: { id: string }): DataFeed => paneFeeds.forPane(c.id)
    const options = gridOptions(init, { scheme: scheme(), feed })
    calendars = options.sessionCalendar
    if (pendingCalendars) calendars.replace(pendingCalendars)
    const filtered = filterWorkspace(init.workspace, setup, reg, options.intervals ?? [])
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
    applyLive()
    await firstLoads(g)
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
  }

  // Back in front after a load failed (a request held while the screen was hidden times out in
  // the library): load each pane in error again, and refresh each stale one.
  function redraw() {
    const g = grid
    if (g === null || g.isDestroyed) return
    for (const cell of g.cells()) {
      const w = cell.widget
      const status = w.dataController?.getState().status
      if (status === 'error') w.reload().catch(ignore)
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
      window.removeEventListener('visibilitychange', onVisibility, true)
      window.removeEventListener('resize', onResize)
      if (liveTimer !== null) clearTimeout(liveTimer)
      for (const off of offs) off()
      for (const off of gridOffs.splice(0)) off()
      for (const off of cellOffs.values()) off()
      cellOffs.clear()
      grid?.destroy()
      feeds?.close()
      live?.close()
    },
  }
}
