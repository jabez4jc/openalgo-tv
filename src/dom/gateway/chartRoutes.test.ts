// The grid page's routes (TV design 6.1, chart sync design 12.2): history and search through the
// API with only their own fields, an OpenScript source by hash and an OpenScript study's instrument
// facts, which native forwards with the device token. Never a custom indicator module, and nothing
// else: every other path is a 403 and sends nothing.

import { createChartSyncController } from '~/core/chartsync/controller'
import { testFiles } from '~/core/chartsync/testFiles'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import type { Api } from '~/core/http/api'
import type { XhrLike } from '~/core/http/conditional'
import { ApiError } from '~/core/http/errors'
import { SearchSchema } from '~/core/http/schemas'
import { clearLogs } from '~/core/log/logger'
import {
  CHART_NATIVE_PATHS,
  type DomRequest,
  type JSONValue,
  NATIVE_KEY,
} from '~/dom/bridge/protocol'
import { HistorySchema } from '~/market/chart/schemas'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { createChartRoutes, NOT_ON_TV_COPY } from './chartRoutes'
import { createRequestRouter, REFUSED_COPY } from './requests'

const MOD = 'a'.repeat(64)
const SCRIPT = 'b'.repeat(64)
const UNLISTED = 'c'.repeat(64)
const REFUSED = { status: 403, body: { status: 'error', message: REFUSED_COPY } }
const FACTS = {
  status: 'success',
  symbol: 'INFY',
  contractFound: true,
  instrument: { hasVolume: true, exchange: 'NSE', tickSize: 0.05 },
  today: '2026-11-29',
}
const HISTORY = {
  symbol: 'INFY',
  exchange: 'NSE',
  interval: '5m',
  start_date: '2026-11-20',
  end_date: '2026-11-26',
}
const ROWS = [{ timestamp: 1764215100, open: 1500, high: 1505, low: 1498, close: 1503, volume: 9 }]

const get = (path: string, query?: Record<string, string>): DomRequest => ({
  v: 1,
  kind: 'request',
  rid: 1,
  method: 'GET',
  path,
  ...(query ? { query } : {}),
})
const post = (path: string, body: JSONValue): DomRequest => ({
  v: 1,
  kind: 'request',
  rid: 1,
  method: 'POST',
  path,
  body,
})

function setup(o: { setup?: boolean; sync?: boolean } = {}) {
  const sync = fakeChartSync()
  sync.modules = { indicator: { [MOD]: 'export default () => {}' }, openscript: { [SCRIPT]: 'x' } }
  sync.facts = FACTS
  const call = jest.fn(async (id: string) => (id === 'history' ? { rows: ROWS, dropped: 0 } : []))
  const routes = createChartRoutes({ call } as unknown as Pick<Api, 'call'>, {
    sync: o.sync === false ? null : sync,
    hasSetup: () => o.setup ?? true,
  })
  const router = createRequestRouter(routes)
  const ctl = new AbortController()
  return { sync, call, signal: ctl.signal, route: (r: DomRequest) => router(r, ctl.signal) }
}

beforeEach(() => {
  clearLogs()
  keepExpectedLogs()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('history and search', () => {
  test('history forwards only its five fields, so a page `apikey` never travels', async () => {
    const s = setup()
    const reply = await s.route(
      post('/api/v1/history', { apikey: NATIVE_KEY, ...HISTORY, source: 'api', x: 1 }),
    )
    expect(reply).toEqual({ status: 200, body: { status: 'success', data: ROWS } })
    expect(s.call).toHaveBeenCalledTimes(1)
    expect(s.call).toHaveBeenCalledWith('history', HISTORY, HistorySchema, { signal: s.signal })
    expect(JSON.stringify(s.call.mock.calls)).not.toMatch(/api_?key|__native__/i)
  })

  test('search forwards only its query', async () => {
    const s = setup()
    await s.route(post('/api/v1/search', { apikey: NATIVE_KEY, query: 'NIFTY', exchange: 'NFO' }))
    expect(s.call).toHaveBeenCalledWith('search', { query: 'NIFTY' }, SearchSchema, {
      signal: s.signal,
    })
  })

  test('an unknown path is 403', async () => {
    const s = setup()
    for (const r of [
      post('/api/v1/funds', {}),
      post('/api/v1/orderbook', {}),
      post('/api/v1/quotes', { symbol: 'INFY', exchange: 'NSE' }),
      post('/api/v1/history/', HISTORY),
      post('/API/v1/history', HISTORY),
      get('/api/v1/history'),
      get('/native/chart-storage'),
      get(`${CHART_NATIVE_PATHS.script}${SCRIPT}/x`),
    ])
      expect({ path: r.path, reply: await s.route(r) }).toEqual({ path: r.path, reply: REFUSED })
    expect(s.call).not.toHaveBeenCalled()
    expect(s.sync.readModuleCalls).toEqual([])
    expect(s.sync.factsCalls).toEqual([])
  })
})

describe('the module route', () => {
  test('`/native/chart-module/<hash>` is refused', async () => {
    const s = setup()
    for (const sha of [MOD, SCRIPT, UNLISTED]) {
      expect(await s.route(get(CHART_NATIVE_PATHS.module + sha))).toEqual(REFUSED)
    }
    // nothing is read, not even the hash the setup lists
    expect(s.sync.readModuleCalls).toEqual([])
    expect(s.call).not.toHaveBeenCalled()
  })
})

describe('the script route', () => {
  test('`/native/chart-script/<hash>` serves a listed hash only', async () => {
    const s = setup()
    expect(await s.route(get(CHART_NATIVE_PATHS.script + SCRIPT))).toEqual({
      status: 200,
      body: 'x',
    })
    // an unlisted hash, and an indicator's hash asked as a script, are a JSON 404
    for (const sha of [UNLISTED, MOD]) {
      expect(await s.route(get(CHART_NATIVE_PATHS.script + sha))).toEqual({
        status: 404,
        body: { status: 'error', message: NOT_ON_TV_COPY },
      })
    }
    expect(s.sync.readModuleCalls).toEqual([
      { kind: 'openscript', sha256: SCRIPT },
      { kind: 'openscript', sha256: UNLISTED },
      { kind: 'openscript', sha256: MOD },
    ])
    expect(s.call).not.toHaveBeenCalled()
  })

  test('a hash that is not 64 lower-case hex matches no route: refused, nothing read', async () => {
    const s = setup()
    for (const bad of [
      'a'.repeat(63),
      'a'.repeat(65),
      'A'.repeat(64),
      `${'a'.repeat(63)}g`,
      `${SCRIPT}/`,
      `${SCRIPT}.oscript`,
      '',
    ]) {
      expect(await s.route(get(CHART_NATIVE_PATHS.script + bad))).toEqual(REFUSED)
    }
    expect(await s.route({ ...get(CHART_NATIVE_PATHS.script + SCRIPT), method: 'POST' })).toEqual(
      REFUSED,
    )
    expect(s.sync.readModuleCalls).toEqual([])
  })
})

describe('the instrument route', () => {
  test('forwards only symbol and exchange to instrumentFacts and passes the body through', async () => {
    const s = setup()
    const r = await s.route(
      get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE', apikey: NATIVE_KEY }),
    )
    expect(r).toEqual({ status: 200, body: FACTS })
    expect(s.sync.factsCalls.map((c) => c.q)).toEqual([{ symbol: 'INFY', exchange: 'NSE' }])
    expect(s.sync.factsCalls[0]?.signal).toBeInstanceOf(AbortSignal)
    // the key-adding client is never used
    expect(s.call).not.toHaveBeenCalled()
  })

  test('instrument facts carry `Authorization: Bearer` and no `apikey`', async () => {
    keepExpectedLogs({ info: /\[http\] chartsync\.instrument 200 \d+ms$/ })
    const real = realChartSync()
    const routes = createChartRoutes({ call: jest.fn() } as unknown as Pick<Api, 'call'>, {
      sync: real.sync,
      hasSetup: () => true,
    })
    const router = createRequestRouter(routes)
    const r = await router(
      get(CHART_NATIVE_PATHS.instrument, { symbol: 'M&M', exchange: 'NSE', apikey: NATIVE_KEY }),
      new AbortController().signal,
    )
    expect(r).toEqual({ status: 200, body: FACTS })
    expect(real.sent).toHaveLength(1)
    const [sent] = real.sent
    expect(sent?.url).toBe(`${real.instrument}?symbol=M%26M&exchange=NSE`)
    expect(sent?.headers.Authorization).toBe(`Bearer ${real.token}`)
    // the device token only in that header; no key, the page's placeholder or any other, anywhere
    expect(sent?.url).not.toContain(real.token)
    expect(JSON.stringify(sent)).not.toMatch(/api_?key|__native__/i)
    real.sync.dispose()
  })

  test('a missing, empty or long symbol, or an exchange the app does not list, is refused', async () => {
    const s = setup()
    const queries: (Record<string, string> | undefined)[] = [
      undefined,
      { exchange: 'NSE' },
      { symbol: 'INFY' },
      { symbol: '', exchange: 'NSE' },
      { symbol: 'X'.repeat(65), exchange: 'NSE' },
      { symbol: 'INFY', exchange: 'NASDAQ' },
      { symbol: 'INFY', exchange: 'nse' },
    ]
    for (const q of queries) {
      expect(await s.route(get(CHART_NATIVE_PATHS.instrument, q))).toEqual(REFUSED)
    }
    expect(await s.route(get(`${CHART_NATIVE_PATHS.instrument}/x`))).toEqual(REFUSED)
    expect(s.sync.factsCalls).toEqual([])
  })

  test('a reply over 64 KiB is refused; an error goes as fromApiError, never as a 401', async () => {
    const s = setup()
    s.sync.facts = { ...FACTS, pad: 'x'.repeat(65_536) }
    const warned = expectLog('warn', /\[chart\] instrument facts over 64 KiB were not passed/)
    const big = await s.route(
      get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' }),
    )
    expect(big.status).toBe(502)
    expect(big.body).toEqual({ status: 'error', message: expect.any(String) })
    expect(warned).toHaveLength(1)

    for (const [kind, status] of [
      ['SignedOut', 403],
      ['NotPermitted', 403],
      ['Unsupported', 404],
      ['RateLimited', 429],
      ['Network', 502],
    ] as const) {
      s.sync.facts = new ApiError({ kind, status: 401, endpoint: 'chartsync.instrument' })
      const r = await s.route(
        get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' }),
      )
      expect(r.status).toBe(status)
      expect(r.body).toEqual({ status: 'error', message: expect.any(String) })
    }
  })
})

test('no setup on the page, or no chart sync at all: the script and instrument routes are refused and nothing is read', async () => {
  for (const o of [{ setup: false }, { sync: false }]) {
    const s = setup(o)
    expect(await s.route(get(CHART_NATIVE_PATHS.script + SCRIPT))).toEqual(REFUSED)
    expect(
      await s.route(get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' })),
    ).toEqual(REFUSED)
    expect(s.sync.readModuleCalls).toEqual([])
    expect(s.sync.factsCalls).toEqual([])
    // history and search still go
    expect((await s.route(post('/api/v1/history', HISTORY))).status).toBe(200)
  }
})

/**
 * The services' chart sync over an XMLHttpRequest that answers the instrument route with FACTS:
 * what the route sends, as the server would see it. The token is made at run time.
 */
function realChartSync() {
  const origin = 'https://algo.example.com'
  const cs = {
    version: 1,
    state: `${origin}/chart-sync/api/state`,
    modules: `${origin}/chart-sync/api/modules/`,
    instrument: `${origin}/chart-sync/api/instrument`,
  }
  const token = fakeAccessToken()
  const sent: { url: string; headers: Record<string, string> }[] = []
  const xhr = (): XhrLike => {
    const headers: Record<string, string> = {}
    const x = {
      url: '',
      readyState: 0,
      status: 0,
      responseText: '',
      responseType: '' as XMLHttpRequestResponseType,
      withCredentials: true,
      timeout: 0,
      onreadystatechange: null as (() => void) | null,
      onprogress: null as ((e: { loaded?: number }) => void) | null,
      onload: null as (() => void) | null,
      onerror: null as (() => void) | null,
      ontimeout: null as (() => void) | null,
      onabort: null as (() => void) | null,
      open(_m: string, url: string) {
        x.url = url
      },
      setRequestHeader(k: string, v: string) {
        headers[k] = v
      },
      getResponseHeader: (k: string) =>
        k.toLowerCase() === 'content-type' ? 'application/json' : null,
      abort() {},
      send() {
        sent.push({ url: x.url, headers: { ...headers } })
        void Promise.resolve().then(() => {
          x.status = 200
          x.responseText = JSON.stringify(FACTS)
          x.onload?.()
        })
      },
    }
    return x
  }
  const pid = 'p0123456789ab'
  const profile: ServerProfile = {
    id: pid,
    restOrigin: origin,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: true,
    serverVersion: '2.0.3.9',
    broker: 'zerodha',
    createdAt: 0,
    lastFeedRetryAt: null,
    auth: {
      deviceName: 'OpenAlgo TV (MiTV)',
      deviceId: 'grant-1',
      scopes: ['read:market', 'read:charts'],
      endpoints: {
        origin,
        authorization: `${origin}/oauth/device/code`,
        token: `${origin}/oauth/device/token`,
        revocation: `${origin}/oauth/device/revoke`,
        verification: `${origin}/device`,
        scopes: ['read:market', 'read:charts'],
        websocket: { url: null, reachableFromNetwork: true },
        chartSync: cs,
      },
      signedInAt: 0,
    },
  }
  const sync = createChartSyncController({
    profile: () => profile,
    storage: profileStorage(memoryKV(), pid),
    platform: { files: testFiles(), xhr, os: 'android' },
    bearer: { token: async () => token, rejected: async () => token, accepted: () => {} },
    canSend: () => true,
    onBan: () => {},
    now: () => Date.now(),
    monotonicNow: () => 0,
  })
  return { sync, sent, token, instrument: cs.instrument }
}
