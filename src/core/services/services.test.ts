// The TV's services container (trimmed from the phone's): one device session, the HTTP client and
// the API over it, the live feed with its polling fallback, and the app's lifecycle. Against the
// in-memory OpenAlgo with device sign-in; tokens are made at run time.
import type { DeviceEndpoints } from '~/core/auth/contract'
import type { ProfileAuth, ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { HistorySchema } from '~/market/chart/schemas'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { AUTH_OK, fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type AppDeps, createServices, disposeServices, type Services } from './services'

const ORIGIN = 'https://algo.example.com'
const WS_URL = 'wss://algo.example.com/ws'
const PID = 'p0123456789ab'
/** The account's own API key, which the server's gate puts in for the token: never the TV's. */
const ACCOUNT_KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 30, 4, 30)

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

function setup() {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    apiKey: ACCOUNT_KEY,
    now: () => Date.now(),
    wsUrl: WS_URL,
    scopesSupported: ['read:market', 'read:charts'],
    routes: { 'POST /api/v1/ping': PING_OK, 'POST /api/v1/history': HISTORY_OK },
  })
  const grant = fake.signIn(['read:market', 'read:charts'])
  const auth: ProfileAuth = {
    deviceName: 'OpenAlgo TV (Shield)',
    deviceId: grant.device_id,
    scopes: ['read:market', 'read:charts'],
    endpoints: E,
    signedInAt: T0,
  }
  const profile: ServerProfile & { auth: ProfileAuth } = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: WS_URL,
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
  const deps: AppDeps = {
    fetch: fake.fetch,
    WebSocketImpl: ws.WebSocketImpl,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    allowDevHosts: false,
    onSignedOut,
  }
  const s = createServices(profile, deps)
  made.push(s)
  return { s, fake, grant, kv, secure, ws, deps, onSignedOut }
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
