// The services container (design 7.4): one per signed-in app group, built when it mounts and
// disposed when it unmounts. It owns the wiring between the layers: a ban stops all traffic, the
// app going to the background stops the feed and the polls, and the feed reports to the
// connection store. Every request and the live feed carry this device's tokens (device sign-in
// design 7-10).
//
// OpenAlgo TV: trimmed from openalgo-mobile's. No app lock (the session is unlocked at the cold
// start), no capability store (the feed's caps are `createWsCaps`, request fields are kept in
// memory), no query client, no books or order events (the feed never asks for orders) and no
// re-probe. A broker error on the feed asks `ping`. Chart sync is driven here as on the phone, and
// Settings' sign-out goes through this container's own session (`signOut`). It imports no native
// module: deps.ts binds those.
//
// Milestone 3: the web's watchlists (core/watchlists) are driven beside chart sync, with its
// XMLHttpRequest, its token, its sending rules and its end.
// Task 3a: ServicesProvider also gives the phone's live hooks their feed, polling and tick store.
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import type { AppStateStatus } from 'react-native'
import type { DeviceAvailability, DeviceEndpoints } from '~/core/auth/contract'
import { discoveryProduct, readDiscovery } from '~/core/auth/discovery'
import { writeSignedOutNotice } from '~/core/auth/notice'
import { createDeviceSession, type DeviceSession } from '~/core/auth/session'
import { createTokenStore } from '~/core/auth/tokenStore'
import { createDeviceWire } from '~/core/auth/wire'
import { ChartSyncContext } from '~/core/chartsync/contract'
import { type ChartSyncController, createChartSyncController } from '~/core/chartsync/controller'
import type { ChartSyncFiles } from '~/core/chartsync/files'
import {
  createProfileRepo,
  type ProfileAuth,
  profileProduct,
  type ServerProfile,
} from '~/core/config/profile'
import { type KV, type ProfileStorage, profileStorage } from '~/core/config/storage'
import { pollNetwork } from '~/core/config/urlRules'
import { normalizeVersion } from '~/core/config/version'
import type { SecureKV } from '~/core/credentials/secureKV'
import { createBrokerStatus } from '~/core/credentials/status'
import { createApi, type FieldGate, type KeyedApi } from '~/core/http/api'
import { createHttpClient, type HttpClient } from '~/core/http/client'
import type { BearerSource, XhrFactory } from '~/core/http/conditional'
import { ApiError } from '~/core/http/errors'
import { createScheduler, type Scheduler } from '~/core/http/scheduler'
import { AppInfoSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { createPollingEngine, type PollingEngine } from '~/core/realtime/polling'
import { pricesStale } from '~/core/realtime/staleness'
import { createTickStore, type TickStore } from '~/core/realtime/tickStore'
import { LiveContext, type LiveServices } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { createWsCaps } from '~/core/realtime/wsCaps'
import { createRealtime, type Realtime, type WebSocketCtor } from '~/core/realtime/wsClient'
import { WatchlistsContext } from '~/core/watchlists/contract'
import { createWebWatchlists, type WebWatchlistsController } from '~/core/watchlists/controller'
import { CONNECTION_DEFAULTS, markSemiAuto, transportOf, useConnection } from './connection'

const TAG = 'services'
/** OpenAlgo's public app-info: its version, whole (blueprints/auth.py get_app_info). */
const APP_INFO_PATH = '/auth/app-info'

/** Everything the app takes from the platform. `defaultAppDeps` (deps.ts) binds the native ones. */
export type AppDeps = {
  fetch: typeof fetch
  WebSocketImpl: WebSocketCtor
  secureKV: SecureKV
  kv: KV
  now: () => number
  /** A clock the user cannot set, for chart sync's time away (the wall clock where none). */
  monotonicNow?: () => number
  allowDevHosts: boolean
  /**
   * Chart sync's platform (chart sync design 4.3, 7): the TV's files, its XMLHttpRequest and its
   * OS. Absent, chart sync is off: nothing is fetched, stored or shown, and the grid opens on its
   * fallback; and the web's watchlists, which read over the same XMLHttpRequest, show the default
   * list.
   */
  chartSync?: { files: ChartSyncFiles; xhr: XhrFactory; os: string }
  /**
   * This device's sign-in is over: the server ended it, or no tokens are stored. The tokens are
   * already deleted, and chart sync's files, the TV's desk and the web watchlists' copy are on their
   * way out; the app group leaves for the server step. Called once.
   */
  onSignedOut: () => void
}

/** The platform's part of AppDeps: `defaultAppDeps` in the app, fakes in a test. */
export type PlatformDeps = Omit<AppDeps, 'onSignedOut'>

/** A profile with its sign-in record: features/account's SignedInProfile (core cannot import it). */
type SignedInProfile = ServerProfile & { auth: ProfileAuth }

/** The active profile in memory; `update` applies at once and stores after. */
export type ProfileHandle = {
  get(): SignedInProfile
  update(patch: Partial<Omit<SignedInProfile, 'id'>>): Promise<void>
}

export type Lifecycle = {
  /** On mount, once: unlocks the stored sign-in, then starts the feed and checks the broker. */
  coldStart(): Promise<void>
  /** An AppState change, for the feed, polling and the scheduler. */
  appState(next: AppStateStatus): void
}

/**
 * The app's own sign-out (device sign-in design 12.3, 12.4; the phone's AuthControl.revokeAtServer
 * and Lifecycle.cancelSignOut): Settings ends the grant through this container's session, never one
 * of its own, so what the server does during the revoke (a 4403 close, a 401) never signs the TV
 * out under it, and a refresh in flight is waited for, not raced.
 */
export type SignOutSeam = {
  /**
   * The session leaves (nothing the server says signs the TV out now), the feed, the polls and
   * every request stop, any refresh in flight lands, and the newest refresh token is revoked.
   * 'no_token' when none is held: nothing is sent. Stays quiet until the wipe or `stay()`.
   */
  revokeAtServer(): Promise<'revoked' | 'unreachable' | 'no_token'>
  /** The sign-out did not go ahead: the sign-in works again and traffic starts again. */
  stay(): void
}

export type Services = {
  profile: ProfileHandle
  /**
   * This profile's own records on the TV (`oa.<profile id>.<name>`): what the TV keeps for the
   * signed-in profile, such as the chart's grid lines (ruling M2-R12). Never sent to the server.
   */
  storage: ProfileStorage
  /** The sign-in: this device's tokens, in memory from the cold start. Never shown or logged. */
  session: DeviceSession
  http: HttpClient
  api: KeyedApi
  scheduler: Scheduler
  realtime: Realtime
  store: TickStore
  polling: PollingEngine
  lifecycle: Lifecycle
  /**
   * Chart sync (chart sync design 4.3, 4.4): the contract's ChartSync, which ServicesProvider
   * provides as ChartSyncContext, driven by the lifecycle here. Never sees a token.
   */
  chartSync: ChartSyncController
  /**
   * The web's watchlists (TV design 8): read on every app open beside chart sync, which
   * ServicesProvider provides as WatchlistsContext. Never sees a token.
   */
  watchlists: WebWatchlistsController
  signOut: SignOutSeam
  /**
   * OpenAlgo's version as the server names it now (task 11a): `/auth/app-info`, keyless, the full
   * version (discovery names major.minor only). A version other than the profile's is kept on it.
   * The profile's own when the server names none or is not asked (a ban stops all traffic, the
   * sign-in is over). One read at a time.
   */
  serverVersion(): Promise<string | null>
}

/** Two endpoint sets that say the same thing. */
const sameEndpoints = (a: DeviceEndpoints, b: DeviceEndpoints) =>
  JSON.stringify(a) === JSON.stringify(b)

function createProfileHandle(kv: KV, initial: SignedInProfile): ProfileHandle {
  const repo = createProfileRepo(kv)
  let current = initial
  // Writes land in the order they were made.
  let writes: Promise<unknown> = Promise.resolve()
  return {
    get: () => current,
    update(patch) {
      current = { ...current, ...patch, id: current.id }
      const done = writes.then(() => repo.update(patch))
      writes = done.catch((e) => log.warn(TAG, 'could not store the profile', e))
      return writes.then(() => {})
    },
  }
}

/**
 * The request fields this server refused, in memory (the phone keeps them in its capability
 * store): a read that met one is sent without it from then on.
 */
function createFieldGate(): FieldGate {
  const refused = new Set<string>()
  return {
    adapt: (id, body) =>
      Object.fromEntries(Object.entries(body).filter(([k]) => !refused.has(`${id}.${k}`))),
    markUnsupported(id, field) {
      refused.add(`${id}.${field}`)
    },
  }
}

/** How long a REST outcome says whether the server can be reached (the reconnects take ~3 min). */
const REST_EVIDENCE_MS = 300_000

/**
 * How often a logged-out broker is checked again while the app is in front (owner, 2026-11-28:
 * "the user freshly login at 8a.m then mobile app should start functioning normally"). A TV left on
 * the chart across OpenAlgo's 03:00 IST logout recovers after the morning broker login.
 */
export const BROKER_RECHECK_MS = 60_000

/** A request that got no reply: a dropped connection or a timeout, not a refusal. */
const noReply = (e: unknown) =>
  e instanceof ApiError && e.status === 0 && (e.kind === 'Network' || e.kind === 'MaybePlaced')

// Node has no requestAnimationFrame; the store then flushes on a timer.
const tickSchedule =
  typeof requestAnimationFrame === 'function'
    ? undefined
    : (flush: () => void) => void setTimeout(flush, 16)

/** Unsubscribes a container's listeners; see `disposeServices`. */
const disposers = new WeakMap<Services, () => void>()

export function createServices(initial: SignedInProfile, deps: AppDeps): Services {
  const conn = useConnection
  const profile = createProfileHandle(deps.kv, initial)
  const pid = initial.id
  const storage = profileStorage(deps.kv, pid)
  const tokenStore = createTokenStore(deps.secureKV, deps.kv, pid)
  const wire = createDeviceWire({ fetch: deps.fetch, now: deps.now })
  let appActive = true
  let disposed = false
  /** deps.onSignedOut has been called. */
  let left = false
  /** The last REST exchange: whether the server replied (with anything) or not. */
  let rest: { at: number; replied: boolean } | null = null
  const noteRest = (replied: boolean) => {
    rest = { at: deps.now(), replied }
  }

  function leave() {
    if (left || disposed) return
    left = true
    // The sign-in is over without Settings (the server ended it, or no tokens are stored): as
    // Settings' sign-out does, chart sync's copy and the TV's desk go, so nothing of this sign-in's
    // chart setup is left for the next one to the profile (M2 final review); and so does the web
    // watchlists' copy (Milestone 3).
    chartSync.forget().catch((e: unknown) => {
      log.warn(TAG, 'the chart sync files were not deleted', e)
    })
    watchlists.forget().catch((e: unknown) => {
      log.warn(TAG, 'the web watchlists were not deleted', e)
    })
    deps.onSignedOut()
  }

  const session: DeviceSession = createDeviceSession({
    store: tokenStore,
    wire,
    endpoints: () => profile.get().auth.endpoints,
    scopes: () => profile.get().auth.scopes,
    onScopes: (scopes) => {
      void profile.update({ auth: { ...profile.get().auth, scopes: [...scopes] } })
    },
    readDiscovery: () => readAvailability(),
    deviceName: () => profile.get().auth.deviceName,
    product: () => profileProduct(profile.get()),
    signedOut: {
      // Design 10.1: the feed, the polls and every queued request stop; the group then unmounts.
      halt: (e) => {
        scheduler.halt(e)
        realtime.stop()
        polling.setAppActive(false)
      },
      notice: (n) => writeSignedOutNotice(deps.kv, n),
      leave,
    },
    onBan: (e) => {
      try {
        guard(e)
      } catch {}
    },
    now: deps.now,
  })
  const scheduler = createScheduler({ now: deps.now })
  const store = createTickStore(tickSchedule)
  const wsCaps = createWsCaps()

  /** No ban has stopped all traffic. */
  const reachable = () => conn.getState().banned === null
  /** ...and the sign-in works (device sign-in design 10.2: its statuses stop the feed too). */
  const talking = () => reachable() && conn.getState().signIn === 'ok'
  const syncPause = () => (appActive ? scheduler.resume() : scheduler.pause())
  /** Ruling 7: price polls stop in the background and while the broker is logged out. */
  const syncPolling = () =>
    polling.setAppActive(appActive && conn.getState().brokerSession !== 'logged_out')
  const startFeed = () => {
    if (session.has() && talking()) realtime.start()
  }

  /**
   * A broker logged in on the web while the TV stays on in front: nothing else asks again (price
   * polls stop while it is logged out, ruling 7), so while the session is logged_out and the app
   * is in front, unlocked, talking and not signing out, `broker.check()` runs once a minute: one
   * ping, whose 403 is the broker still logged out (device sign-in design 8.3). Turning active
   * then starts the feed and resumes polling (the connection listener below). Stopped in the
   * background, while banned or with a sign-in status, during the app's own sign-out, once the
   * session is anything but logged_out, and on dispose; a check still out when the minute comes
   * round is not joined by another. A check that gets no answer leaves the session logged_out
   * (broker.check), so the next minute asks again.
   */
  let recheck: ReturnType<typeof setInterval> | null = null
  let rechecking = false
  const recheckWanted = () =>
    !disposed &&
    appActive &&
    session.has() &&
    !session.isLeaving() &&
    talking() &&
    conn.getState().brokerSession === 'logged_out'
  const syncRecheck = () => {
    if (recheckWanted()) {
      recheck ??= setInterval(() => {
        if (rechecking || !recheckWanted()) return
        rechecking = true
        void broker.check().finally(() => {
          rechecking = false
        })
      }, BROKER_RECHECK_MS)
    } else if (recheck !== null) {
      clearInterval(recheck)
      recheck = null
    }
  }

  /** Design 7.5: a ban stops all traffic to the server until the app opens again. */
  function guard(e: unknown): never {
    if (e instanceof ApiError && e.kind === 'IpBanned') {
      scheduler.halt(e)
      realtime.stop()
      conn.getState().set({ banned: e.banForm ?? 'text' })
    }
    throw e
  }

  const raw = createHttpClient({
    origin: initial.restOrigin,
    auth: session.requestAuth,
    fetch: deps.fetch,
    onBrokerLoggedOut: () => broker.loggedOut(),
    onResponse: (_id, res) => {
      noteRest(true)
      markSemiAuto(res.json)
    },
  })
  const http: HttpClient = {
    request: (id, body, schema, o) =>
      raw.request(id, body, schema, o).catch((e: unknown) => {
        // A caller's abort says nothing about the server.
        if (noReply(e) && !o?.signal?.aborted) noteRest(false)
        return guard(e)
      }),
    get: (id, query, schema, o) =>
      raw.get(id, query, schema, o).catch((e: unknown) => {
        if (noReply(e) && !o?.signal?.aborted) noteRest(false)
        return guard(e)
      }),
    getPublic: (path) =>
      raw.getPublic(path).then(
        (r) => {
          noteRest(true)
          return r
        },
        (e: unknown) => {
          if (noReply(e)) noteRest(false)
          return guard(e)
        },
      ),
    probe: (id) => raw.probe(id).catch(guard),
  }
  const api = createApi({ http, scheduler, fields: createFieldGate() })
  const broker = createBrokerStatus({ api, conn })

  /**
   * Discovery at this profile's origin (device sign-in design 4.1), keyless, when the session
   * needs it (a refresh endpoint gone, a retry of a sign-in status). A device profile keeps
   * endpoints that changed and still pass 4.3, and the product discovery names. A reading never
   * changes the sign-in status by itself.
   */
  async function readAvailability(): Promise<DeviceAvailability> {
    const origin = profile.get().restOrigin
    const a = await readDiscovery(http, origin, { allowDevHosts: deps.allowDevHosts })
    if (profile.get().restOrigin !== origin) return a
    const named = discoveryProduct(a)
    if (named !== null && named !== profile.get().serverProduct) {
      await profile.update({ serverProduct: named })
    }
    const current = profile.get().auth
    if (a.kind === 'on' && !sameEndpoints(current.endpoints, a.endpoints)) {
      await profile.update({ auth: { ...current, endpoints: a.endpoints } })
    }
    return a
  }

  let versionRead: Promise<string | null> | null = null
  /** Services.serverVersion. */
  function serverVersion(): Promise<string | null> {
    const kept = () => profile.get().serverVersion
    if (disposed || session.isSignedOut() || !reachable()) return Promise.resolve(kept())
    versionRead ??= (async () => {
      const origin = profile.get().restOrigin
      const info = AppInfoSchema.safeParse((await http.getPublic(APP_INFO_PATH)).json)
      if (!info.success || profile.get().restOrigin !== origin) return kept()
      const named = normalizeVersion(info.data.version)
      if (named === '') return kept()
      if (named !== kept()) await profile.update({ serverVersion: named })
      return named
    })()
      // no answer (the request's own line is the client's): the version kept stands
      .catch(() => kept())
      .finally(() => {
        versionRead = null
      })
    return versionRead
  }

  const realtime: Realtime = createRealtime({
    url: () => profile.get().wsUrl,
    feedMode: () => profile.get().feedMode,
    auth: {
      token: (o?: { after?: string }) => session.socketToken(o),
      confirmRevocation: () => session.confirmRevocation(),
    },
    WebSocketImpl: deps.WebSocketImpl,
    lastFeedRetryAt: () => profile.get().lastFeedRetryAt,
    store,
    caps: wsCaps,
    isExchangeOpen,
    // S11: a BROKER_* code is not proof of logout; ping says.
    onBrokerError: () => broker.check(),
    on1012: () => {
      if (talking()) void broker.check()
    },
    onSilence: () => void broker.check(),
    // Nothing to catch up on: the chart's own history reads fill a gap.
    onResync: () => {},
    // Ruling 7: the in-memory profile reads the new mode at once.
    onPollingRetry: (ok) =>
      void profile.update({ lastFeedRetryAt: deps.now(), feedMode: ok ? 'live' : 'polling' }),
    // The TV has no network monitor: a failed socket always counts.
    isOnline: () => true,
    serverReachable: () => (rest && deps.now() - rest.at < REST_EVIDENCE_MS ? rest.replied : null),
    now: deps.now,
  })

  const polling = createPollingEngine({
    api,
    store,
    isLive: (ex, sym) => realtime.isLive(ex, sym),
    // A quote-only subscription carries no book: depth counts once the socket delivers it.
    isDepthLive: (ex, sym) =>
      realtime.isLive(ex, sym) && realtime.confirmedDepth(ex, sym) !== undefined,
    network: () => pollNetwork(profile.get().restOrigin),
    now: deps.now,
    isExchangeOpen,
  })

  // Chart sync (chart sync design 4.3): the device token for each read, a request only while
  // unlocked, talking and not signing out, a ban through the guard. The web's watchlists read on
  // the same terms (Milestone 3).
  const deviceBearer: BearerSource = {
    token: () => session.access('read'),
    rejected: (token) => session.rejected(token),
    accepted: (token) => session.accepted(token),
  }
  const canSend = () => !disposed && session.has() && !session.isLeaving() && talking()
  const onBan = (e: unknown) => {
    try {
      guard(e)
    } catch {}
  }
  const chartSync = createChartSyncController({
    profile: () => profile.get(),
    storage,
    platform: deps.chartSync ?? null,
    bearer: deviceBearer,
    canSend,
    onBan,
    now: deps.now,
    monotonicNow: deps.monotonicNow ?? deps.now,
  })
  // The web's watchlists (TV design 8): over chart sync's XMLHttpRequest, so a build without the
  // platform shows the default list; discovery when the profile holds no block.
  const watchlists = createWebWatchlists({
    profile: () => profile.get(),
    storage,
    xhr: deps.chartSync?.xhr ?? null,
    bearer: deviceBearer,
    canSend,
    onBan,
    readDiscovery: () => readAvailability(),
    now: deps.now,
    monotonicNow: deps.monotonicNow ?? deps.now,
  })

  /** The app revokes this device itself (device sign-in design 12.3, 12.4): nothing more goes out. */
  function quiet() {
    scheduler.halt(new ApiError({ kind: 'SignedOut', status: 0, endpoint: 'device-sign-in' }))
    realtime.stop()
    polling.setAppActive(false)
    syncRecheck()
  }
  /** The sign-out did not go ahead: as after a ban lifts, traffic starts again. */
  function resume() {
    if (disposed || session.isSignedOut()) return
    if (reachable()) scheduler.unhalt()
    syncPause()
    syncPolling()
    startFeed()
    syncRecheck()
    chartSync.poke()
    watchlists.poke()
    // What failed while quiet is stale.
    if (talking() && session.has()) void broker.check()
  }

  const signOut: SignOutSeam = {
    // The phone's AuthControl.revoke (core/auth/control.ts), with the TV's 'no_token'.
    async revokeAtServer() {
      session.leave()
      quiet()
      // Once any refresh in flight has stored its rotation: no other can start now.
      const token = await session.refreshToken()
      if (!token) return 'no_token'
      return wire.revoke(profile.get().auth.endpoints, token)
    },
    stay() {
      if (disposed || !session.isLeaving() || session.isSignedOut()) return
      session.stay()
      resume()
    },
  }

  /** B11: stale styling follows the feed, the broker session and how polling is doing. */
  const syncStale = () =>
    store.setStale(
      pricesStale(realtime.status().state, conn.getState().brokerSession, polling.health()),
    )

  conn.getState().set({
    ...CONNECTION_DEFAULTS,
    semiAutoSeen: conn.getState().semiAutoSeen,
    transport: transportOf(initial.restOrigin),
    feed: realtime.status().state,
  })
  const unsubs = [
    realtime.onStatus((st) => {
      conn.getState().set({ feed: st.state })
      syncStale()
    }),
    polling.onHealth(syncStale),
    session.subscribe(() => {
      const c = conn.getState()
      const signIn = session.status()
      const signInMessage = session.statusMessage()
      if (c.signIn !== signIn || c.signInMessage !== signInMessage) {
        c.set({ signIn, signInMessage })
      }
    }),
    conn.subscribe((st, prev) => {
      // The app's own sign-out is under way: nothing starts again until it ends or stays.
      if (session.isLeaving()) return
      // Design 10.2: a sign-in that stopped working stops the feed; back on, everything resumes.
      if (st.signIn !== 'ok' && prev.signIn === 'ok') realtime.stop()
      if (st.signIn === 'ok' && prev.signIn !== 'ok' && reachable()) {
        startFeed()
        if (session.has()) void broker.check()
      }
      if (st.brokerSession !== prev.brokerSession) {
        syncStale()
        syncPolling()
      }
      if (st.brokerSession === 'active' && prev.brokerSession !== 'active') startFeed()
      syncRecheck()
      // A ban lifted or a sign-in working again: a chart sync open (or a watchlists read) waiting
      // to talk may start.
      chartSync.poke()
      watchlists.poke()
    }),
    () => {
      disposed = true
      syncRecheck()
      chartSync.dispose()
      watchlists.dispose()
    },
  ]
  syncPause()
  syncStale()

  const lifecycle: Lifecycle = {
    async coldStart() {
      // Every group mount is an open (chart sync design 4.4): it fetches once unlocked and talking,
      // and so do the web's watchlists.
      chartSync.open('cold')
      watchlists.open('cold')
      let unlocked: boolean
      try {
        unlocked = await session.unlock()
      } catch (e) {
        // The secure store could not be read: nothing can be sent; the next open tries again.
        log.warn(TAG, 'could not read the stored sign-in', e)
        return
      }
      if (disposed) return
      if (!unlocked) {
        // No tokens are stored (the unlock has dropped the marker): sign in again.
        log.warn(TAG, 'no stored sign-in: to the server step')
        leave()
        return
      }
      syncPause()
      // A token can be had now: the open's fetch may start (chart sync design 4.3).
      chartSync.poke()
      watchlists.poke()
      if (!talking()) return
      realtime.start()
      realtime.setAppState(appActive ? 'active' : 'background')
      await broker.check()
      syncRecheck()
    },

    appState(next) {
      if (next !== 'active' && next !== 'background') return
      // Signed out: the group is leaving, and nothing may start again.
      if (disposed || session.isSignedOut()) return
      appActive = next === 'active'
      chartSync.appState(next)
      watchlists.appState(next)
      // The app's own sign-out is under way: what starts again is `signOut.stay()`'s to say.
      if (session.isLeaving()) return
      syncPause()
      realtime.setAppState(next)
      syncPolling()
      syncRecheck()
      if (!appActive || !session.has()) return
      void (async () => {
        // Design 10.2: a sign-in status is tried again once on each return to the foreground.
        if (conn.getState().signIn !== 'ok' && reachable()) await session.retrySignIn()
        // Ruling 6: no traffic at all while banned or while the sign-in does not work.
        if (!disposed && talking()) await broker.check()
      })().catch((e) => log.warn(TAG, 'the return to the foreground failed', e))
    },
  }

  const s: Services = {
    profile,
    storage,
    session,
    http,
    api,
    scheduler,
    realtime,
    store,
    polling,
    lifecycle,
    chartSync,
    watchlists,
    signOut,
    serverVersion,
  }
  disposers.set(s, () => {
    disposed = true
    for (const off of unsubs.splice(0)) off()
    session.lock()
    session.dispose()
  })
  return s
}

/** Stops the feed, the polls and every request, then drops the ticks and the tokens in memory. */
export function disposeServices(s: Services): void {
  disposers.get(s)?.()
  s.polling.setAppActive(false)
  s.realtime.stop()
  s.scheduler.halt(new Error('These services were disposed'))
  s.store.reset()
}

const PlatformContext = createContext<PlatformDeps | null>(null)

/**
 * The platform the app group builds its services from: the root layout provides `defaultAppDeps`.
 * A context rather than an import, so a test of the app group gives its fakes and nothing it
 * renders can reach a real server.
 */
export function PlatformProvider({
  value,
  children,
}: {
  value: PlatformDeps
  children: ReactNode
}) {
  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>
}

export function usePlatformDeps(): PlatformDeps {
  const d = useContext(PlatformContext)
  if (!d) throw new Error('PlatformProvider is missing')
  return d
}

const ServicesContext = createContext<Services | null>(null)

/**
 * The services, their chart sync for the chart screen (useChartSync, useChartSyncState), the
 * web's watchlists for the watchlist and the search (useWatchlists), and the feed, polling and
 * tick store the live hooks read (useLiveQuote, useQuote: Milestone 3, task 3a). The live hooks'
 * value is one object per container, so nothing under it re-renders when this does.
 */
export function ServicesProvider({ value, children }: { value: Services; children: ReactNode }) {
  const { realtime, polling, store } = value
  const live = useMemo<LiveServices>(
    () => ({ realtime, polling, store }),
    [realtime, polling, store],
  )
  return (
    <ServicesContext.Provider value={value}>
      <ChartSyncContext.Provider value={value.chartSync}>
        <WatchlistsContext.Provider value={value.watchlists}>
          <LiveContext.Provider value={live}>
            <TickStoreContext.Provider value={store}>{children}</TickStoreContext.Provider>
          </LiveContext.Provider>
        </WatchlistsContext.Provider>
      </ChartSyncContext.Provider>
    </ServicesContext.Provider>
  )
}

export function useServices(): Services {
  const s = useContext(ServicesContext)
  if (!s) throw new Error('ServicesProvider is missing')
  return s
}
