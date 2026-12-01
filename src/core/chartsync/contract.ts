// The chart sync contract (openalgo-mobile's
// docs/superpowers/specs/2026-11-29-chart-sync-app-design.md, section 16, and the TV's design
// section 7). The sync core, the grid page and the chart screen build against it, so only a change
// to the design changes this file. Types, constants and two React seams: no token, no network,
// nothing stored here. The bridge's own shapes (ChartSetupInit, PaneDrawings, CHART_NATIVE_PATHS)
// are in dom/bridge/protocol.ts, the one file both runtimes load; discovery's (ChartSyncEndpoints,
// CHART_SYNC_PATHS) in core/auth/contract.ts.
//
// OpenAlgo TV: the phone's seam is for one chart over the chart storage; the TV's is for the grid,
// whose page saves nothing. The web's setup is projected onto the grid in memory (projectGrid.ts),
// with no chart-storage reset, no storage handler and no copy from before sync. Custom JavaScript
// indicators are never on: the server sends a device no indicator module (design 6.1).
import { createContext, useContext, useSyncExternalStore } from 'react'
import type { ChartSyncEndpoints } from '~/core/auth/contract'
import type { ChartSetupInit, JSONValue, PaneDrawings } from '~/dom/bridge/protocol'

export type { ChartSyncEndpoints }

/** The envelope's `format` (server design "The document"). */
export const CHART_SYNC_FORMAT = 'openalgo.chart-setup'
/** The highest envelope version this build reads: sent as `?v=`, and the only one accepted. */
export const CHART_SYNC_VERSION = 1
/** `?budget=`: the bytes of drawings the server may send this TV. */
export const CHART_SYNC_BUDGET = 1_200_000
/** A read is abandoned after this long with no byte received (an idle timeout)... */
export const FETCH_IDLE_MS = 15_000
/** ...and after this long in all. */
export const FETCH_TOTAL_MS = 60_000
/** A return to the foreground after at least this long in the background is an open. */
export const LONG_BACKGROUND_MS = 120_000
/** How long the grid (and an open's apply) waits for an open's fetch. The screen's SOURCE_WAIT_MS. */
export const OPEN_WAIT_MS = 3_000
/** The server's module limits (server design "Manifest"): per file, in all, per kind. */
export const MODULE_MAX_BYTES = 262_144
export const MODULES_MAX_BYTES = 4_194_304
export const MODULES_MAX_PER_KIND = 64
/** Module downloads in flight at once. */
export const MODULE_FETCHES_AT_ONCE = 4
/**
 * The most panes the TV's grid shows (design 6.3): the web layout's first ones in reading order,
 * the rest left on the web. 4 provisionally (ruling M2-R4) until the owner's TV measures four
 * panes against design 6.3's rule; a measurement over the limit lowers it here.
 */
export const TV_MAX_PANES = 4

export type ModuleKind = 'indicator' | 'openscript'

/**
 * What the sync line says (design 12.4, the states table). One value per row; the sentences are
 * the chart screen's, never computed here.
 */
export type ChartSyncStatus =
  /** An older server, no `chart_sync`, chart sync refused by discovery's checks: nothing is shown. */
  | { kind: 'off' }
  /** A device without `read:charts`: its grant lacks it, or the server's 403 (its sentence). */
  | { kind: 'no_scope'; message: string | null }
  /**
   * A device with chart sync that has never fetched a setup. `failed` is true once a state read of
   * this run ended with no answer (the server was not reached); false while none has ended (each
   * app open's first read is still out, or waits for the unlock): nothing has failed yet (TV task
   * 9a fix round 2, as `synced`'s `asOf`).
   */
  | { kind: 'waiting'; failed: boolean }
  /** Revision 0: nothing saved on the web yet. The grid opens on its fallback pane. */
  | { kind: 'empty' }
  /**
   * The web's setup is on the TV. `asOf` is null after a fetch that answered (200 or 304);
   * after one that did not (offline, a 503, a timeout) it is when the copy in use was fetched.
   */
  | { kind: 'synced'; asOf: number | null }
  /**
   * A newer revision was found on a quick return, or after an open's apply while the TV's changes
   * were on screen: stored, not applied until Sync now or the next open.
   */
  | { kind: 'changed' }
  /** The setup is one this build cannot read (envelope, chart state or library major newer). */
  | { kind: 'update_app' }

/** A module the TV does not have, with why: the manifest's `skipped`, or the TV's own. */
export type SkippedModule = {
  file: string
  reason:
    | 'too_large'
    | 'too_many'
    | 'outside_folder'
    | 'contains_credential'
    /** The TV's: the bytes it got did not hash to the name it asked for, or could not be got. */
    | 'not_verified'
    /** A reason this build does not know (the server's `not_on_devices` among them). */
    | 'other'
  /** With `contains_credential`: the kind the server named (`api_key`, `broker_token`, …). */
  credential?: string
}

/** What the sync line's list shows besides the page's dropped studies (design 12.4). */
export type ChartSyncReport = {
  /** Instruments whose drawings stayed on the web: the server's `drawings_omitted`. */
  drawingsLeftOnWeb: number
  skippedModules: readonly SkippedModule[]
  /** The panes of the web layout the grid shows, and how many it has (TV design 7). */
  panesOnWeb: number
  panesShown: number
}

/** A snapshot: the same object until something changes (useSyncExternalStore). */
export type ChartSyncState = {
  status: ChartSyncStatus
  report: ChartSyncReport
  /**
   * The apply count (design 10.1). The chart screen keys its page by it, so the one bump a cold
   * or long open (or Sync now) makes rebuilds the page once over the web's setup, and the TV's
   * changes go.
   */
  epoch: number
}

/**
 * The web's setup projected onto the TV's grid (projectGrid.ts, TV design 7): a `WorkspacePayload`
 * capped at TV_MAX_PANES, with each pane's own drawings in its `chart.drawings`.
 */
export type GridProjection = {
  /** The grid's workspace, or null when the web has none (revision 0). */
  workspace: Record<string, JSONValue> | null
  /** Each kept pane's flat chart settings, `widget.theme` left out; a pane with none is absent. */
  settings: Record<string, Record<string, JSONValue>>
  /** Each kept pane's drawings for instruments other than its own, set when that one is shown. */
  drawings: Record<string, PaneDrawings[]>
  /** The web's interval favourites (`preferences.timeframes.favorites`). */
  favorites: string[]
  report: { panesOnWeb: number; panesShown: number; drawingsLeftOnWeb: number }
}

/**
 * What the grid page is built from, chart sync's part. `setup.customJs` is always false and
 * `setup.modules.indicators` always empty; `setup.settings` is null (each pane's are in
 * `grid.settings`).
 */
export type GridPrepared = { epoch: number; setup: ChartSetupInit; grid: GridProjection }

/**
 * Chart sync while an app group runs (the services container implements and provides it). The
 * chart screen uses it; no caller ever sees a token, and nothing here writes to the server.
 */
export type ChartSync = {
  getState(): ChartSyncState
  subscribe(fn: () => void): () => void
  /**
   * Before a grid page's `grid.init`: waits, at most OPEN_WAIT_MS from the call, for an open's
   * fetch and apply in progress, then answers the applied projection while the status is
   * `synced`, `changed` or `empty` (revision 0's, with no workspace); null otherwise, and the page
   * opens on its fallback. Never rejects.
   */
  prepareGrid(): Promise<GridPrepared | null>
  /** Held by the chart screen while a grid page is mounted; call the result when it unmounts. */
  chartMounted(): () => void
  /**
   * The TV changed what the grid shows (a layout, a symbol, an interval): a newer revision a late
   * fetch finds is then held as `changed` rather than applied over it, until Sync now or the next
   * open.
   */
  markTvChange(): void
  /**
   * The grid shows the web's applied setup again with none of the TV's changes (the Layout menu's
   * Web layout, an app open the epoch did not mark): a newer revision is applied again as if the TV
   * had changed nothing.
   */
  clearTvChange(): void
  /** Settings' and the pane menu's Sync now: an open like a long one; resolves when it ends. */
  syncNow(): Promise<void>
  /**
   * A module's text, read from the cache and hashed again (design 7.3): only an OpenScript hash the
   * current setup lists, only while its bytes still hash to it; null otherwise, and always for an
   * indicator. Never the network.
   */
  readModule(kind: ModuleKind, sha256: string): Promise<string | null>
  /**
   * An OpenScript study's instrument facts: GET `instrument_endpoint?symbol=&exchange=` with the
   * device token (design 12.2). The server's JSON body as it came. Rejects with an ApiError
   * (`Unsupported` where chart sync does not apply, the usual kinds otherwise).
   */
  instrumentFacts(q: { symbol: string; exchange: string }, signal: AbortSignal): Promise<JSONValue>
}

export const ChartSyncContext = createContext<ChartSync | null>(null)

/**
 * The running app group's chart sync, or null where none is provided (a screen test): the caller
 * then opens the grid on its fallback.
 */
export function useChartSync(): ChartSync | null {
  return useContext(ChartSyncContext)
}

const noop = () => () => {}
const none = () => null

/** Chart sync's state, re-rendering when it changes; null where none is provided. */
export function useChartSyncState(): ChartSyncState | null {
  const sync = useChartSync()
  return useSyncExternalStore(sync ? sync.subscribe : noop, sync ? sync.getState : none)
}
