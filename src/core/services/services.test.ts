// The TV's services container (trimmed from the phone's): one device session, the HTTP client and
// the API over it, the live feed with its polling fallback, chart sync, the minute broker check,
// Settings' sign-out through this session, and the app's lifecycle. Against the in-memory OpenAlgo
// with device sign-in; tokens are made at run time.
import { act, renderHook } from '@testing-library/react-native'
import { createElement, type ReactNode, useContext } from 'react'
import type { DeviceEndpoints } from '~/core/auth/contract'
import { SIGNED_OUT_NOTICE_KEY } from '~/core/auth/notice'
import { LONG_BACKGROUND_MS, OPEN_WAIT_MS, useChartSync } from '~/core/chartsync/contract'
import { testFiles } from '~/core/chartsync/testFiles'
import { createProfileRepo, type ProfileAuth, type ServerProfile } from '~/core/config/profile'
import type { XhrLike } from '~/core/http/conditional'
import { LiveContext } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useConnection } from '~/core/services/connection'
import { DEFAULT_LIST, useWatchlists } from '~/core/watchlists/contract'
import { HistorySchema } from '~/market/chart/schemas'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import server2039 from '../../../test/fixtures/openalgo-2.0.3.9/server.json'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import type { Route } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, wsError } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  type AppDeps,
  BROKER_RECHECK_MS,
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from './services'

const ORIGIN = 'https://algo.example.com'
const WS_URL = 'wss://algo.example.com/ws'
const PID = 'p0123456789ab'
/** The account's own API key, which the server's gate puts in for the token: never the TV's. */
const ACCOUNT_KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 30, 4, 30)

const CS = {
  version: 1,
  state: `${ORIGIN}/chart-sync/api/state`,
  modules: `${ORIGIN}/chart-sync/api/modules/`,
  instrument: `${ORIGIN}/chart-sync/api/instrument`,
}
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:charts'],
  websocket: { url: WS_URL, reachableFromNetwork: true },
}
const PING_OK = {
  status: 200,
  body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
}
/** Ping on a device whose account's broker is logged out: the gate's key is refused. */
const LOGGED_OUT = { status: 403, body: { status: 'error', message: 'Invalid openalgo apikey' } }
const ETAG = '"cs1-00000000000000000000000000000042"'
/** OpenAlgo 2.0.3.9's watchlists block, as a sign-in on that server keeps it (design 8). */
const WL = { version: 1, lists: `${ORIGIN}/watchlist/api/device/lists` }
const WL_ETAG = '"wl1-0000000000000000000000000000000a"'
/** The web's lists as the device route sends them. */
const WEB_LISTS = [
  { id: 3, name: 'Banks', items: [{ symbol: 'HDFCBANK', exchange: 'NSE' }] },
  { id: 4, name: 'F&O', items: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX' }] },
]

/**
 * The chart sync routes behind XMLHttpRequest: the fixture, 304 on its ETag, modules by hash; and
 * the web's watchlists (OpenAlgo 2.0.3.9), 304 on theirs.
 */
function chartSyncServer() {
  const requests: { url: string; headers: Record<string, string> }[] = []
  const xhr = (): XhrLike => {
    const headers: Record<string, string> = {}
    const res: Record<string, string> = { 'content-type': 'application/json', etag: ETAG }
    const x: XhrLike & { url: string } = {
      url: '',
      readyState: 0,
      status: 0,
      responseText: '',
      responseType: '',
      withCredentials: true,
      timeout: 0,
      onreadystatechange: null,
      onprogress: null,
      onload: null,
      onerror: null,
      ontimeout: null,
      onabort: null,
      open(_m, url) {
        x.url = url
      },
      setRequestHeader(k, v) {
        headers[k] = v
      },
      getResponseHeader: (k) => res[k.toLowerCase()] ?? null,
      abort() {},
      send() {
        requests.push({ url: x.url, headers: { ...headers } })
        if (x.url === WL.lists) {
          const same = headers['If-None-Match'] === WL_ETAG
          res.etag = WL_ETAG
          void Promise.resolve().then(() => {
            ;(x as { status: number }).status = same ? 304 : 200
            ;(x as { responseText: string }).responseText = same
              ? ''
              : JSON.stringify({ version: 1, lists: WEB_LISTS })
            x.onload?.()
          })
          return
        }
        const state = x.url.startsWith(`${CS.state}?`)
        const notModified = state && headers['If-None-Match'] === ETAG
        void Promise.resolve().then(() => {
          ;(x as { status: number }).status = notModified ? 304 : state ? 200 : 404
          ;(x as { responseText: string }).responseText =
            state && !notModified ? JSON.stringify({ status: 'success', data: fixture.data }) : ''
          x.onload?.()
        })
      },
    }
    return x
  }
  return {
    xhr: jest.fn(xhr),
    requests,
    stateReads: () => requests.filter((r) => r.url.startsWith(CS.state)).length,
    listReads: () => requests.filter((r) => r.url === WL.lists).length,
  }
}
const HISTORY_OK = {
  status: 200,
  body: {
    status: 'success',
    data: [{ timestamp: 1764474300, open: 100, high: 101, low: 99, close: 100.5, volume: 10 }],
  },
}
const HISTORY_BODY = {
  symbol: 'SBIN',
  exchange: 'NSE',
  interval: '5m',
  start_date: '2026-11-30',
  end_date: '2026-11-30',
}

const made: Services[] = []

type SetupOptions = {
  /**
   * Discovery named chart sync, and the TV binds its files and XMLHttpRequest. The sign-in's
   * endpoints then hold the watchlists block too (a 2.0.3.9 server), unless `watchlists` is false.
   */
  chartSync?: boolean
  /** False: the sign-in was made on a server without the watchlists block (2.0.3.8). */
  watchlists?: boolean
  /** What ping answers (the broker check). */
  ping?: Route
  /** The live feed's address; null: the TV polls. */
  wsUrl?: string | null
  /** Wraps the fake OpenAlgo's fetch (a revoke or a refresh the test holds). */
  wrap?: (f: typeof fetch) => typeof fetch
  /** More of the fake OpenAlgo's routes (its app-info). */
  routes?: Record<string, Route>
}

function setup(o: SetupOptions = {}) {
  const wsUrl = o.wsUrl === undefined ? WS_URL : o.wsUrl
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    apiKey: ACCOUNT_KEY,
    now: () => Date.now(),
    wsUrl,
    scopesSupported: ['read:market', 'read:charts'],
    routes: {
      'POST /api/v1/ping': o.ping ?? PING_OK,
      'POST /api/v1/history': HISTORY_OK,
      ...o.routes,
    },
  })
  const grant = fake.signIn(['read:market', 'read:charts'])
  const auth: ProfileAuth = {
    deviceName: 'OpenAlgo TV (Shield)',
    deviceId: grant.device_id,
    scopes: ['read:market', 'read:charts'],
    endpoints: {
      ...E,
      websocket: { url: wsUrl, reachableFromNetwork: true },
      ...(o.chartSync ? { chartSync: CS } : {}),
      ...(o.chartSync && o.watchlists !== false ? { watchlists: WL } : {}),
    },
    signedInAt: T0,
  }
  const profile: ServerProfile & { auth: ProfileAuth } = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl,
    feedMode: 'live',
    httpWarningAcked: false,
    serverVersion: '2.0.3.8',
    serverProduct: 'web',
    broker: null,
    createdAt: T0,
    lastFeedRetryAt: null,
    auth,
  }
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
    [`oa.${PID}.hasDevice`]: '1',
  })
  const secure = memoryKV({
    [`oa.${PID}.device`]: JSON.stringify({
      v: 1,
      refresh: grant.refresh_token,
      access: grant.access_token,
      accessExpiresInS: 900,
      accessReceivedAt: Date.now(),
    }),
  })
  const ws = fakeSockets()
  const onSignedOut = jest.fn()
  const cs = chartSyncServer()
  const files = testFiles()
  const deps: AppDeps = {
    fetch: o.wrap ? o.wrap(fake.fetch) : fake.fetch,
    WebSocketImpl: ws.WebSocketImpl,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    allowDevHosts: false,
    ...(o.chartSync ? { chartSync: { files, xhr: cs.xhr, os: 'android' } } : {}),
    onSignedOut,
  }
  const s = createServices(profile, deps)
  made.push(s)
  return { s, fake, grant, kv, secure, ws, deps, onSignedOut, cs, files }
}

/** Every frame any socket of `h` sent, parsed. */
const allFrames = (h: ReturnType<typeof setup>) => h.ws.sockets.flatMap((s) => s.frames())

const flush = () => jest.advanceTimersByTimeAsync(0)

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => {
  for (const s of made.splice(0)) disposeServices(s)
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('coldStart() unlocks the session and opens the socket; the auth frame is the token, no key', async () => {
  const h = setup()
  expect(h.s.session.has()).toBe(false)
  expect(h.ws.sockets).toHaveLength(0)
  await h.s.lifecycle.coldStart()
  await flush()
  expect(h.s.session.has()).toBe(true)
  const sock = h.ws.last()
  expect(sock.url).toBe(WS_URL)
  sock.serverOpen()
  expect(sock.frames()).toEqual([{ action: 'authenticate', access_token: h.grant.access_token }])
  expect(sock.sent.join('\n')).not.toMatch(/api_?key/i)
  expect(sock.sent.join('\n')).not.toContain(ACCOUNT_KEY)
  sock.serverSend({ ...AUTH_OK, auth_method: 'device' })
  await flush()
  expect(h.s.realtime.status().state).toBe('live')
  expect(useConnection.getState().feed).toBe('live')
  // the broker check is a ping with the token, never the account's key
  expect(useConnection.getState().brokerSession).toBe('active')
  expect(h.fake.stats.lastAuth.ping).toBe('bearer')
  expect(h.fake.sentAnywhere(ACCOUNT_KEY)).toBe(false)
})

test('no order subscribe frame is ever sent (Review Focus 5)', async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  h.ws.last().serverOpen()
  h.ws.last().serverSend(AUTH_OK)
  h.s.realtime.acquire({ exchange: 'NSE', symbol: 'SBIN', mode: 2 })
  await jest.advanceTimersByTimeAsync(200)
  // a dropped socket and a broker's re-login (1012): every connection asks the same, and pings
  h.ws.last().serverClose(1006)
  await jest.advanceTimersByTimeAsync(1_000)
  await flush()
  h.ws.last().serverOpen()
  h.ws.last().serverSend(AUTH_OK)
  h.ws.last().serverClose(1012)
  await flush()
  h.ws.last().serverOpen()
  h.ws.last().serverSend(AUTH_OK)
  await jest.advanceTimersByTimeAsync(25_000)
  expect(h.ws.sockets).toHaveLength(3)
  for (const sock of h.ws.sockets) expect(sock.actions()).toContain('subscribe')
  const actions = new Set(allFrames(h).map((f) => f.action))
  expect([...actions].sort()).toEqual(['authenticate', 'ping', 'subscribe'])
  expect(actions.has('subscribe_orders')).toBe(false)
  for (const sock of h.ws.sockets) expect(sock.sent.join('\n')).not.toMatch(/api_?key/i)
})

test("appState('background') stops polling registration and appState('active') resumes it", async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  const run = jest.fn()
  h.s.polling.register({ kind: 'custom', intervalMs: () => 1_000, run }, true)
  await jest.advanceTimersByTimeAsync(1_000)
  expect(run).toHaveBeenCalledTimes(1)
  expect(h.s.polling.stats().loops).toBe(1)

  h.s.lifecycle.appState('background')
  expect(h.s.polling.stats().loops).toBe(0)
  expect(h.s.scheduler.stats().paused).toBe(true)
  await jest.advanceTimersByTimeAsync(10_000)
  expect(run).toHaveBeenCalledTimes(1)

  h.s.lifecycle.appState('active')
  expect(h.s.polling.stats().loops).toBe(1)
  expect(h.s.scheduler.stats().paused).toBe(false)
  await jest.advanceTimersByTimeAsync(1_000)
  expect(run).toHaveBeenCalledTimes(2)
})

test('in the background the socket closes after 30 s; back in front it opens again', async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  h.ws.last().serverOpen()
  h.ws.last().serverSend(AUTH_OK)
  h.s.lifecycle.appState('background')
  await jest.advanceTimersByTimeAsync(30_000)
  expect(h.ws.last().closeCode).toBe(1000)
  expect(h.ws.sockets).toHaveLength(1)
  h.s.lifecycle.appState('active')
  await flush()
  expect(h.ws.sockets).toHaveLength(2)
})

test('a history call answered 401 invalid_token refreshes once and retries', async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  h.fake.control.failNext.set('/api/v1/history', {
    status: 401,
    body: { status: 'error', message: 'Invalid token.', error: 'invalid_token' },
  })
  const r = await h.s.api.call('history', HISTORY_BODY, HistorySchema)
  expect(r.rows).toHaveLength(1)
  expect(h.fake.stats.refreshes).toBe(1)
  const sent = h.fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/history'))
  expect(sent).toHaveLength(2)
  expect(sent[0]?.headers.authorization).toBe(`Bearer ${h.grant.access_token}`)
  expect(sent[1]?.headers.authorization).toMatch(/^Bearer /)
  expect(sent[1]?.headers.authorization).not.toBe(sent[0]?.headers.authorization)
  expect(h.fake.stats.lastAuth.history).toBe('bearer')
  // the renewed sign-in is stored before it is used
  const stored = JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}')
  expect(stored.refresh).not.toBe(h.grant.refresh_token)
  expect(h.onSignedOut).not.toHaveBeenCalled()
})

test('a sign-in status of revoked stops the feed and calls deps.onSignedOut once', async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  const sock = h.ws.last()
  sock.serverOpen()
  sock.serverSend(AUTH_OK)
  await flush()
  expect(h.s.realtime.status().state).toBe('live')
  // signed out on the web's Connected devices page
  h.fake.revokeAll()
  const e = await h.s.api.call('history', HISTORY_BODY, HistorySchema).catch((x: unknown) => x)
  expect(e).toMatchObject({ kind: 'SignedOut' })
  expect(h.s.realtime.status().state).toBe('stopped')
  expect(sock.closeCode).toBe(1000)
  expect(h.onSignedOut).toHaveBeenCalledTimes(1)
  expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
  expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
  // the server's own close after it, and any later request, change nothing
  sock.serverClose(4403)
  await flush()
  const before = h.fake.fetch.calls.length
  await expect(h.s.api.call('history', HISTORY_BODY, HistorySchema)).rejects.toMatchObject({
    kind: 'SignedOut',
  })
  expect(h.fake.fetch.calls.length).toBe(before)
  expect(h.onSignedOut).toHaveBeenCalledTimes(1)
  expect(h.ws.sockets).toHaveLength(1)
})

// Final review (task 10 carry): only Settings' sign-out deleted chart sync's copy and the TV's
// desk. A sign-in the server ended, or a cold start with no stored tokens, left both for the next
// sign-in to the same profile (another account, perhaps) to be shown.
describe('a sign-in that ends without Settings forgets the chart (final review)', () => {
  const DESK = `oa.${PID}.chartTvDesk`
  const RECORD = `oa.${PID}.chartSync`
  async function seeded() {
    const h = setup({ chartSync: true })
    await h.files.write('document', `chart-sync/${PID}/state.json`, '{"revision":42}')
    await h.files.write('cache', `chart-sync/${PID}/modules/${'a'.repeat(64)}`, 'study')
    h.kv.data.set(RECORD, '{"v":1}')
    h.kv.data.set(DESK, JSON.stringify({ v: 1, signIn: T0 }))
    return h
  }
  const forgotten = async (h: Awaited<ReturnType<typeof seeded>>) => {
    expect(await h.files.list('document', `chart-sync/${PID}`)).toEqual([])
    expect(await h.files.list('cache', `chart-sync/${PID}/modules`)).toEqual([])
    expect(h.kv.data.has(RECORD)).toBe(false)
    expect(h.kv.data.has(DESK)).toBe(false)
  }

  test('the server ends it: the copy, its record and the desk go before the server step', async () => {
    const h = await seeded()
    await h.s.lifecycle.coldStart()
    await flush()
    h.fake.revokeAll()
    await h.s.api.call('history', HISTORY_BODY, HistorySchema).catch(() => {})
    await flush()
    expect(h.onSignedOut).toHaveBeenCalledTimes(1)
    await forgotten(h)
  })

  test('no tokens are stored at a cold start: the same', async () => {
    const h = await seeded()
    h.secure.data.clear()
    await h.s.lifecycle.coldStart()
    await flush()
    expect(h.onSignedOut).toHaveBeenCalledTimes(1)
    await forgotten(h)
  })
})

test('disposeServices closes the socket and nothing opens again', async () => {
  const h = setup()
  await h.s.lifecycle.coldStart()
  await flush()
  const sock = h.ws.last()
  sock.serverOpen()
  sock.serverSend(AUTH_OK)
  made.splice(made.indexOf(h.s), 1)
  disposeServices(h.s)
  expect(sock.closeCode).toBe(1000)
  expect(h.s.session.has()).toBe(false)
  await jest.advanceTimersByTimeAsync(30 * 60_000)
  expect(h.ws.sockets).toHaveLength(1)
  expect(h.onSignedOut).not.toHaveBeenCalled()
})

test('a profile with no stored tokens goes to the server step, opening nothing', async () => {
  const h = setup()
  h.secure.data.clear()
  await h.s.lifecycle.coldStart()
  await flush()
  expect(h.onSignedOut).toHaveBeenCalledTimes(1)
  expect(h.ws.sockets).toHaveLength(0)
  expect(h.fake.fetch.calls).toHaveLength(0)
})

describe('chart sync in the services (chart sync design 4.3, 4.4)', () => {
  test("coldStart calls chartSync.open('cold'): it fetches with the token right after the unlock, and applies", async () => {
    const h = setup({ chartSync: true })
    // the stored sign-in is read slowly, so the open is already waiting to talk when it lands
    const read = h.secure.get.bind(h.secure)
    h.secure.get = async (key) => {
      await new Promise((r) => setTimeout(r, 50))
      return read(key)
    }
    const open = jest.spyOn(h.s.chartSync, 'open')
    const started = h.s.lifecycle.coldStart()
    expect(open).toHaveBeenCalledWith('cold')
    await flush()
    expect(h.cs.xhr).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(50)
    await started
    // the unlock let the waiting open go: it never stalls waiting to talk
    await h.s.chartSync.idle()
    expect(h.cs.stateReads()).toBe(1)
    expect(h.cs.requests[0]?.headers.Authorization).toBe(`Bearer ${h.grant.access_token}`)
    for (const r of h.cs.requests) expect(JSON.stringify(r)).not.toMatch(/apikey|api_key/i)
    expect(h.s.chartSync.getState()).toMatchObject({
      epoch: 1,
      status: { kind: 'synced', asOf: null },
    })
    expect((await h.s.chartSync.prepareGrid())?.setup.revision).toBe(42)
  })

  test('appState passes each change to chartSync.appState: back after 120 s applies again', async () => {
    const h = setup({ chartSync: true, wsUrl: null })
    await h.s.lifecycle.coldStart()
    await h.s.chartSync.idle()
    const appState = jest.spyOn(h.s.chartSync, 'appState')
    h.s.lifecycle.appState('background')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    h.s.lifecycle.appState('active')
    expect(appState.mock.calls).toEqual([['background'], ['active']])
    await h.s.chartSync.idle()
    expect(h.cs.stateReads()).toBe(2)
    expect(h.s.chartSync.getState().epoch).toBe(2)
  })

  test('an open held while banned starts when the ban lifts (a connection change pokes it)', async () => {
    const h = setup({ chartSync: true, wsUrl: null })
    await h.s.lifecycle.coldStart()
    await h.s.chartSync.idle()
    useConnection.getState().set({ banned: 'text' })
    h.s.lifecycle.appState('background')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    h.s.lifecycle.appState('active')
    await flush()
    expect(h.cs.stateReads()).toBe(1)
    useConnection.getState().set({ banned: null })
    await h.s.chartSync.idle()
    expect(h.cs.stateReads()).toBe(2)
    expect(h.s.chartSync.getState().epoch).toBe(2)
  })

  test('a server without chart sync sends nothing', async () => {
    const h = setup({ chartSync: false })
    await h.s.lifecycle.coldStart()
    await h.s.chartSync.idle()
    expect(h.cs.xhr).not.toHaveBeenCalled()
    expect(h.s.chartSync.getState().status).toEqual({ kind: 'off' })
  })

  test('dispose stops it: an open still waiting for the unlock never sends', async () => {
    const h = setup({ chartSync: true })
    h.s.chartSync.open('cold')
    made.splice(made.indexOf(h.s), 1)
    disposeServices(h.s)
    await h.s.chartSync.idle()
    expect(h.cs.xhr).not.toHaveBeenCalled()
  })

  test('ServicesProvider provides Services.chartSync as the chart screen reads it', async () => {
    const h = setup({ chartSync: true })
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ServicesProvider, { value: h.s, children })
    const { result } = await renderHook(() => useChartSync(), { wrapper })
    expect(result.current).toBe(h.s.chartSync)
  })
})

// Milestone 3, task 3a: the watchlist and the option chain read their quotes through the phone's
// live hooks, from this container's feed, polling and tick store.
describe('the live hooks in the services (Milestone 3, task 3a)', () => {
  test("under ServicesProvider, useContext(LiveContext) is the services' {realtime, polling, store}, and the same object after a re-render", async () => {
    const h = setup()
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ServicesProvider, { value: h.s, children })
    const { result, rerender } = await renderHook(
      () => ({ live: useContext(LiveContext), store: useContext(TickStoreContext) }),
      { wrapper },
    )
    const first = result.current.live
    expect(first).toEqual({ realtime: h.s.realtime, polling: h.s.polling, store: h.s.store })
    expect(first?.realtime).toBe(h.s.realtime)
    expect(first?.polling).toBe(h.s.polling)
    expect(first?.store).toBe(h.s.store)
    expect(result.current.store).toBe(h.s.store)
    await rerender({})
    expect(result.current.live).toBe(first)
    expect(result.current.store).toBe(h.s.store)
  })
})

// Milestone 3, task 2: the web's watchlists are read on every app open beside chart sync, with the
// same token, the same sending rules and the same end.
describe('the web watchlists in the services (Milestone 3, design 8)', () => {
  const KEY = `oa.${PID}.webWatchlists`
  const DISCOVERY = `${ORIGIN}/.well-known/openalgo-device`
  const discoveryReads = (h: ReturnType<typeof setup>) =>
    h.fake.fetch.calls.filter((c) => c.url === DISCOVERY).length
  /** The 2.0.3.9 discovery document at this origin, with both blocks. */
  const DOC_2039 = {
    device_sign_in: true,
    device_auth_version: 1,
    openalgo_version: '2.0',
    device_authorization_endpoint: `${ORIGIN}/oauth/device/code`,
    token_endpoint: `${ORIGIN}/oauth/device/token`,
    revocation_endpoint: `${ORIGIN}/oauth/device/revoke`,
    verification_uri: `${ORIGIN}/device`,
    clients_supported: ['openalgo-mobile', 'openalgo-tv'],
    scopes_supported: ['read:market', 'read:charts'],
    api_bearer: true,
    websocket: { url: WS_URL, auth_field: 'access_token', reachable_from_network: true },
    chart_sync: {
      version: 1,
      state_endpoint: CS.state,
      module_endpoint: CS.modules,
      instrument_endpoint: CS.instrument,
    },
    watchlists: { version: 1, lists_endpoint: WL.lists },
  }

  test('coldStart() reads the lists once, with the token, and shows them', async () => {
    const h = setup({ chartSync: true })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    expect(h.cs.listReads()).toBe(1)
    const read = h.cs.requests.find((r) => r.url === WL.lists)
    expect(read?.headers.Authorization).toBe(`Bearer ${h.grant.access_token}`)
    expect(JSON.stringify(read)).not.toMatch(/apikey|api_key/i)
    expect(h.s.watchlists.getState().view).toEqual({
      kind: 'lists',
      source: 'web',
      lists: [
        { id: '3', name: 'Banks', items: [{ exchange: 'NSE', symbol: 'HDFCBANK' }] },
        { id: '4', name: 'F&O', items: [{ exchange: 'NSE_INDEX', symbol: 'NIFTY' }] },
      ],
      note: null,
    })
    // nothing asked discovery: the sign-in holds the block
    expect(discoveryReads(h)).toBe(0)
    const kept = h.kv.data.get(KEY) ?? ''
    expect(kept).toContain('"wl1-')
    expect(kept).not.toContain(h.grant.access_token)
    expect(kept).not.toContain(h.grant.refresh_token)
  })

  test('a long background reads them again (a 304); a short one does not', async () => {
    const h = setup({ chartSync: true, wsUrl: null })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    const appState = jest.spyOn(h.s.watchlists, 'appState')
    h.s.lifecycle.appState('background')
    await jest.advanceTimersByTimeAsync(60_000)
    h.s.lifecycle.appState('active')
    await h.s.watchlists.idle()
    expect(h.cs.listReads()).toBe(1)
    h.s.lifecycle.appState('background')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    h.s.lifecycle.appState('active')
    await h.s.watchlists.idle()
    expect(appState.mock.calls).toEqual([['background'], ['active'], ['background'], ['active']])
    expect(h.cs.listReads()).toBe(2)
    expect(h.cs.requests.filter((r) => r.url === WL.lists)[1]?.headers['If-None-Match']).toBe(
      WL_ETAG,
    )
  })

  test('a read held while banned goes out when the ban lifts', async () => {
    const h = setup({ chartSync: true, wsUrl: null })
    useConnection.getState().set({ banned: 'text' })
    await h.s.lifecycle.coldStart()
    await flush()
    expect(h.cs.listReads()).toBe(0)
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(h.s.watchlists.getState().view).toMatchObject({
      source: 'default',
      note: 'unreachable',
    })
    useConnection.getState().set({ banned: null })
    await h.s.watchlists.idle()
    expect(h.cs.listReads()).toBe(1)
    expect(h.s.watchlists.getState().view).toMatchObject({ source: 'web', note: null })
  })

  test('signed in on 2.0.3.8, the server since upgraded to 2.0.3.9: the next app open reads discovery once, then the web lists', async () => {
    const h = setup({ chartSync: true, watchlists: false, wsUrl: WS_URL })
    h.fake.control.failNext.set('/.well-known/openalgo-device', { status: 200, body: DOC_2039 })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    expect(discoveryReads(h)).toBe(1)
    expect(h.cs.listReads()).toBe(1)
    expect(h.s.watchlists.getState().view).toMatchObject({ source: 'web', note: null })
    // the profile now holds the block: the next open asks discovery nothing
    expect(h.s.profile.get().auth.endpoints.watchlists).toEqual(WL)
    expect((await createProfileRepo(h.kv).load())?.auth?.endpoints.watchlists).toEqual(WL)
    h.s.lifecycle.appState('background')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    h.s.lifecycle.appState('active')
    await h.s.watchlists.idle()
    expect(discoveryReads(h)).toBe(1)
    expect(h.cs.listReads()).toBe(2)
  })

  test('a 2.0.3.8 server (discovery names no watchlists): one discovery read, the default list with old_server, and no list read', async () => {
    const h = setup({ chartSync: true, watchlists: false })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    expect(discoveryReads(h)).toBe(1)
    expect(h.cs.listReads()).toBe(0)
    expect(h.s.watchlists.getState().view).toEqual({
      kind: 'lists',
      source: 'default',
      lists: [DEFAULT_LIST],
      note: 'old_server',
    })
  })

  test('a build without the platform (no XMLHttpRequest): the default list, nothing asked', async () => {
    const h = setup({ chartSync: false })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    expect(h.s.watchlists.getState().view).toMatchObject({ source: 'default', note: null })
    expect(discoveryReads(h)).toBe(0)
    expect(h.cs.xhr).not.toHaveBeenCalled()
  })

  test('a sign-in the server ended runs watchlists.forget(): the copy goes before the server step', async () => {
    const h = setup({ chartSync: true })
    const forget = jest.spyOn(h.s.watchlists, 'forget')
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    expect(h.kv.data.has(KEY)).toBe(true)
    h.fake.revokeAll()
    await h.s.api.call('history', HISTORY_BODY, HistorySchema).catch(() => {})
    await flush()
    expect(h.onSignedOut).toHaveBeenCalledTimes(1)
    expect(forget).toHaveBeenCalledTimes(1)
    expect(h.kv.data.has(KEY)).toBe(false)
  })

  test('no tokens stored at a cold start: the copy goes too', async () => {
    const h = setup({ chartSync: true })
    h.kv.data.set(KEY, JSON.stringify({ v: 1, signIn: T0, etag: null, lists: [], fetchedAt: T0 }))
    h.secure.data.clear()
    await h.s.lifecycle.coldStart()
    await flush()
    expect(h.onSignedOut).toHaveBeenCalledTimes(1)
    expect(h.kv.data.has(KEY)).toBe(false)
    expect(h.cs.listReads()).toBe(0)
  })

  test('disposeServices stops it: an open still waiting for the unlock never sends', async () => {
    const h = setup({ chartSync: true })
    h.s.watchlists.open('cold')
    made.splice(made.indexOf(h.s), 1)
    disposeServices(h.s)
    await h.s.watchlists.idle()
    expect(h.cs.listReads()).toBe(0)
  })

  test("under ServicesProvider, useWatchlists() gives the controller's state, and setShown reaches it", async () => {
    const h = setup({ chartSync: true })
    await h.s.lifecycle.coldStart()
    await h.s.watchlists.idle()
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ServicesProvider, { value: h.s, children })
    const { result } = await renderHook(() => useWatchlists(), { wrapper })
    expect(result.current.view).toBe(h.s.watchlists.getState().view)
    expect(result.current.shown).toBeNull()
    await act(async () => result.current.setShown('4'))
    expect(h.s.watchlists.getState().shown).toBe('4')
    expect(result.current.shown).toBe('4')
  })
})

describe('the minute broker check (ruling M2-R6, owner 2026-11-28)', () => {
  const pings = (h: ReturnType<typeof setup>) =>
    h.fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/ping')).length

  test('a TV left on across 03:00: one ping a minute while logged out and in front; the morning login brings the feed back and ends the checks', async () => {
    let brokerIn = true
    const h = setup({ ping: () => (brokerIn ? PING_OK : LOGGED_OUT) })
    await h.s.lifecycle.coldStart()
    await flush()
    const sock = h.ws.last()
    sock.serverOpen()
    sock.serverSend(AUTH_OK)
    await flush()
    expect(useConnection.getState()).toMatchObject({ feed: 'live', brokerSession: 'active' })
    // 03:00 IST: the feed says the broker is gone, and ping agrees
    brokerIn = false
    sock.serverSend(wsError('BROKER_ERROR', 'No broker configuration found for user'))
    await flush()
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    const n = pings(h)
    const sockets = h.ws.sockets.length
    for (let m = 1; m <= 5; m++) {
      await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
      expect(pings(h)).toBe(n + m)
      expect(useConnection.getState().brokerSession).toBe('logged_out')
    }
    for (const c of h.fake.fetch.calls.filter((x) => x.url.endsWith('/api/v1/ping'))) {
      expect(c.headers.authorization).toMatch(/^Bearer /)
    }
    expect(h.fake.sentAnywhere(ACCOUNT_KEY)).toBe(false)
    // 8 a.m.: the trader logs in to the broker on the web; the next minute's check sees it
    brokerIn = true
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(useConnection.getState().brokerSession).toBe('active')
    expect(h.ws.sockets.length).toBeGreaterThan(sockets)
    h.ws.last().serverOpen()
    h.ws.last().serverSend(AUTH_OK)
    await flush()
    expect(useConnection.getState().feed).toBe('live')
    const done = pings(h)
    await jest.advanceTimersByTimeAsync(3 * BROKER_RECHECK_MS)
    expect(pings(h)).toBe(done)
    expect(h.onSignedOut).not.toHaveBeenCalled()
  })

  test('it stops in the background and runs again in front', async () => {
    const h = setup({ ping: LOGGED_OUT, wsUrl: null })
    await h.s.lifecycle.coldStart()
    await flush()
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    h.s.lifecycle.appState('background')
    const n = pings(h)
    await jest.advanceTimersByTimeAsync(3 * BROKER_RECHECK_MS)
    expect(pings(h)).toBe(n)
    // the return checks at once, then once a minute again
    h.s.lifecycle.appState('active')
    await flush()
    expect(pings(h)).toBe(n + 1)
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(pings(h)).toBe(n + 2)
  })

  test('disposeServices ends it', async () => {
    const h = setup({ ping: LOGGED_OUT, wsUrl: null })
    await h.s.lifecycle.coldStart()
    await flush()
    made.splice(made.indexOf(h.s), 1)
    disposeServices(h.s)
    const n = pings(h)
    await jest.advanceTimersByTimeAsync(5 * BROKER_RECHECK_MS)
    expect(pings(h)).toBe(n)
  })
})

describe("Settings' sign-out through this session (ruling M2-R5)", () => {
  const ROTATION = /(?:^|&)grant_type=refresh_token(?:&|$)/

  test('revokeAtServer quietens the session first: the 4403 close OpenAlgo sends with the revoke signs nothing out', async () => {
    let onRevoke = () => {}
    const h = setup({
      wrap: (f) => async (input, init) => {
        const r = await f(input, init)
        if (String(input).endsWith('/oauth/device/revoke')) onRevoke()
        return r
      },
    })
    await h.s.lifecycle.coldStart()
    await flush()
    const sock = h.ws.last()
    sock.serverOpen()
    sock.serverSend(AUTH_OK)
    await flush()
    expect(h.s.realtime.status().state).toBe('live')
    onRevoke = () => sock.serverClose(4403)
    expect(await h.s.signOut.revokeAtServer()).toBe('revoked')
    await jest.advanceTimersByTimeAsync(60_000)
    expect(h.fake.grants()[0]?.revoked).toBe(true)
    expect(h.onSignedOut).not.toHaveBeenCalled()
    expect(h.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    expect(h.fake.stats.refreshes).toBe(0)
    // nothing more goes to the server before the wipe
    expect(h.s.realtime.status().state).toBe('stopped')
    expect(h.ws.sockets).toHaveLength(1)
    const before = h.fake.fetch.calls.length
    await expect(h.s.api.call('history', HISTORY_BODY, HistorySchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    expect(h.fake.fetch.calls.length).toBe(before)
    await h.s.session.wipe()
    expect([...h.secure.data.keys()]).toEqual([])
  })

  test('with a refresh in flight the revoke waits for it and carries the newest refresh token', async () => {
    let hold = false
    let release = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    const h = setup({
      wsUrl: null,
      wrap: (f) => async (input, init) => {
        if (hold && ROTATION.test(String(init?.body))) await held
        return f(input, init)
      },
    })
    await h.s.lifecycle.coldStart()
    await flush()
    // the access token lapses on the server: the next read's 401 starts a refresh, held
    hold = true
    h.fake.expireAccess()
    const read = h.s.api.call('history', HISTORY_BODY, HistorySchema).catch((e: unknown) => e)
    await flush()
    const revoked = h.s.signOut.revokeAtServer()
    await flush()
    expect(h.fake.stats.revokes).toBe(0)
    release()
    expect(await revoked).toBe('revoked')
    const rotated = JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}').refresh as string
    expect(rotated).not.toBe(h.grant.refresh_token)
    const revoke = h.fake.fetch.calls.find((c) => c.url.endsWith('/oauth/device/revoke'))
    expect(String(revoke?.body)).toContain(`token=${encodeURIComponent(rotated)}`)
    expect(h.fake.grants()[0]?.revoked).toBe(true)
    await read
    await h.s.session.wipe()
    made.splice(made.indexOf(h.s), 1)
    disposeServices(h.s)
    await flush()
    expect([...h.secure.data.keys()]).toEqual([])
    expect(h.onSignedOut).not.toHaveBeenCalled()
  })

  test('stay(): the quietened sign-in works again, and the server is heard again', async () => {
    const h = setup()
    await h.s.lifecycle.coldStart()
    await flush()
    h.ws.last().serverOpen()
    h.ws.last().serverSend(AUTH_OK)
    await flush()
    h.fake.control.failNext.set('/oauth/device/revoke', 'throw')
    expect(await h.s.signOut.revokeAtServer()).toBe('unreachable')
    expect(h.s.realtime.status().state).toBe('stopped')
    h.s.signOut.stay()
    await flush()
    // the feed reconnects, and requests go out again over the same sign-in
    expect(h.ws.sockets).toHaveLength(2)
    expect((await h.s.api.call('history', HISTORY_BODY, HistorySchema)).rows).toHaveLength(1)
    // had the revoke in fact landed, the next refresh says so and the TV is signed out
    h.fake.revokeAll()
    const failed = h.s.api.call('history', HISTORY_BODY, HistorySchema).catch((e: unknown) => e)
    await jest.advanceTimersByTimeAsync(2_000)
    expect(await failed).toMatchObject({ kind: 'SignedOut' })
    expect(h.onSignedOut).toHaveBeenCalledTimes(1)
    expect(h.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(true)
  })

  test('no refresh token held: no_token, and nothing is sent', async () => {
    const h = setup()
    h.secure.data.clear()
    expect(await h.s.signOut.revokeAtServer()).toBe('no_token')
    expect(h.fake.stats.revokes).toBe(0)
    expect(h.fake.fetch.calls).toHaveLength(0)
  })
})

// Task 11a (owner's TV, 2026-12-01): Settings said "OpenAlgo version: Unknown" on OpenAlgo 2.0.3.9.
// The profile keeps what the server step read at sign-in, and a TV signed in before that step read
// app-info (or whose read failed then) kept no version for good. Settings now asks the server.
describe("OpenAlgo's version, as the server names it now (task 11a)", () => {
  const APP_INFO = 'GET /auth/app-info'
  const appInfoCalls = (h: ReturnType<typeof setup>) =>
    h.fake.fetch.calls.filter((c) => c.url === `${ORIGIN}/auth/app-info`)

  test('an OpenAlgo 2.0.3.9 server: app-info is read keyless, and 2.0.3.9 is kept on the profile in place of what the sign-in saved', async () => {
    const h = setup({ routes: { [APP_INFO]: { status: 200, body: server2039.appInfo } } })
    await h.s.lifecycle.coldStart()
    await flush()
    expect(h.s.profile.get().serverVersion).toBe('2.0.3.8')
    expect(await h.s.serverVersion()).toBe('2.0.3.9')
    expect(h.s.profile.get().serverVersion).toBe('2.0.3.9')
    expect((await createProfileRepo(h.kv).load())?.serverVersion).toBe('2.0.3.9')
    const [call] = appInfoCalls(h)
    expect(appInfoCalls(h)).toHaveLength(1)
    // app-info is public: no token goes with it
    expect(call?.method).toBe('GET')
    expect(call?.headers.authorization).toBeUndefined()
    expect(JSON.stringify(call)).not.toContain(h.grant.access_token)
  })

  test('a profile that kept no version learns it the same way', async () => {
    const h = setup({ routes: { [APP_INFO]: { status: 200, body: server2039.appInfo } } })
    await h.s.profile.update({ serverVersion: null })
    expect(await h.s.serverVersion()).toBe('2.0.3.9')
    expect((await createProfileRepo(h.kv).load())?.serverVersion).toBe('2.0.3.9')
  })

  test.each([
    ['an HTML page', { status: 200, contentType: 'text/html', body: '<html></html>' }],
    ['a reply with no version', { status: 200, body: { status: 'success' } }],
    ['a 500', { status: 500, body: { status: 'error' } }],
    ['no reply', 'throw' as const],
  ])("a server that names no version (%s) leaves the profile's as it was", async (_n, reply) => {
    const h = setup({ routes: { [APP_INFO]: reply } })
    expect(await h.s.serverVersion()).toBe('2.0.3.8')
    expect(h.s.profile.get().serverVersion).toBe('2.0.3.8')
    expect((await createProfileRepo(h.kv).load())?.serverVersion).toBe('2.0.3.8')
  })

  test("while a ban stops all traffic nothing is asked: the profile's version stands", async () => {
    const h = setup({ routes: { [APP_INFO]: { status: 200, body: server2039.appInfo } } })
    useConnection.getState().set({ banned: 'text' })
    expect(await h.s.serverVersion()).toBe('2.0.3.8')
    expect(appInfoCalls(h)).toHaveLength(0)
  })
})
