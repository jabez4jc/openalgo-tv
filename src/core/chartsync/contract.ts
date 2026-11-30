// The chart sync contract (openalgo-mobile's
// docs/superpowers/specs/2026-11-29-chart-sync-app-design.md, section 16). The sync core (track A),
// the chart page (track B) and the chart host (track C) build against it at the same time, so only
// a change to the design changes this file. Types and constants: no token, no network, nothing
// stored here. The bridge's own shapes (ChartSetupInit, DroppedStudy, CHART_NATIVE_PATHS) are in
// dom/bridge/protocol.ts, the one file both runtimes load; discovery's (ChartSyncEndpoints,
// CHART_SYNC_PATHS) in core/auth/contract.ts.
//
// OpenAlgo TV, milestone 1: the part core/http needs, without src/dom. The `ChartSync` seam,
// `ChartRecordsCopy` and the React hooks (useChartSync, useChartSyncState) name the bridge's and
// the chart storage's types; they come back with the phone's whole file when the chart does
// (milestone 2, docs/shared-from-mobile.md).
import type { ChartSyncEndpoints } from '~/core/auth/contract'

export type { ChartSyncEndpoints }

/** The envelope's `format` (server design "The document"). */
export const CHART_SYNC_FORMAT = 'openalgo.chart-setup'
/** The highest envelope version this build reads: sent as `?v=`, and the only one accepted. */
export const CHART_SYNC_VERSION = 1
/** `?budget=`: the bytes of drawings the server may send this phone. */
export const CHART_SYNC_BUDGET = 1_200_000
/** A read is abandoned after this long with no byte received (an idle timeout)... */
export const FETCH_IDLE_MS = 15_000
/** ...and after this long in all. */
export const FETCH_TOTAL_MS = 60_000
/** A return to the foreground after at least this long in the background is an open. */
export const LONG_BACKGROUND_MS = 120_000
/** How long a chart (and an open's apply) waits for an open's fetch. The screen's SOURCE_WAIT_MS. */
export const OPEN_WAIT_MS = 3_000
/** The server's module limits (server design "Manifest"): per file, in all, per kind. */
export const MODULE_MAX_BYTES = 262_144
export const MODULES_MAX_BYTES = 4_194_304
export const MODULES_MAX_PER_KIND = 64
/** Module downloads in flight at once. */
export const MODULE_FETCHES_AT_ONCE = 4
/** What the projection writes at most (design 8.5): room is left for the session's own changes. */
export const PROJECTION_MAX_BYTES = 1_200_000
export const PROJECTION_MAX_RECORDS = 1_800
/** One drawings record over this is never written (the bridge's MAX_VALUE). */
export const PROJECTION_MAX_ENTRY_BYTES = 1_000_000
/**
 * Custom JavaScript indicators, per platform (design 11.6). Off until the release-build device
 * test (task M13, the PRD's M2 gate) passes on that platform; only the merge step flips one, with
 * the result recorded in the design. While false, every custom study is dropped with
 * `custom_js_off` and no module is offered to the page.
 */
export const CUSTOM_JS_PLATFORMS: Readonly<Record<'android' | 'ios', boolean>> = Object.freeze({
  android: false,
  ios: false,
})

export type ModuleKind = 'indicator' | 'openscript'

/**
 * What the note under the chart header says (design 12.4, the states table). One value per row;
 * the sentences are the host's (track C), never computed here.
 */
export type ChartSyncStatus =
  /** An older server, no `chart_sync`, chart sync refused by discovery's checks: nothing is shown. */
  | { kind: 'off' }
  /** A device without `read:charts`: its grant lacks it, or the server's 403 (its sentence). */
  | { kind: 'no_scope'; message: string | null }
  /** A device with chart sync that has never fetched a setup, and the server was not reached. */
  | { kind: 'waiting' }
  /** Revision 0: nothing saved on the web yet. The trader's own indicators still load. */
  | { kind: 'empty' }
  /**
   * The web's setup is on the phone. `asOf` is null after a fetch that answered (200 or 304);
   * after one that did not (offline, a 503, a timeout) it is when the copy in use was fetched.
   */
  | { kind: 'synced'; asOf: number | null }
  /**
   * A newer revision was found on a quick return, or after an open's apply, while a chart was on
   * screen: stored, not applied until the next chart opened fresh or the next open.
   */
  | { kind: 'changed' }
  /** The setup is one this build cannot read (envelope, chart state or library major newer). */
  | { kind: 'update_app' }

/** A module the phone does not have, with why: the manifest's `skipped`, or the phone's own. */
export type SkippedModule = {
  file: string
  reason:
    | 'too_large'
    | 'too_many'
    | 'outside_folder'
    | 'contains_credential'
    /** The phone's: the bytes it got did not hash to the name it asked for, or could not be got. */
    | 'not_verified'
    /** A reason this build does not know. */
    | 'other'
  /** With `contains_credential`: the kind the server named (`api_key`, `broker_token`, …). */
  credential?: string
}

/** What the note's sheet lists besides the page's dropped studies (design 12.4). */
export type ChartSyncReport = {
  /** Instruments whose drawings stayed on the web: the server's `drawings_omitted` plus the phone's budget. */
  drawingsLeftOnWeb: number
  skippedModules: readonly SkippedModule[]
}

/** A snapshot: the same object until something changes (useSyncExternalStore). */
export type ChartSyncState = {
  status: ChartSyncStatus
  report: ChartSyncReport
  /**
   * The chart-storage epoch now (design 10.1). The host keys its page by it, so the one bump a
   * cold or long open makes while a chart is on screen remounts it once over the web's setup.
   */
  epoch: number
}
