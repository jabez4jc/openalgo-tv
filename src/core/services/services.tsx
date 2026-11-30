// The services container (design 7.4): one per signed-in app group, built when it mounts and
// disposed when it unmounts. It owns the wiring between the layers: a ban stops all traffic, the
// app going to the background stops the feed and the polls, and the feed reports to the
// connection store. Every request and the live feed carry this device's tokens (device sign-in
// design 7-10).
//
// OpenAlgo TV: trimmed from openalgo-mobile's. No app lock (the session is unlocked at the cold
// start), no capability store (the feed's caps are `createWsCaps`, request fields are kept in
// memory), no query client, no books or order events (the feed never asks for orders), no
// minute-by-minute broker recheck and no re-probe. A broker error on the feed asks `ping`. It
// imports no native module: deps.ts binds those.
import { createContext, type ReactNode, useContext } from 'react'
import type { AppStateStatus } from 'react-native'
import type { DeviceAvailability, DeviceEndpoints } from '~/core/auth/contract'
import { discoveryProduct, readDiscovery } from '~/core/auth/discovery'
import { writeSignedOutNotice } from '~/core/auth/notice'
import { createDeviceSession, type DeviceSession } from '~/core/auth/session'
import { createTokenStore } from '~/core/auth/tokenStore'
import { createDeviceWire } from '~/core/auth/wire'
import {
  createProfileRepo,
  type ProfileAuth,
  profileProduct,
  type ServerProfile,
} from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import { pollNetwork } from '~/core/config/urlRules'
import type { SecureKV } from '~/core/credentials/secureKV'
import { createBrokerStatus } from '~/core/credentials/status'
import { createApi, type FieldGate, type KeyedApi } from '~/core/http/api'
import { createHttpClient, type HttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { createScheduler, type Scheduler } from '~/core/http/scheduler'
import { log } from '~/core/log/logger'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { createPollingEngine, type PollingEngine } from '~/core/realtime/polling'
import { pricesStale } from '~/core/realtime/staleness'
import { createTickStore, type TickStore } from '~/core/realtime/tickStore'
import { createWsCaps } from '~/core/realtime/wsCaps'
import { createRealtime, type Realtime, type WebSocketCtor } from '~/core/realtime/wsClient'
import { CONNECTION_DEFAULTS, markSemiAuto, transportOf, useConnection } from './connection'

const TAG = 'services'

/** Everything the app takes from the platform. `defaultAppDeps` (deps.ts) binds the native ones. */
export type AppDeps = {
  fetch: typeof fetch
  WebSocketImpl: WebSocketCtor
  secureKV: SecureKV
  kv: KV
  now: () => number
  allowDevHosts: boolean
  /**
   * This device's sign-in is over: the server ended it, or no tokens are stored. The tokens are
   * already deleted; the app group leaves for the server step. Called once.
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

export type Services = {
  profile: ProfileHandle
  /** The sign-in: this device's tokens, in memory from the cold start. Never shown or logged. */
  session: DeviceSession
  http: HttpClient
  api: KeyedApi
  scheduler: Scheduler
  realtime: Realtime
  store: TickStore
  polling: PollingEngine
  lifecycle: Lifecycle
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
    }),
  ]
  syncPause()
  syncStale()

  const lifecycle: Lifecycle = {
    async coldStart() {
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
      if (!talking()) return
      realtime.start()
      realtime.setAppState(appActive ? 'active' : 'background')
      await broker.check()
    },

    appState(next) {
      if (next !== 'active' && next !== 'background') return
      // Signed out: the group is leaving, and nothing may start again.
      if (disposed || session.isSignedOut()) return
      appActive = next === 'active'
      syncPause()
      realtime.setAppState(next)
      syncPolling()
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
    session,
    http,
    api,
    scheduler,
    realtime,
    store,
    polling,
    lifecycle,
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

export function ServicesProvider({ value, children }: { value: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>
}

export function useServices(): Services {
  const s = useContext(ServicesContext)
  if (!s) throw new Error('ServicesProvider is missing')
  return s
}
