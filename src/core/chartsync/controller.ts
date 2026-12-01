// Chart sync while an app group runs (chart sync design 5, 9, 10, 12.4; TV design 7): the
// contract's ChartSync over the fetch, the local copy, the module cache and the grid projection.
// One way only: nothing here writes to the server. An open (`cold` when the group mounts, `long`
// after two minutes or more in the background or Sync now, `quick` before) fetches the web's setup
// with the device token once the app is unlocked and talking; a cold or long open then applies the
// best local copy: the epoch moves, so the chart screen builds its page again, over the web's
// setup, or over the TV's desk when the TV keeps its own changes (task 10). A profile with no
// sign-in record or no chart sync at its server sends nothing.
//
// OpenAlgo TV: adapted from openalgo-mobile's controller. The apply is an epoch bump and the
// grid's projection in memory (projectGrid.ts), never a reset of chart storage: the grid page saves
// nothing, so there is no storage gate, no copy from before sync and no drawing budget. A newer
// revision a late fetch finds is applied over the grid unless the TV has changed what it shows
// (`markTvChange`); then it waits as `changed` for Sync now or the next open. Custom JavaScript is
// never on: no indicator module is fetched, kept or served.
//
// Task 10 (rulings M2-R12, M2-R13): the TV keeps its changes across app opens, in its desk (the
// chart screen's, features/chart/tvDesk.ts). The chart screen says which web setup the grid's TV
// changes were made over (`markTvChange(base)`, again for each page it builds from the desk) or
// that the grid shows the web's setup (`clearTvChange`). A web revision newer than that base is
// `changed`, so the sync line offers Sync now; an apply still moves the epoch, and the page is
// built again from the desk. Sync now lets the TV's changes go.
//
// Size (design 15): only the flows that wait in several steps (an open, the state read, the
// apply, prepareGrid) are async functions; everything else is synchronous or a promise chain,
// because Hermes compiles each async function several times larger than the same chain.
import { CHART_SYNC_PATHS } from '~/core/auth/contract'
import { isOriginPath } from '~/core/auth/discovery'
import type { ServerProfile } from '~/core/config/profile'
import type { ProfileStorage } from '~/core/config/storage'
import {
  type BearerSource,
  type ConditionalReply,
  createConditionalGet,
  type XhrFactory,
} from '~/core/http/conditional'
import { ApiError, isRecord } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import type { ChartScriptRef, ChartSetupInit, JSONValue } from '~/dom/bridge/protocol'
import {
  CHART_SYNC_BUDGET,
  CHART_SYNC_FORMAT,
  CHART_SYNC_VERSION,
  type ChartSync,
  type ChartSyncState,
  type ChartSyncStatus,
  type DeskBase,
  type GridPrepared,
  type GridProjection,
  LONG_BACKGROUND_MS,
  MODULE_MAX_BYTES,
  OPEN_WAIT_MS,
  type SkippedModule,
  TV_MAX_PANES,
} from './contract'
import { forgetDesk } from './desk'
import type { ChartSyncFiles } from './files'
import { CHART_STATE_VERSION, LIBRARY_MAJOR } from './libraryVersions'
import { createModuleCache } from './modules'
import { projectGrid } from './projectGrid'
import { type ChartSetup, ChartSetupSchema, StateReplySchema } from './schemas'
import { type AppliedSetup, type ChartSyncRecord, createChartSyncStore, freshRecord } from './store'

const TAG = 'chartsync'

/** The server's sentence for a grant without Charts (design 3.1), shown when the app knows first. */
export const NO_SCOPE_MESSAGE =
  'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.'
/** A state reply's largest body: 1.2 MB of drawings, a 512 KiB workspace, 64 KiB of preferences. */
const STATE_MAX_CHARS = 4 * 1024 * 1024
/** The instrument facts route's reply, as the chart route bounds it (design 12.2). */
const INSTRUMENT_MAX_CHARS = 64 * 1024

export type OpenKind = 'cold' | 'long' | 'quick'
/** React Native's AppStateStatus, without importing react-native here. */
export type AppStateName = 'active' | 'background' | 'inactive' | 'unknown' | 'extension'

export type ChartSyncDeps = {
  /** The profile now: its origin, its sign-in's scopes and endpoints. */
  profile: () => ServerProfile
  storage: ProfileStorage
  /**
   * The TV's files, XMLHttpRequest and OS name; null where the build has none (chart sync off).
   * The OS changes nothing: the TV runs no custom JavaScript on any.
   */
  platform: { files: ChartSyncFiles; xhr: XhrFactory; os: string } | null
  /** The device session's token (design 4.3); null where there is none (chart sync off). */
  bearer: BearerSource | null
  /** Unlocked and talking (design 4.3): a request may go out now. `poke()` when it may change. */
  canSend: () => boolean
  /** A ban: the services guard stops all traffic (P1 7.5). */
  onBan: (e: ApiError) => void
  now: () => number
  /** A clock the user cannot set; with `now`, the time away. */
  monotonicNow: () => number
  setTimer?: (fn: () => void, ms: number) => () => void
}

/** The contract, plus what the services container drives it with. */
export type ChartSyncController = ChartSync & {
  /** An open (design 5.1): a cold start, or a return to the foreground (appState). */
  open(kind: OpenKind): void
  /** Each AppState change: `background` to `active` is an open, `long` or `quick`. */
  appState(next: AppStateName): void
  /** `canSend()` may have turned true: an unlock, a ban lifted, a sign-in working again. */
  poke(): void
  /**
   * The sign-in has ended (design 7.4: Settings' sign-out; since the M2 final review also a sign-in
   * the server ended, and a cold start with no stored tokens): stops, then deletes both folders and
   * the record, and the TV's desk, which nothing keeps again on this storage.
   */
  forget(): Promise<void>
  /** The group unmounts: nothing more is sent or written. */
  dispose(): void
  /** Resolves when no open is running and no apply is in progress (tests, diagnostics). */
  idle(): Promise<void>
}

type Mode = 'off' | 'no_scope' | 'sync'
type Run = {
  kind: OpenKind
  apply: boolean
  /**
   * This open's apply is made: a page asked for its grid before the open could apply (its wait
   * ended first, the open still waiting for the unlock or its read), so prepareGrid applied the
   * copy in hand, as the open would have (task 10: never a second apply, nor a second build).
   */
  applied?: true
  ready: Promise<void>
  markReady: () => void
}

const OFF: ChartSyncStatus = { kind: 'off' }
/**
 * The manifest's skip reasons the list words itself. Any other is `other`, on purpose for the
 * server's `not_on_devices` (OpenAlgo 2.0.3.7 sends a device no custom JavaScript indicator):
 * the list then words the page's own reason, `custom_js_off`.
 */
const SKIP_REASONS = ['too_large', 'too_many', 'outside_folder', 'contains_credential']
/** The statuses whose setup a grid page is given. */
const FOR_A_PAGE = ['synced', 'changed', 'empty']

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const check = (raw: unknown): ChartSetup | null => {
  const r = ChartSetupSchema.safeParse(raw)
  return r.success ? r.data : null
}

/** Design 9: whether this build can read the copy before anything is applied. */
export function readable(doc: ChartSetup): boolean {
  const library = isRecord(doc.writer) ? doc.writer.library : undefined
  const major = typeof library === 'string' ? Number.parseInt(library, 10) : 0
  return (
    doc.format === CHART_SYNC_FORMAT &&
    doc.version === CHART_SYNC_VERSION &&
    !(major > LIBRARY_MAJOR) &&
    (doc.workspace?.panes ?? []).every(
      (p) => !(typeof p.chart.version === 'number' && p.chart.version > CHART_STATE_VERSION),
    )
  )
}

/**
 * What the page is told about `doc` besides its grid: the custom ids, so it leaves out each custom
 * study, and the OpenScript modules. No flat settings (they are per pane, in the grid) and no
 * indicator module (custom JavaScript is never on the TV).
 */
function setupOf(doc: ChartSetup): AppliedSetup {
  return {
    settings: null,
    customIds: { ...doc.custom_ids },
    modules: {
      indicators: [],
      openscript: doc.modules.openscript.map((m) => ({ sha256: m.sha256, file: m.file, id: m.id })),
    },
  }
}

const isBan = (e: unknown): e is ApiError => e instanceof ApiError && e.kind === 'IpBanned'
/** The `message` of a 403 `insufficient_scope`, or undefined for any other answer. */
const scopeRefusal = (r: ConditionalReply): string | null | undefined => {
  const j = r.kind === 'reply' && r.status === 403 && isRecord(r.json) ? r.json : null
  if (j?.error !== 'insufficient_scope') return undefined
  return typeof j.message === 'string' ? j.message : null
}

export function createChartSyncController(d: ChartSyncDeps): ChartSyncController {
  const setTimer =
    d.setTimer ??
    ((fn: () => void, ms: number) => {
      const h = setTimeout(fn, ms)
      return () => clearTimeout(h)
    })
  const platform = d.platform
  let forgotten = false
  let disposed = false

  // Every write goes through these, so nothing lands once forget() has run.
  const files: ChartSyncFiles | null = platform && {
    ...platform.files,
    write: (root, path, text) =>
      forgotten ? Promise.resolve() : platform.files.write(root, path, text),
  }
  const store =
    files &&
    createChartSyncStore({
      storage: {
        ...d.storage,
        setJSON: (name, value) => (forgotten ? Promise.resolve() : d.storage.setJSON(name, value)),
      },
      files,
      pid: d.profile().id,
    })
  const get =
    platform && d.bearer
      ? createConditionalGet({ xhr: platform.xhr, auth: d.bearer, now: d.now, setTimer })
      : null
  const cache =
    files &&
    store &&
    createModuleCache({ files, dir: store.modulesDir, fetchModule: (sha) => fetchModule(sha) })

  /** The sign-in this run is under: a copy made under another is discarded (final review). */
  const signIn = () => d.profile().auth?.signedInAt ?? null
  let record: ChartSyncRecord = freshRecord(d.profile().restOrigin, signIn())
  /** The copy in state.json, checked; null while there is none this build can use. */
  let copy: ChartSetup | null = null
  let epoch = 0
  /** The grid the last apply of this run projected; the page is told it until the next one. */
  let projection: GridProjection | null = null
  /** A 403 `insufficient_scope` this run: no more requests until the next cold start. */
  let scopeStopped: { message: string | null } | null = null
  /** A 404 or a page: chart sync is gone from this server, for these endpoints. */
  let goneFor: string | null = null
  /** A 200 whose envelope this build does not read (only a broken server sends one). */
  let refusedEnvelope = false
  /**
   * The last state read this run ended with no answer (offline, a 503, a timeout): the copy in use
   * is as fetched before, or (with none applied) the server was not reached. False until a read has
   * ended, so a read still out (each app open's) says nothing of the copy's age, nor that the
   * server cannot be reached: nothing has failed yet (TV task 9a fix rounds 1 and 2).
   */
  let unanswered = false
  /** A newer revision waits for Sync now, the next open, or a page with no TV change to lose. */
  let pendingApply = false
  /**
   * The grid shows the TV's own changes, made over this web setup (markTvChange); null while it
   * shows the web's setup. An apply lets it go until the page built then says so again.
   */
  let tvBase: DeskBase | null = null
  let tvSkipped: SkippedModule[] = []
  let mounted = 0
  /** The monotonic and the wall clock at the last `background`. */
  let backgroundSince: [number, number] | null = null
  let snapshot: ChartSyncState = {
    status: OFF,
    report: { drawingsLeftOnWeb: 0, skippedModules: [], panesOnWeb: 0, panesShown: 0 },
    epoch: 0,
    syncedAt: null,
    tv: null,
  }
  let snapshotText = JSON.stringify(snapshot)
  const listeners = new Set<() => void>()
  const sendWaiters = new Set<() => void>()
  const aborts = new Set<AbortController>()
  let run: Run | null = null
  let runDone: Promise<void> = Promise.resolve()
  let applying: Promise<void> | null = null
  /** A fetch's commit (the new copy) and an apply never interleave. */
  let exclusiveTail: Promise<unknown> = Promise.resolve()
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = exclusiveTail.then(fn, fn)
    exclusiveTail = next.catch(() => {})
    return next
  }

  // --- What applies to this profile ---------------------------------------------------------

  /** The validated endpoints, still the profile's origin plus their paths (a server move). */
  function endpoints() {
    const p = d.profile()
    const cs = p.auth?.endpoints.chartSync
    const ok =
      cs &&
      (['state', 'modules', 'instrument'] as const).every((k) =>
        isOriginPath(cs[k], p.restOrigin, CHART_SYNC_PATHS[k]),
      )
    return ok ? cs : null
  }

  function mode(): Mode {
    const auth = d.profile().auth
    const cs = endpoints()
    if (!auth || !get || !cs || goneFor === JSON.stringify(cs)) return 'off'
    return auth.scopes.includes('read:charts') ? 'sync' : 'no_scope'
  }

  /** A request may be sent: chart sync applies and no 403 stopped it. */
  const mayRequest = () => !disposed && !forgotten && mode() === 'sync' && scopeStopped === null

  /**
   * Whether the copy is the one last applied: by ETag when both have one, else by store and
   * revision (a 200 with no ETag names no version: 1550ac0).
   */
  function copyIsApplied(): boolean {
    const a = record.applied
    if (!copy || !a) return false
    if (record.etag !== null && a.etag !== null) return record.etag === a.etag
    return copy.store_id === a.storeId && copy.revision === a.revision
  }

  const newerThanApplied = () => copy !== null && copy.revision > 0 && !copyIsApplied()

  /**
   * The web has a setup newer than `base`, the one the TV's changes were made over: a later
   * revision, or any revision of another store (the web's setup started again).
   */
  const newerThanBase = (base: DeskBase) =>
    copy !== null &&
    copy.revision > 0 &&
    (copy.revision > base.revision || (base.storeId !== null && copy.store_id !== base.storeId))

  /** The grid shows the TV's own changes, which an apply would take away. */
  const held = () => mounted > 0 && tvBase !== null

  /** The setup applied now, as the base of a change made over it; revision 0's when none is. */
  function appliedBase(): DeskBase {
    const a = record.applied
    if (a !== null && statusNow().kind !== 'empty') {
      return { revision: a.revision, storeId: a.storeId, at: a.at }
    }
    return { revision: 0, storeId: copy?.store_id ?? null, at: record.fetchedAt }
  }

  function statusNow(): ChartSyncStatus {
    const m = mode()
    if (m === 'off') return OFF
    if (m === 'no_scope' || scopeStopped) {
      return { kind: 'no_scope', message: scopeStopped ? scopeStopped.message : NO_SCOPE_MESSAGE }
    }
    if (refusedEnvelope || (copy && !readable(copy))) return { kind: 'update_app' }
    if (pendingApply && newerThanApplied()) return { kind: 'changed' }
    // the TV's own changes on screen, made over an older web setup (task 10)
    if (tvBase !== null && newerThanBase(tvBase)) return { kind: 'changed' }
    if (copy?.revision === 0) return { kind: 'empty' }
    if (record.applied) return { kind: 'synced', asOf: unanswered ? record.fetchedAt : null }
    return { kind: 'waiting', failed: unanswered }
  }

  /** The grid a page is told now: the applied one, revision 0's, or none. */
  function shownGrid(kind: ChartSyncStatus['kind']): GridProjection | null {
    if (kind === 'empty' && copy) return projectGrid(copy, TV_MAX_PANES)
    return kind === 'synced' || kind === 'changed' ? projection : null
  }

  function emit() {
    const status = statusNow()
    const grid = shownGrid(status.kind)
    const next: ChartSyncState = {
      status,
      report: {
        drawingsLeftOnWeb: grid?.report.drawingsLeftOnWeb ?? copy?.drawings_omitted ?? 0,
        skippedModules: [
          ...(copy?.modules.skipped ?? []).map((s) => ({
            file: s.file,
            reason: (SKIP_REASONS.includes(s.reason)
              ? s.reason
              : 'other') as SkippedModule['reason'],
            ...(typeof s.credential === 'string' ? { credential: s.credential } : {}),
          })),
          ...tvSkipped,
        ],
        panesOnWeb: grid?.report.panesOnWeb ?? 0,
        panesShown: grid?.report.panesShown ?? 0,
      },
      epoch,
      syncedAt: mode() === 'sync' ? record.fetchedAt : null,
      tv: tvBase,
    }
    const text = JSON.stringify(next)
    if (text === snapshotText) return
    snapshot = next
    snapshotText = text
    for (const fn of [...listeners]) fn()
  }

  function save(patch: Partial<ChartSyncRecord>): Promise<void> {
    record = { ...record, ...patch }
    return store ? store.save(record) : Promise.resolve()
  }

  const loaded: Promise<void> = store
    ? store
        .load(d.profile().restOrigin, signIn())
        .then((r) => {
          record = r
          epoch = r.epoch
          return store.readCopy()
        })
        .then((raw) => {
          copy = raw === null ? null : check(raw)
          // A record over a file that is gone or unreadable names no copy: fetch afresh.
          if (!copy) record = { ...record, etag: null }
        })
        .catch((e: unknown) => log.warn(TAG, 'the local copy could not be read', e))
        .then(emit)
    : Promise.resolve()

  // --- The fetch ----------------------------------------------------------------------------

  function request(
    route: string,
    url: string,
    o: { etag?: string | null; accept?: string; maxChars: number; signal?: AbortSignal },
  ) {
    const c = new AbortController()
    aborts.add(c)
    return (get as NonNullable<typeof get>)({ route, url, signal: c.signal, ...o }).catch(
      (e: unknown) => {
        if (isBan(e)) d.onBan(e)
        throw e
      },
    )
  }

  /** One module's text for the cache (the same 401, 403 and ban rules as the state read). */
  function fetchModule(sha: string): Promise<string | null> {
    const cs = endpoints()
    if (!cs || !mayRequest() || !d.canSend()) return Promise.resolve(null)
    const accept = 'text/javascript, text/plain'
    return request('module', cs.modules + sha, { accept, maxChars: MODULE_MAX_BYTES }).then((r) => {
      const refused = scopeRefusal(r)
      if (refused !== undefined) scopeStopped = { message: refused }
      return r.kind === 'ok' ? r.text : null
    })
  }

  /**
   * The latest manifest's OpenScript modules, keeping the hashes the applied setup still lists.
   * Never an indicator: the TV never fetches nor keeps their bytes, whatever a server lists.
   */
  function syncModules(): Promise<void> {
    if (!cache || !copy) return Promise.resolve()
    const keep = new Set((record.applied?.setup.modules.openscript ?? []).map((x) => x.sha256))
    const listed = copy.modules.openscript.map((x) => ({ ...x, kind: 'openscript' as const }))
    return cache.sync(listed, keep).then((skipped) => {
      tvSkipped = skipped
    })
  }

  /** The state read and the modules after it (design 6, 7.3). Never rejects. */
  async function fetchState(): Promise<void> {
    const cs = endpoints()
    if (!cs || !mayRequest()) return
    let result = 'failed'
    let answered = false
    try {
      const r = await request(
        'state',
        `${cs.state}?v=${CHART_SYNC_VERSION}&budget=${CHART_SYNC_BUDGET}`,
        {
          etag: copy ? record.etag : null,
          maxChars: STATE_MAX_CHARS,
        },
      )
      const refused = scopeRefusal(r)
      // A page means chart sync is gone only at 200: at any other status (nginx's 429 or 503, a
      // proxy's 502) it is a failure, as discovery reads one, the status first.
      const html = r.kind === 'ok' && r.contentType.toLowerCase().includes('text/html')
      const data = r.kind === 'ok' && !html ? StateReplySchema.safeParse(parseJson(r.text)) : null
      const doc = data?.success && isRecord(data.data.data) ? data.data.data : null
      const next = doc && check(doc)
      if (refused !== undefined) {
        scopeStopped = { message: refused }
        result = 'no_scope'
      } else if (html || r.status === 404) {
        goneFor = JSON.stringify(cs)
        result = 'gone'
      } else if (
        r.kind === 'not_modified' ||
        (r.kind === 'ok' && copy && r.etag != null && r.etag === record.etag)
      ) {
        // A platform cache can turn a 304 into a 200 of its own: the same ETag is a 304. A 200 with
        // no ETag is never a 304, even when the stored copy has none either.
        result = 'not_modified'
      } else if (
        doc &&
        ((typeof doc.format === 'string' && doc.format !== CHART_SYNC_FORMAT) ||
          (typeof doc.version === 'number' && doc.version !== CHART_SYNC_VERSION))
      ) {
        // Another format or envelope version: kept out, the copy kept (only a broken server).
        result = 'update_app'
      } else if (r.kind === 'ok' && next && store) {
        const patch = {
          etag: r.etag,
          storeId: next.store_id,
          revision: next.revision,
          savedAt: next.saved_at,
        }
        // The file first, then the record (design 7.2); the copy and its ETag change together.
        await exclusive(() =>
          store.writeCopy(JSON.stringify(doc), { ...record, ...patch }).then(() => {
            record = { ...record, ...patch }
            copy = next
          }),
        )
        result = 'ok'
      } else if (r.kind === 'ok') result = 'refused'
      answered = ['ok', 'not_modified', 'update_app'].includes(result)
      // Only an answer decides it: a failed read leaves a refused envelope refused.
      if (answered) refusedEnvelope = result === 'update_app'
      await save({ lastResult: result, ...(answered ? { fetchedAt: d.now() } : {}) })
      if (result === 'ok' || result === 'not_modified') await syncModules()
    } catch {
      await save({ lastResult: result }).catch(() => {})
    }
    unanswered = !answered
    emit()
  }

  // --- The apply ----------------------------------------------------------------------------

  /**
   * Design 9 and 10, the TV's way: the version check, then the grid projected in memory and the
   * epoch moved, so the chart screen builds its page again over it and the TV's changes go.
   */
  async function doApply(): Promise<void> {
    pendingApply = false
    const doc = copy
    const etag = record.etag
    if (
      !doc ||
      !readable(doc) ||
      doc.revision === 0 ||
      !store ||
      !mayRequest() ||
      refusedEnvelope
    ) {
      return emit()
    }
    projection = projectGrid(doc, TV_MAX_PANES)
    epoch = record.epoch + 1
    // the page is built again: from the TV's desk, it says so again (markTvChange)
    tvBase = null
    try {
      await save({
        epoch,
        applied: {
          etag,
          storeId: doc.store_id,
          revision: doc.revision,
          at: d.now(),
          setup: setupOf(doc),
        },
      })
      log.info(TAG, `applied revision ${doc.revision} at epoch ${epoch}`)
    } finally {
      emit()
    }
  }

  /** One apply at a time; a second waits for the first. */
  function apply(): Promise<void> {
    const mine: Promise<void> = exclusive(doApply)
      .catch((e: unknown) => log.warn(TAG, 'the apply failed', e))
      .then(() => {
        if (applying === mine) applying = null
      })
    applying = mine
    return mine
  }

  // --- The opens ----------------------------------------------------------------------------

  /** A timer as a promise, and its cancel. */
  function deadline(ms: number): { done: Promise<void>; cancel: () => void } {
    let cancel = () => {}
    const done = new Promise<void>((resolve) => {
      cancel = setTimer(resolve, ms)
    })
    return { done, cancel }
  }

  async function sync(r: Run): Promise<void> {
    await loaded
    if (mode() !== 'sync') return
    if (!disposed && !d.canSend()) await new Promise<void>((resolve) => sendWaiters.add(resolve))
    if (disposed || forgotten || mode() !== 'sync') return
    let settled = false
    const fetching = fetchState().then(() => {
      settled = true
    })
    const wait = deadline(OPEN_WAIT_MS)
    await Promise.race([fetching, wait.done])
    wait.cancel()
    // The best local copy: the new one when the fetch settled in time, else the last one. A cold
    // or long open applies with the grid on screen too: its page is keyed by the epoch, so the
    // screen builds it again (design 5.4), over the web's setup or the TV's desk (task 10). Not
    // twice: a page that asked first may have had it applied already (Run.applied).
    const applied = r.apply
    if (applied && r.applied !== true) await apply()
    r.markReady()
    if (!settled) await fetching
    if (r.apply && !applied) await apply()
    // A late answer, or a quick return, with a revision not applied: a cold or long open applies
    // it at once unless the TV has changed the grid since; else it waits (`changed`).
    if (newerThanApplied() && !disposed) {
      if (r.apply && !held()) await apply()
      else pendingApply = true
    }
    emit()
  }

  function open(kind: OpenKind): void {
    if (disposed || forgotten) return
    const applies = kind !== 'quick'
    if (run) {
      // At most one sync at a time: this open joins the running one (design 5.1).
      if (applies && !run.apply) Object.assign(run, { apply: true, kind })
      return
    }
    let markReady = () => {}
    const ready = new Promise<void>((resolve) => {
      markReady = resolve
    })
    const r: Run = { kind, apply: applies, ready, markReady }
    run = r
    runDone = sync(r)
      .catch((e: unknown) => log.warn(TAG, `the ${kind} open failed`, e))
      .then(() => {
        r.markReady()
        if (run === r) run = null
        emit()
      })
  }

  // --- What the page is told ----------------------------------------------------------------

  /**
   * The setup a page is told, for the statuses that give it one: the applied setup, or revision
   * 0's with the applied custom ids kept (a page built again in the same epoch may still show the
   * applied studies). Null otherwise.
   */
  function currentSetup(): { revision: number; setup: AppliedSetup } | null {
    const kind = statusNow().kind
    const a = record.applied
    if (kind === 'empty' && copy) {
      const zero = setupOf(copy)
      const customIds = { ...a?.setup.customIds, ...zero.customIds }
      return { revision: 0, setup: { ...zero, customIds } }
    }
    if (!FOR_A_PAGE.includes(kind) || !a) return null
    return { revision: a.revision, setup: a.setup }
  }

  /** The refs whose bytes the cache holds intact. */
  function verified(refs: readonly ChartScriptRef[]): Promise<ChartScriptRef[]> {
    if (!cache) return Promise.resolve([])
    return Promise.all(refs.map((m) => cache.read(m.sha256))).then((texts) =>
      refs.filter((_, i) => texts[i] !== null),
    )
  }

  /** The page's setup and grid now, with the OpenScript modules `openscript` names. */
  function answer(openscript: (refs: ChartScriptRef[]) => Promise<ChartScriptRef[]>) {
    const kind = statusNow().kind
    const current = currentSetup()
    const grid = shownGrid(kind)
    if (!current || !grid) return Promise.resolve(null)
    const at = epoch
    const base = appliedBase()
    return openscript(current.setup.modules.openscript).then(
      (scripts): GridPrepared => ({
        epoch: at,
        setup: {
          revision: current.revision,
          epoch: at,
          settings: null,
          customIds: { ...current.setup.customIds },
          modules: { indicators: [], openscript: scripts },
          customJs: false,
        } satisfies ChartSetupInit,
        grid,
        base,
      }),
    )
  }

  /** A refusal of the instrument route as an ApiError (design 12.2: never a 401 to a page). */
  function factsError(r: ConditionalReply): ApiError {
    const s = r.status
    const kind: ApiError['kind'] =
      scopeRefusal(r) !== undefined
        ? 'NotPermitted'
        : s === 404
          ? 'Unsupported'
          : s === 429
            ? 'RateLimited'
            : 'Server'
    return new ApiError({ kind, status: s, endpoint: 'chartsync.instrument' })
  }

  const controller: ChartSyncController = {
    getState: () => snapshot,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },

    async prepareGrid() {
      const wait = deadline(OPEN_WAIT_MS)
      try {
        await Promise.race([loaded, wait.done])
        const pending = [run?.ready, applying].filter(Boolean) as Promise<void>[]
        for (const p of pending) await Promise.race([p, wait.done])
        wait.cancel()
        const kind = statusNow().kind
        // A waiting revision, when no TV change would go with it; or, in a run that has not
        // applied yet (a start that cannot talk), the copy on the TV.
        const unapplied = projection === null && (kind === 'synced' || kind === 'changed')
        // the open's own apply when it has not made it yet: it makes no other (Run.applied)
        if (unapplied && run?.apply === true) run.applied = true
        if ((pendingApply && !held()) || unapplied) await apply()
        return await answer(verified)
      } catch (e) {
        wait.cancel()
        log.warn(TAG, 'prepareGrid answered without its modules', e)
        return answer(() => Promise.resolve([])).catch(() => null)
      }
    },

    chartMounted() {
      mounted++
      let holding = true
      return () => {
        if (holding) mounted--
        holding = false
      }
    },

    markTvChange(base) {
      tvBase = base ?? tvBase ?? appliedBase()
      emit()
    },

    clearTvChange() {
      tvBase = null
      emit()
    },

    syncNow() {
      // the TV's changes go: the web's setup is applied over the grid as an app open does
      tvBase = null
      open('long')
      emit()
      return controller.idle()
    },

    readModule: (kind, sha256) =>
      loaded.then(() => {
        const list =
          kind === 'openscript' && mode() === 'sync'
            ? currentSetup()?.setup.modules.openscript
            : undefined
        return cache && list?.some((m) => m.sha256 === sha256) ? cache.read(sha256) : null
      }),

    instrumentFacts(q, signal) {
      const cs = endpoints()
      if (!cs || !mayRequest() || !d.canSend()) {
        const kind = cs && mayRequest() ? 'Network' : 'Unsupported'
        return Promise.reject(new ApiError({ kind, status: 0, endpoint: 'chartsync.instrument' }))
      }
      const query = `symbol=${encodeURIComponent(q.symbol)}&exchange=${encodeURIComponent(q.exchange)}`
      return request('instrument', `${cs.instrument}?${query}`, {
        maxChars: INSTRUMENT_MAX_CHARS,
        signal,
      }).then((r) => {
        const body = r.kind === 'ok' ? parseJson(r.text) : undefined
        if (body === undefined) throw factsError(r)
        return body as JSONValue
      })
    },

    open,

    appState(next) {
      if (next === 'background') backgroundSince ??= [d.monotonicNow(), d.now()]
      if (next !== 'active' || backgroundSince === null) return
      const mono = d.monotonicNow() - backgroundSince[0]
      const wall = d.now() - backgroundSince[1]
      backgroundSince = null
      // Either clock: the monotonic one may stand still while the TV sleeps, and a wall clock set
      // while away costs at worst one extra apply (design 5.1).
      open(wall < 0 || Math.max(mono, wall) >= LONG_BACKGROUND_MS ? 'long' : 'quick')
    },

    poke() {
      if (!disposed && !d.canSend()) return
      for (const fn of [...sendWaiters]) fn()
      sendWaiters.clear()
      emit()
    },

    forget() {
      controller.dispose()
      forgotten = true
      // the TV's own changes to the chart go too (task 10): no chart setup is left for the next;
      // after any save already asked for, and none is kept again (final review)
      const desk = forgetDesk(d.storage).catch((e: unknown) => {
        log.warn(TAG, "the TV's chart could not be deleted", e)
      })
      return (store ? store.forget() : Promise.resolve()).then(() => desk)
    },

    dispose() {
      disposed = true
      for (const c of aborts) c.abort()
      aborts.clear()
      controller.poke()
    },

    idle() {
      const r = runDone
      const a = applying
      return loaded
        .then(() => r)
        .then(() => a)
        .then(() => (runDone === r && applying === null ? undefined : controller.idle()))
    },
  }
  return controller
}
