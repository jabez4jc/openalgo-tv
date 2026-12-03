// The web's watchlists while an app group runs (TV design 5.2 and 8; Milestone 3 plan, task 2). On
// every app open (`cold` when the group mounts, `long` after two minutes or more away) the TV reads
// OpenAlgo 2.0.3.9's device lists route with the device token and the ETag of the copy it keeps, once
// it is unlocked and talking. One way only: nothing here writes to the server.
//
// What shows, as the line under the tabs says it (WatchlistsNote):
// - the web's lists (`note: null`) after a 200 or a 304, and the copy at once while an open's read
//   is out;
// - no copy and no answer yet: `loading`, for at most OPEN_WAIT_MS from the open, whatever canSend()
//   says; then the default list with `unreachable`, which a read that lands later replaces;
// - a server without the route (discovery on with no valid block, or a 404): the default list with
//   `old_server`, and the copy goes, whatever the grant: signing in again cannot add the route;
// - a sign-in without Charts on a server with the route (`read:charts` not granted where the
//   profile or discovery holds the block, or the route's 403): the default list with `no_scope`, no
//   lists read, and the copy goes. Which of the two is decided from the server first, so the
//   sign-in sentence never sends the trader round a sign-in that cannot help;
// - anything else (no answer, a 429, a 401 after its one retry, a 5xx, a ban, a reply the TV cannot
//   read, any discovery answer but `on`): the copy with `stale`, or the default list with
//   `unreachable`. A reply that cannot be read keeps the copy and never stores its ETag.
//
// While the profile holds no valid watchlists block, each open reads discovery once (the services'
// readAvailability, which keeps a new block on the profile). A 429's Retry-After holds every read,
// Try again included, until it passes.
//
// Chart sync's pattern (core/chartsync/controller.ts): one read in flight, writes in order, and
// `forget` ending every write. Promise chains rather than async functions, which Hermes compiles
// much smaller, except the one flow that waits in several steps.
import {
  type DeviceAvailability,
  WATCHLIST_PATHS,
  type WatchlistsEndpoints,
} from '~/core/auth/contract'
import { isOriginPath } from '~/core/auth/discovery'
import { LONG_BACKGROUND_MS, OPEN_WAIT_MS } from '~/core/chartsync/contract'
import type { AppStateName, OpenKind } from '~/core/chartsync/controller'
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
import {
  DEFAULT_LIST,
  EMPTY_WEB_LIST,
  MAX_LISTS_CHARS,
  type WatchlistsNote,
  type WatchlistsState,
  type WatchlistsView,
  WEB_WATCHLISTS_NAME,
  type WebList,
  type WebWatchlists,
} from './contract'
import { parseLists, type StoredWatchlists, StoredWatchlistsSchema } from './schemas'

const TAG = 'watchlists'
/** A 429 that names no Retry-After waits as long as the route's own does (design 8). */
const RETRY_AFTER_DEFAULT_S = 60
/** A Retry-After longer than this is held for this long: Try again never sleeps for hours. */
const RETRY_AFTER_MAX_S = 600

export type WatchlistsDeps = {
  /** The profile now: its origin, its sign-in's scopes and endpoints. */
  profile: () => ServerProfile
  storage: ProfileStorage
  /** The TV's XMLHttpRequest (chart sync's platform); null where the build has none. */
  xhr: XhrFactory | null
  /** The device session's token, as chart sync has it. */
  bearer: BearerSource
  /** Unlocked and talking: a request may go out now. `poke()` when it may change. */
  canSend: () => boolean
  /** A ban: the services guard stops all traffic. */
  onBan: (e: unknown) => void
  /** Discovery at the profile's origin, read when the profile holds no valid block. */
  readDiscovery: () => Promise<DeviceAvailability>
  now: () => number
  /** A clock the user cannot set; with `now`, the time away and a 429's wait. */
  monotonicNow: () => number
  setTimer?: (fn: () => void, ms: number) => () => void
}

/** The contract, plus what the services container drives it with (as chart sync's). */
export type WebWatchlistsController = WebWatchlists & {
  /** An app open: `cold` or `long` reads the lists; `quick` reads nothing. */
  open(kind: OpenKind): void
  /** Each AppState change: back to `active` after LONG_BACKGROUND_MS or more is a long open. */
  appState(next: AppStateName): void
  /** `canSend()` may have turned true: an unlock, a ban lifted, a sign-in working again. */
  poke(): void
  /** The sign-in has ended: stops, then deletes the copy; nothing is written after. */
  forget(): Promise<void>
  /** The group unmounts: nothing more is sent or written. */
  dispose(): void
  /** Resolves when no read is running (tests, diagnostics). */
  idle(): Promise<void>
}

const LOADING: WatchlistsView = { kind: 'loading' }
const isBan = (e: unknown): e is ApiError => e instanceof ApiError && e.kind === 'IpBanned'

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const defaultView = (note: WatchlistsNote | null): WatchlistsView => ({
  kind: 'lists',
  source: 'default',
  lists: [DEFAULT_LIST],
  note,
})

/** The web's lists as shown: none on the web is one empty list. */
const webView = (lists: WebList[], note: WatchlistsNote | null): WatchlistsView => ({
  kind: 'lists',
  source: 'web',
  lists: lists.length > 0 ? lists : [EMPTY_WEB_LIST],
  note,
})

function sameLists(a: WebList[], b: WebList[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((l, i) => {
    const m = b[i] as WebList
    return (
      l.id === m.id &&
      l.name === m.name &&
      l.items.length === m.items.length &&
      l.items.every((it, j) => {
        const n = m.items[j]
        return n !== undefined && it.exchange === n.exchange && it.symbol === n.symbol
      })
    )
  })
}

/** Two views that show the same thing (a 304 keeps the snapshot as it is). */
function sameView(a: WatchlistsView, b: WatchlistsView): boolean {
  if (a.kind === 'loading' || b.kind === 'loading') return a.kind === b.kind
  return a.source === b.source && a.note === b.note && sameLists(a.lists, b.lists)
}

export function createWebWatchlists(d: WatchlistsDeps): WebWatchlistsController {
  const setTimer =
    d.setTimer ??
    ((fn: () => void, ms: number) => {
      const h = setTimeout(fn, ms)
      return () => clearTimeout(h)
    })
  const get = d.xhr
    ? createConditionalGet({ xhr: d.xhr, auth: d.bearer, now: d.now, setTimer })
    : null
  let disposed = false
  let forgotten = false
  /** The copy this sign-in keeps; null while there is none. */
  let copy: StoredWatchlists | null = null
  /** A 429's wait: until both clocks pass these (the monotonic one may stand still asleep). */
  let heldUntil: [number, number] | null = null
  /** The monotonic and the wall clock at the last `background`. */
  let backgroundSince: [number, number] | null = null
  let cancelLoading = () => {}
  let state: WatchlistsState = { view: get ? LOADING : defaultView(null), shown: null }
  const listeners = new Set<() => void>()
  const sendWaiters = new Set<() => void>()
  const aborts = new Set<AbortController>()
  /** The read in flight (one at a time), and the chain every write goes through, in order. */
  let running: Promise<void> | null = null
  let writes: Promise<void> = Promise.resolve()

  const signIn = () => d.profile().auth?.signedInAt ?? null
  const stopped = () => disposed || forgotten

  function tell() {
    for (const fn of [...listeners]) fn()
  }

  function show(view: WatchlistsView) {
    if (sameView(state.view, view)) return
    state = { ...state, view }
    if (view.kind !== 'loading') cancelLoading()
    tell()
  }

  /** A write in order after those before it; none once disposed or forgotten. Never rejects. */
  function write(what: string, fn: () => Promise<void>): Promise<void> {
    writes = writes
      .then(() => (stopped() ? undefined : fn()))
      .catch((e: unknown) => log.warn(TAG, `the copy could not be ${what}`, e))
    return writes
  }

  function keep(next: StoredWatchlists): Promise<void> {
    copy = next
    return write('kept', () => d.storage.setJSON(WEB_WATCHLISTS_NAME, next))
  }

  /** The copy goes (a server without the route, a sign-in without Charts, another sign-in's). */
  function drop(): Promise<void> {
    copy = null
    return write('deleted', () => d.storage.del(WEB_WATCHLISTS_NAME))
  }

  /** No answer this read: the copy with `stale`, or the default list with `unreachable`. */
  function unanswered() {
    show(copy ? webView(copy.lists, 'stale') : defaultView('unreachable'))
  }

  /**
   * What shows before an open's read answers: nothing to read, no Charts on a server with the
   * route, the copy, or loading. Without Charts and without the profile's block the open's
   * discovery read decides between `old_server` and `no_scope`.
   */
  function resting(): WatchlistsView {
    const auth = d.profile().auth
    if (!get || !auth) return defaultView(null)
    if (!auth.scopes.includes('read:charts')) {
      return validBlock(auth.endpoints.watchlists) ? defaultView('no_scope') : state.view
    }
    return copy ? webView(copy.lists, null) : state.view
  }

  const loaded: Promise<void> = d.storage
    .getJSON(WEB_WATCHLISTS_NAME, StoredWatchlistsSchema)
    .then((stored) => {
      if (stored === null) return
      // a copy made under another sign-in (another account, or another server) is never shown
      if (stored.signIn === null || stored.signIn !== signIn()) return drop()
      copy = stored
    })
    .catch((e: unknown) => log.warn(TAG, 'the copy could not be read', e))
    .then(() => {
      const auth = d.profile().auth
      if (copy && auth && !auth.scopes.includes('read:charts')) void drop()
      show(resting())
    })

  // --- The read ------------------------------------------------------------------------------

  /** The profile's block, while it is still the profile's origin plus its path (a server move). */
  function validBlock(b: WatchlistsEndpoints | null | undefined): WatchlistsEndpoints | null {
    return b && isOriginPath(b.lists, d.profile().restOrigin, WATCHLIST_PATHS.lists) ? b : null
  }

  const held = () => heldUntil !== null && d.monotonicNow() < heldUntil[0] && d.now() < heldUntil[1]

  function hold(seconds: number | undefined) {
    const s = Math.min(seconds ?? RETRY_AFTER_DEFAULT_S, RETRY_AFTER_MAX_S) * 1000
    heldUntil = [d.monotonicNow() + s, d.now() + s]
  }

  /**
   * One answer of the lists route, kept and shown. Never rejects. An answer that resolved just as
   * the group went (too late for the abort) is dropped: nothing is written once it is gone.
   */
  function answer(r: ConditionalReply): Promise<void> {
    if (stopped()) return Promise.resolve()
    if (r.kind === 'ok') {
      const lists = parseLists(parseJson(r.text))
      if (lists === null) {
        // kept as it was: its ETag is not this reply's, so the next read asks for the lists again
        log.info(TAG, 'watchlists.lists unreadable')
        unanswered()
        return Promise.resolve()
      }
      const next: StoredWatchlists = {
        v: 1,
        signIn: signIn(),
        etag: r.etag,
        lists,
        fetchedAt: d.now(),
      }
      show(webView(lists, null))
      return keep(next)
    }
    if (r.kind === 'not_modified') {
      if (!copy) {
        unanswered()
        return Promise.resolve()
      }
      show(webView(copy.lists, null))
      return keep({ ...copy, fetchedAt: d.now() })
    }
    if (r.status === 404) {
      show(defaultView('old_server'))
      return drop()
    }
    // the route's scope refusal is JSON; a proxy's 403 page says nothing about this sign-in
    if (r.status === 403 && isRecord(r.json)) {
      show(defaultView('no_scope'))
      return drop()
    }
    if (r.status === 429) hold(r.retryAfterS)
    unanswered()
    return Promise.resolve()
  }

  function read(url: string): Promise<void> {
    const c = new AbortController()
    aborts.add(c)
    return (get as NonNullable<typeof get>)({
      area: 'watchlists',
      route: 'lists',
      url,
      etag: copy?.etag ?? null,
      maxChars: MAX_LISTS_CHARS,
      signal: c.signal,
    })
      .then(answer, (e: unknown) => {
        if (isBan(e)) d.onBan(e)
        if (!stopped()) unanswered()
      })
      .finally(() => {
        aborts.delete(c)
      })
  }

  /** A sign-in without Charts on a server with the route: no lists read, and no copy kept. */
  function noScope(): Promise<void> {
    show(defaultView('no_scope'))
    return drop()
  }

  /**
   * One read, from the copy's load to its answer. Never rejects. The server is asked about first
   * (the profile's block, else discovery), the grant after: without the route the line is the
   * update sentence whatever the grant, as chart sync is off before it is ever no_scope.
   */
  async function refresh(): Promise<void> {
    await loaded
    if (stopped()) return
    const auth = d.profile().auth
    if (!get || !auth) return show(defaultView(null))
    const charts = () => d.profile().auth?.scopes.includes('read:charts') === true
    if (!charts()) {
      if (validBlock(auth.endpoints.watchlists)) return noScope()
      // a sign-in without Charts keeps no copy, whatever the server has
      if (copy) void drop()
    }
    if (!d.canSend()) await new Promise<void>((resolve) => sendWaiters.add(resolve))
    if (stopped()) return
    if (held()) return unanswered()
    let block = validBlock(d.profile().auth?.endpoints.watchlists)
    if (!block) {
      // keyless, and read once an open even without Charts, so a server updated since shows
      const a = await d.readDiscovery().catch((): DeviceAvailability | null => null)
      if (stopped()) return
      if (a?.kind !== 'on') return unanswered()
      block = validBlock(a.endpoints.watchlists)
      if (!block) {
        // device sign-in on and no watchlists: a server older than 2.0.3.9
        show(defaultView('old_server'))
        return drop()
      }
    }
    if (!charts()) return noScope()
    await read(block.lists)
  }

  function start(): void {
    if (running) return
    const mine: Promise<void> = refresh()
      .catch((e: unknown) => log.warn(TAG, 'the lists could not be read', e))
      .then(() => {
        if (running === mine) running = null
      })
    running = mine
  }

  function open(kind: OpenKind): void {
    if (stopped() || kind === 'quick') return
    if (state.view.kind === 'loading') {
      // the loading view lasts at most OPEN_WAIT_MS from the open, whatever canSend() says
      cancelLoading()
      cancelLoading = setTimer(() => {
        if (state.view.kind === 'loading') show(defaultView('unreachable'))
      }, OPEN_WAIT_MS)
    }
    // at most one read at a time: this open joins the running one
    start()
  }

  const controller: WebWatchlistsController = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    setShown(listId) {
      if (state.shown === listId) return
      state = { ...state, shown: listId }
      tell()
    },
    retry() {
      if (stopped() || running || held()) return
      start()
    },
    open,
    appState(next) {
      if (next === 'background') backgroundSince ??= [d.monotonicNow(), d.now()]
      if (next !== 'active' || backgroundSince === null) return
      const mono = d.monotonicNow() - backgroundSince[0]
      const wall = d.now() - backgroundSince[1]
      backgroundSince = null
      // either clock, as chart sync counts an open: the monotonic one may stand still asleep
      open(wall < 0 || Math.max(mono, wall) >= LONG_BACKGROUND_MS ? 'long' : 'quick')
    },
    poke() {
      if (!disposed && !d.canSend()) return
      for (const fn of [...sendWaiters]) fn()
      sendWaiters.clear()
    },
    forget() {
      controller.dispose()
      forgotten = true
      copy = null
      // after any write already asked for; none is made after this one
      return writes.then(() => d.storage.del(WEB_WATCHLISTS_NAME))
    },
    dispose() {
      disposed = true
      cancelLoading()
      for (const c of aborts) c.abort()
      aborts.clear()
      controller.poke()
    },
    idle() {
      const r = running
      return loaded
        .then(() => r)
        .then(() => writes)
        .then(() => (running === null ? undefined : controller.idle()))
    },
  }
  return controller
}
