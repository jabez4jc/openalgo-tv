// The web's watchlists on the TV (design 5.2, 8; Milestone 3 plan, Review Focus 2): every kind of
// server and reply, the copy kept per sign-in, the loading view that never lasts, Try again, and
// the token that never leaves the Authorization header. Over memory storage and the Xhr fake; the
// token is made at run time.
import type { DeviceAvailability, DeviceScope } from '~/core/auth/contract'
import { LONG_BACKGROUND_MS, OPEN_WAIT_MS } from '~/core/chartsync/contract'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import { ApiError } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import { type Reply, Xhr, type XhrServer } from '../../../test/helpers/fakeXhr'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  DEFAULT_LIST,
  EMPTY_WEB_LIST,
  MAX_LISTS_CHARS,
  type WatchlistsNote,
  type WatchlistsView,
  WEB_WATCHLISTS_NAME,
  type WebList,
} from './contract'
import { createWebWatchlists } from './controller'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 11, 1, 5, 12, 13)
const LISTS_URL = `${ORIGIN}/watchlist/api/device/lists`
const WL = { version: 1, lists: LISTS_URL }
const TV: DeviceScope[] = ['read:market', 'read:charts']
const KEY = `oa.${PID}.${WEB_WATCHLISTS_NAME}`
const etagOf = (n: number) => `"wl1-${n.toString(16).padStart(32, '0')}"`
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** The web's lists as the 2.0.3.9 route sends them (ids are the web's numbers). */
const WEB = [
  {
    id: 11,
    name: 'Nifty 50',
    items: [
      { symbol: 'RELIANCE', exchange: 'NSE' },
      { symbol: 'NIFTY', exchange: 'NSE_INDEX' },
    ],
  },
  {
    id: 12,
    name: 'Banks',
    items: [
      { symbol: 'HDFCBANK', exchange: 'NSE' },
      { symbol: 'SBIN', exchange: 'NSE' },
    ],
  },
  { id: 13, name: 'F&O', items: [{ symbol: 'NIFTY02DEC2626000CE', exchange: 'NFO' }] },
]
/** WEB as the TV keeps it. */
const WEB_LISTS: WebList[] = [
  {
    id: '11',
    name: 'Nifty 50',
    items: [
      { exchange: 'NSE', symbol: 'RELIANCE' },
      { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
    ],
  },
  {
    id: '12',
    name: 'Banks',
    items: [
      { exchange: 'NSE', symbol: 'HDFCBANK' },
      { exchange: 'NSE', symbol: 'SBIN' },
    ],
  },
  { id: '13', name: 'F&O', items: [{ exchange: 'NFO', symbol: 'NIFTY02DEC2626000CE' }] },
]
/** A copy fetched before, kept under the sign-in. */
const COPY_LISTS: WebList[] = [
  { id: '5', name: 'Old', items: [{ exchange: 'NSE', symbol: 'TCS' }] },
]
const COPY_ETAG = etagOf(0xc0)

const webView = (lists: WebList[] = WEB_LISTS): WatchlistsView => ({
  kind: 'lists',
  source: 'web',
  lists,
  note: null,
})
const copyView = (note: WatchlistsNote | null): WatchlistsView => ({
  kind: 'lists',
  source: 'web',
  lists: COPY_LISTS,
  note,
})
const defaultView = (note: WatchlistsNote | null): WatchlistsView => ({
  kind: 'lists',
  source: 'default',
  lists: [DEFAULT_LIST],
  note,
})

/** OpenAlgo 2.0.3.9's device lists route, in memory: 304 on its ETag. */
class ListsServer implements XhrServer {
  lists: unknown[] = clone(WEB)
  etag = etagOf(1)
  /** Replies for the next reads, in order; then the default. */
  next: Reply[] = []
  requests: { url: string; headers: Record<string, string> }[] = []
  pending: Xhr[] = []
  private n = 1
  get reads() {
    return this.requests.length
  }
  /** A change on the web: new lists and a new ETag. */
  save(lists: unknown[]) {
    this.lists = lists
    this.n++
    this.etag = etagOf(this.n)
  }
  reply(): Exclude<Reply, 'hang' | 'error'> {
    return {
      status: 200,
      body: JSON.stringify({ version: 1, lists: this.lists }),
      headers: { etag: this.etag },
    }
  }
  take(x: Xhr) {
    this.requests.push({ url: x.url, headers: { ...x.headers } })
    const reply = this.route(x)
    if (reply === 'hang') {
      this.pending.push(x)
      return
    }
    void Promise.resolve().then(() => (reply === 'error' ? x.onerror?.() : x.answer(reply)))
  }
  private route(x: Xhr): Reply {
    if (x.url !== LISTS_URL) {
      return { status: 404, body: '<html></html>', headers: { 'content-type': 'text/html' } }
    }
    const forced = this.next.shift()
    if (forced) return forced
    if (x.headers['If-None-Match'] === this.etag)
      return { status: 304, headers: { etag: this.etag } }
    return this.reply()
  }
}

type SetupOptions = {
  scopes?: DeviceScope[]
  /** What the server offered at the sign-in (the profile's endpoints.scopes, scopes_supported). */
  offered?: DeviceScope[]
  /** The profile's watchlists block; 'none' for a profile that has none. */
  block?: typeof WL | null | 'none'
  /** What discovery answers (readDiscovery). */
  discovery?: DeviceAvailability | (() => Promise<DeviceAvailability>)
  canSend?: boolean
  kv?: ReturnType<typeof memoryKV>
  server?: ListsServer
  /** False: the build has no XMLHttpRequest (no platform). */
  xhr?: boolean
  signedInAt?: number
}

const ENDPOINTS = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: TV,
  websocket: { url: null, reachableFromNetwork: true },
}
const ON_WITH_BLOCK: DeviceAvailability = {
  kind: 'on',
  endpoints: { ...ENDPOINTS, watchlists: WL },
}
const ON_WITHOUT: DeviceAvailability = { kind: 'on', endpoints: ENDPOINTS }
const NO_ANSWER: DeviceAvailability = {
  kind: 'unknown',
  error: new ApiError({ kind: 'Network', status: 0, endpoint: '/.well-known/openalgo-device' }),
}

const made: { dispose(): void }[] = []

function setup(o: SetupOptions = {}) {
  const kv = o.kv ?? memoryKV()
  const server = o.server ?? new ListsServer()
  const xhrs: Xhr[] = []
  let canSend = o.canSend ?? true
  let monoOffset = 0
  const tokens = [fakeAccessToken(), fakeAccessToken()]
  const block = o.block === undefined ? WL : o.block
  const profile: ServerProfile = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: true,
    serverVersion: '2.0.3.9',
    broker: 'zerodha',
    createdAt: T0,
    lastFeedRetryAt: null,
    auth: {
      deviceName: 'OpenAlgo TV (MiTV)',
      deviceId: 'grant-1',
      scopes: o.scopes ?? TV,
      endpoints: {
        ...ENDPOINTS,
        ...(o.offered ? { scopes: o.offered } : {}),
        ...(block === 'none' ? {} : { watchlists: block }),
      },
      signedInAt: o.signedInAt ?? T0,
    },
  }
  const bearer = {
    token: jest.fn(async () => tokens[0] as string),
    rejected: jest.fn(async (_t: string) => tokens[1] as string),
    accepted: jest.fn(),
  }
  const onBan = jest.fn()
  const answer = o.discovery ?? ON_WITH_BLOCK
  const readDiscovery = jest.fn(
    (): Promise<DeviceAvailability> =>
      typeof answer === 'function' ? answer() : Promise.resolve(answer),
  )
  const c = createWebWatchlists({
    profile: () => profile,
    storage: profileStorage(kv, PID),
    xhr:
      o.xhr === false
        ? null
        : () => {
            const x = new Xhr(server)
            xhrs.push(x)
            return x
          },
    bearer,
    canSend: () => canSend,
    onBan,
    readDiscovery,
    now: () => Date.now(),
    monotonicNow: () => Date.now() - T0 + monoOffset,
  })
  made.push(c)
  const notified = jest.fn()
  c.subscribe(notified)
  /** Every view shown, in order. */
  const views: WatchlistsView[] = []
  c.subscribe(() => views.push(c.getState().view))
  return {
    c,
    kv,
    server,
    xhrs,
    bearer,
    tokens,
    onBan,
    readDiscovery,
    notified,
    profile,
    views,
    view: () => c.getState().view,
    stored: () => {
      const raw = kv.data.get(KEY)
      return raw === undefined ? undefined : (JSON.parse(raw) as Record<string, unknown>)
    },
    setCanSend(v: boolean) {
      canSend = v
      c.poke()
    },
    /** In the background for `ms` (both clocks), then back in front. */
    async away(ms: number) {
      c.appState('background')
      await jest.advanceTimersByTimeAsync(ms)
      c.appState('active')
      await c.idle()
    },
    /** The monotonic clock stands still while the wall clock moves (a TV asleep). */
    holdMono(ms: number) {
      monoOffset -= ms
    },
  }
}

/** A copy kept under `signIn` (the profile's by default). */
function seedCopy(
  kv: ReturnType<typeof memoryKV>,
  o: { signIn?: number | null; lists?: WebList[]; etag?: string | null } = {},
) {
  kv.data.set(
    KEY,
    JSON.stringify({
      v: 1,
      signIn: o.signIn === undefined ? T0 : o.signIn,
      etag: o.etag === undefined ? COPY_ETAG : o.etag,
      lists: o.lists ?? COPY_LISTS,
      fetchedAt: T0 - 86_400_000,
    }),
  )
}

async function cold(s: ReturnType<typeof setup>) {
  s.c.open('cold')
  await s.c.idle()
}

const flush = () => jest.advanceTimersByTimeAsync(0)

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  clearLogs()
})
afterEach(() => {
  for (const c of made.splice(0)) c.dispose()
  jest.useRealTimers()
})

describe('a cold open', () => {
  test('GETs the lists URL once with the token as Bearer only, and shows the web lists in order', async () => {
    const s = setup()
    await cold(s)
    expect(s.server.reads).toBe(1)
    const [req] = s.server.requests
    expect(req?.url).toBe(LISTS_URL)
    expect(req?.headers.Authorization).toBe(`Bearer ${s.tokens[0]}`)
    expect(req?.url).not.toContain(s.tokens[0] as string)
    expect(Object.keys(req?.headers ?? {})).not.toContain('If-None-Match')
    expect(s.view()).toEqual(webView())
    expect(s.c.getState().shown).toBeNull()
  })

  test('the kept record holds the "wl1-<32hex>" ETag, the sign-in and the lists, and nothing else', async () => {
    const s = setup()
    await cold(s)
    const rec = s.stored()
    expect(rec).toEqual({ v: 1, signIn: T0, etag: etagOf(1), lists: WEB_LISTS, fetchedAt: T0 })
    expect(rec?.etag).toMatch(/^"wl1-[0-9a-f]{32}"$/)
    // no server address and no token in the copy (spec 9)
    const raw = s.kv.data.get(KEY) ?? ''
    expect(raw).not.toContain('algo.example.com')
    expect(raw).not.toContain(s.tokens[0] as string)
  })
})

describe('the next opens', () => {
  test('a long open sends If-None-Match, and its 304 leaves getState() the same object', async () => {
    const s = setup()
    await cold(s)
    const before = s.c.getState()
    s.notified.mockClear()
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.reads).toBe(2)
    expect(s.server.requests[1]?.headers['If-None-Match']).toBe(etagOf(1))
    expect(s.c.getState()).toBe(before)
    expect(s.notified).not.toHaveBeenCalled()
    // the 304 says the copy is current
    expect(s.stored()?.fetchedAt).toBe(T0 + LONG_BACKGROUND_MS)
  })

  test('a return after 119,000 ms reads nothing; one after 120,000 ms reads', async () => {
    const s = setup()
    await cold(s)
    await s.away(119_000)
    expect(s.server.reads).toBe(1)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.reads).toBe(2)
    // inactive is not a background
    s.c.appState('inactive')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    s.c.appState('active')
    await s.c.idle()
    expect(s.server.reads).toBe(2)
  })

  test('a TV asleep: the wall clock says long though the monotonic one stood still', async () => {
    const s = setup()
    await cold(s)
    s.c.appState('background')
    await jest.advanceTimersByTimeAsync(LONG_BACKGROUND_MS)
    s.holdMono(LONG_BACKGROUND_MS)
    s.c.appState('active')
    await s.c.idle()
    expect(s.server.reads).toBe(2)
  })

  test('a change on the web shows on the next long open', async () => {
    const s = setup()
    await cold(s)
    s.server.save([{ id: 12, name: 'Banks', items: [{ symbol: 'AXISBANK', exchange: 'NSE' }] }])
    await s.away(LONG_BACKGROUND_MS)
    expect(s.view()).toEqual(
      webView([{ id: '12', name: 'Banks', items: [{ exchange: 'NSE', symbol: 'AXISBANK' }] }]),
    )
    expect(s.stored()?.etag).toBe(etagOf(2))
  })

  test('one read at a time: an open while a read is out joins it', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    s.c.open('long')
    s.c.open('cold')
    await flush()
    expect(s.server.reads).toBe(1)
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    expect(s.view()).toEqual(webView())
  })
})

describe('a profile with no watchlists block', () => {
  test('discovery is read once per open; on with a block, the same open reads the lists', async () => {
    const s = setup({ block: 'none', discovery: ON_WITH_BLOCK })
    await cold(s)
    expect(s.readDiscovery).toHaveBeenCalledTimes(1)
    expect(s.server.reads).toBe(1)
    expect(s.server.requests[0]?.url).toBe(LISTS_URL)
    expect(s.view()).toEqual(webView())
    await s.away(LONG_BACKGROUND_MS)
    expect(s.readDiscovery).toHaveBeenCalledTimes(2)
  })

  test('a profile with a block never reads discovery', async () => {
    const s = setup()
    await cold(s)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.readDiscovery).not.toHaveBeenCalled()
  })

  test('on with none (an older server): the default list with old_server, and nothing requested', async () => {
    const s = setup({ block: 'none', discovery: ON_WITHOUT })
    await cold(s)
    expect(s.view()).toEqual(defaultView('old_server'))
    expect(s.server.reads).toBe(0)
    // a block this build refused is none as well
    const t = setup({
      block: null,
      discovery: { kind: 'on', endpoints: { ...ENDPOINTS, watchlists: null } },
    })
    await cold(t)
    expect(t.view()).toEqual(defaultView('old_server'))
    expect(t.server.reads).toBe(0)
  })

  test('an older server with a copy kept: old_server, and the copy is deleted', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv, block: 'none', discovery: ON_WITHOUT })
    await cold(s)
    expect(s.view()).toEqual(defaultView('old_server'))
    expect(kv.data.has(KEY)).toBe(false)
  })

  test('discovery gets no answer: unreachable, never old_server', async () => {
    const s = setup({ block: 'none', discovery: NO_ANSWER })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
    expect(s.server.reads).toBe(0)
    const kv = memoryKV()
    seedCopy(kv)
    const t = setup({ kv, block: 'none', discovery: NO_ANSWER })
    await cold(t)
    expect(t.view()).toEqual(copyView('stale'))
    expect(kv.data.has(KEY)).toBe(true)
  })

  test.each<[string, DeviceAvailability]>([
    ['device sign-in turned off', { kind: 'off', reason: 'turned_off' }],
    ['no discovery document', { kind: 'absent' }],
    ['a document this build cannot use', { kind: 'unusable', reason: 'version' }],
  ])('%s: unreachable without a copy, stale with one', async (_name, a) => {
    const s = setup({ block: 'none', discovery: a })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
    const kv = memoryKV()
    seedCopy(kv)
    const t = setup({ kv, block: 'none', discovery: a })
    await cold(t)
    expect(t.view()).toEqual(copyView('stale'))
  })

  test('a discovery read that throws is no answer', async () => {
    const s = setup({ block: 'none', discovery: () => Promise.reject(new Error('boom')) })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
  })
})

describe('replies other than 200 and 304', () => {
  test('403: no_scope, the default list, and the copy deleted', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push({
      status: 403,
      body: JSON.stringify({
        status: 'error',
        message: 'This device was not allowed to read charts.',
        error: 'insufficient_scope',
      }),
    })
    await cold(s)
    expect(s.view()).toEqual(defaultView('no_scope'))
    expect(kv.data.has(KEY)).toBe(false)
  })

  test("a grant without read:charts on a server with the route (the profile's block): no request, and no_scope", async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv, scopes: ['read:market'] })
    await cold(s)
    expect(s.server.reads).toBe(0)
    expect(s.readDiscovery).not.toHaveBeenCalled()
    expect(s.view()).toEqual(defaultView('no_scope'))
    expect(kv.data.has(KEY)).toBe(false)
  })

  test('404 (the route is not there): old_server, and the copy deleted', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push({
      status: 404,
      body: '<html></html>',
      headers: { 'content-type': 'text/html' },
    })
    await cold(s)
    expect(s.view()).toEqual(defaultView('old_server'))
    expect(kv.data.has(KEY)).toBe(false)
  })

  test.each<[string, Reply]>([
    ['429', { status: 429, body: '{"status":"error"}', headers: { 'retry-after': '60' } }],
    ['500', { status: 500, body: '{"status":"error"}' }],
    [
      'a proxy 502 page',
      { status: 502, body: '<html></html>', headers: { 'content-type': 'text/html' } },
    ],
    ['no answer', 'error'],
    ['a body over MAX_LISTS_CHARS', { status: 200, body: 'x'.repeat(MAX_LISTS_CHARS + 1) }],
  ])(
    '%s: the copy with stale, or without a copy the default list with unreachable',
    async (_n, r) => {
      const kv = memoryKV()
      seedCopy(kv)
      const s = setup({ kv })
      s.server.next.push(r)
      await cold(s)
      expect(s.view()).toEqual(copyView('stale'))
      expect(s.stored()).toMatchObject({ etag: COPY_ETAG, lists: COPY_LISTS })
      const t = setup()
      t.server.next.push(r)
      await cold(t)
      expect(t.view()).toEqual(defaultView('unreachable'))
      expect(t.stored()).toBeUndefined()
    },
  )

  test('a 401, then a 401 after the one retry: the copy with stale, or unreachable without', async () => {
    const invalid: Reply = {
      status: 401,
      body: JSON.stringify({ status: 'error', error: 'invalid_token' }),
    }
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push(invalid, invalid)
    await cold(s)
    expect(s.server.reads).toBe(2)
    expect(s.bearer.rejected).toHaveBeenCalledTimes(1)
    expect(s.server.requests[1]?.headers.Authorization).toBe(`Bearer ${s.tokens[1]}`)
    expect(s.view()).toEqual(copyView('stale'))
    const t = setup()
    t.server.next.push(invalid, invalid)
    await cold(t)
    expect(t.view()).toEqual(defaultView('unreachable'))
  })

  test('a 200 with {version: 2}, and a 200 that is not JSON: the copy kept, "watchlists.lists unreadable" logged, the stored ETag unchanged', async () => {
    for (const body of [JSON.stringify({ version: 2, lists: [] }), '<html>OpenAlgo</html>']) {
      clearLogs()
      const kv = memoryKV()
      seedCopy(kv)
      const s = setup({ kv })
      s.server.next.push({ status: 200, body, headers: { etag: etagOf(0x99) } })
      await cold(s)
      expect(s.view()).toEqual(copyView('stale'))
      expect(s.stored()).toMatchObject({ etag: COPY_ETAG, lists: COPY_LISTS })
      expect(getLogLines().join('\n')).toContain('watchlists.lists unreadable')
      // the next read still asks with the copy's ETag
      await s.away(LONG_BACKGROUND_MS)
      expect(s.server.requests[1]?.headers['If-None-Match']).toBe(COPY_ETAG)
    }
    // without a copy: the default list with unreachable
    const t = setup()
    t.server.next.push({ status: 200, body: '{"version":2}', headers: { etag: etagOf(0x99) } })
    await cold(t)
    expect(t.view()).toEqual(defaultView('unreachable'))
    expect(t.stored()).toBeUndefined()
  })

  test('a ban goes to the services guard, and the copy stays with stale', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push({
      status: 403,
      body: 'Access Denied: Your IP has been banned',
      headers: { 'content-type': 'text/plain' },
    })
    await cold(s)
    expect(s.onBan).toHaveBeenCalledTimes(1)
    expect(s.onBan.mock.calls[0]?.[0]).toMatchObject({ kind: 'IpBanned' })
    expect(s.view()).toEqual(copyView('stale'))
    expect(kv.data.has(KEY)).toBe(true)
  })
})

// Signing in again cannot add a route the server does not have: without it the line is the update
// sentence, whatever the grant (design 5.2 and 8; Task 1+2 review, fix round 1).
describe('a sign-in without Charts on a server without the route', () => {
  const MARKET: DeviceScope[] = ['read:market']
  const noScopeShown = (views: WatchlistsView[]) =>
    views.some((v) => v.kind === 'lists' && v.note === 'no_scope')

  test('2.0.3.8 with Charts unticked (discovery on with no block): old_server, never no_scope, no lists read, the copy deleted', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv, scopes: MARKET, block: 'none', discovery: ON_WITHOUT })
    await cold(s)
    expect(s.view()).toEqual(defaultView('old_server'))
    expect(noScopeShown(s.views)).toBe(false)
    expect(s.readDiscovery).toHaveBeenCalledTimes(1)
    expect(s.server.reads).toBe(0)
    expect(kv.data.has(KEY)).toBe(false)
  })

  test('a server that never offered Charts (scopes_supported without read:charts): old_server, never no_scope, and no lists read', async () => {
    const s = setup({
      scopes: MARKET,
      offered: MARKET,
      block: 'none',
      discovery: { kind: 'on', endpoints: { ...ENDPOINTS, scopes: MARKET } },
    })
    await cold(s)
    expect(s.view()).toEqual(defaultView('old_server'))
    expect(noScopeShown(s.views)).toBe(false)
    expect(s.server.reads).toBe(0)
    // discovery is still read once an open while the profile holds no block (design 8), so a server
    // updated since the sign-in is seen
    expect(s.readDiscovery).toHaveBeenCalledTimes(1)
  })

  test('the server updated since the sign-in (discovery on with a block): no_scope, and no lists read', async () => {
    const s = setup({ scopes: MARKET, offered: MARKET, block: 'none', discovery: ON_WITH_BLOCK })
    await cold(s)
    expect(s.view()).toEqual(defaultView('no_scope'))
    expect(s.server.reads).toBe(0)
  })

  test('discovery gets no answer: unreachable, never no_scope, and the copy deleted', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv, scopes: MARKET, block: 'none', discovery: NO_ANSWER })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
    expect(noScopeShown(s.views)).toBe(false)
    expect(s.server.reads).toBe(0)
    expect(kv.data.has(KEY)).toBe(false)
  })

  test('a grant narrowed to no Charts after the copy was read: the next open deletes it and never shows it stale', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv, block: 'none', discovery: NO_ANSWER })
    await cold(s)
    expect(s.view()).toEqual(copyView('stale'))
    // the token refresh's grant no longer holds read:charts (the session's onScopes)
    ;(s.profile.auth as { scopes: readonly DeviceScope[] }).scopes = MARKET
    await s.away(LONG_BACKGROUND_MS)
    expect(s.view()).toEqual(defaultView('unreachable'))
    expect(kv.data.has(KEY)).toBe(false)
  })
})

describe('the copy', () => {
  test('a cold open with a copy shows it at once while the read is out; without one the view is loading', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    expect(s.server.reads).toBe(1)
    expect(s.server.requests[0]?.headers['If-None-Match']).toBe(COPY_ETAG)
    expect(s.view()).toEqual(copyView(null))
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
    expect(s.view()).toEqual(webView())

    const t = setup()
    t.server.next.push('hang')
    expect(t.view()).toEqual({ kind: 'loading' })
    t.c.open('cold')
    await flush()
    expect(t.view()).toEqual({ kind: 'loading' })
    t.server.pending[0]?.answer(t.server.reply())
    await t.c.idle()
    expect(t.view()).toEqual(webView())
  })

  test('a copy made under another sign-in is deleted and never shown, and its ETag is not sent', async () => {
    const kv = memoryKV()
    seedCopy(kv, { signIn: T0 - 5_000 })
    const s = setup({ kv })
    s.server.next.push('hang')
    const seen: WatchlistsView[] = []
    s.c.subscribe(() => seen.push(s.c.getState().view))
    s.c.open('cold')
    await flush()
    expect(kv.data.has(KEY)).toBe(false)
    expect(s.view()).toEqual({ kind: 'loading' })
    expect(Object.keys(s.server.requests[0]?.headers ?? {})).not.toContain('If-None-Match')
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
    // never shown, not even for a moment
    expect(JSON.stringify(seen)).not.toContain('"Old"')
    expect(s.view()).toEqual(webView())
    // a copy with no sign-in named is another sign-in's too
    const kv2 = memoryKV()
    seedCopy(kv2, { signIn: null })
    const t = setup({ kv: kv2 })
    await cold(t)
    expect(JSON.parse(kv2.data.get(KEY) ?? '{}').signIn).toBe(T0)
  })

  test('an unreadable copy is no copy', async () => {
    const kv = memoryKV({ [KEY]: '{"v":1,"lists":"x"}' })
    const s = setup({ kv })
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    expect(s.view()).toEqual({ kind: 'loading' })
    expect(Object.keys(s.server.requests[0]?.headers ?? {})).not.toContain('If-None-Match')
  })

  test('zero lists on the web: one empty list, kept as none', async () => {
    const server = new ListsServer()
    server.lists = []
    const s = setup({ server })
    await cold(s)
    expect(s.view()).toEqual(webView([EMPTY_WEB_LIST]))
    expect(EMPTY_WEB_LIST).toEqual({ id: 'none', name: 'Watchlist', items: [] })
    expect(s.stored()?.lists).toEqual([])
    // started again: the copy of none shows as the empty list too
    const t = setup({ kv: s.kv, server })
    t.server.next.push('hang')
    t.c.open('cold')
    await flush()
    expect(t.view()).toEqual(webView([EMPTY_WEB_LIST]))
  })
})

describe('loading never lasts', () => {
  test('no reply within 3,000 ms and no copy: the default list with unreachable; the reply at 5,000 ms then shows the web lists', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS - 1)
    expect(s.view()).toEqual({ kind: 'loading' })
    await jest.advanceTimersByTimeAsync(1)
    expect(s.view()).toEqual(defaultView('unreachable'))
    await jest.advanceTimersByTimeAsync(2_000)
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
    expect(s.view()).toEqual(webView())
  })

  test('canSend() false from the open: the default list with unreachable at 3,000 ms, and no request', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.view()).toEqual(defaultView('unreachable'))
    expect(s.server.reads).toBe(0)
    expect(s.xhrs).toHaveLength(0)
  })

  test('discovery waiting past 3,000 ms: the same, then its lists', async () => {
    let release = (_a: DeviceAvailability) => {}
    const s = setup({
      block: 'none',
      discovery: () =>
        new Promise<DeviceAvailability>((r) => {
          release = r
        }),
    })
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.view()).toEqual(defaultView('unreachable'))
    release(ON_WITH_BLOCK)
    await s.c.idle()
    expect(s.view()).toEqual(webView())
  })
})

describe('Try again', () => {
  test('retry() after a 500 sends one read, and a 200 shows the web lists', async () => {
    const s = setup()
    s.server.next.push({ status: 500, body: '{"status":"error"}' })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(2)
    expect(s.view()).toEqual(webView())
  })

  test("retry() within a 429's Retry-After: 60 sends nothing; after 60,000 ms it sends one", async () => {
    const s = setup()
    s.server.next.push({
      status: 429,
      body: '{"status":"error"}',
      headers: { 'Retry-After': '60' },
    })
    await cold(s)
    expect(s.view()).toEqual(defaultView('unreachable'))
    await jest.advanceTimersByTimeAsync(59_999)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    await jest.advanceTimersByTimeAsync(1)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(2)
    expect(s.view()).toEqual(webView())
  })

  test('a 429 without Retry-After waits 60 s too', async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push({ status: 429, body: '{}' })
    await cold(s)
    await jest.advanceTimersByTimeAsync(59_000)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    expect(s.view()).toEqual(copyView('stale'))
    await jest.advanceTimersByTimeAsync(1_000)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(2)
  })

  test("an app open inside a 429's wait sends nothing; the wait is held for at most 600 s", async () => {
    const kv = memoryKV()
    seedCopy(kv)
    const s = setup({ kv })
    s.server.next.push({ status: 429, body: '{}', headers: { 'Retry-After': '86400' } })
    await cold(s)
    // a long open 120 s later, still inside the wait: nothing is sent, the copy stays stale
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.reads).toBe(1)
    expect(s.view()).toEqual(copyView('stale'))
    await jest.advanceTimersByTimeAsync(600_000 - LONG_BACKGROUND_MS - 1)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    await jest.advanceTimersByTimeAsync(1)
    s.c.retry()
    await s.c.idle()
    expect(s.server.reads).toBe(2)
    expect(s.view()).toEqual(webView())
  })

  test('retry() while a read is out sends no second one', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    s.c.retry()
    await flush()
    expect(s.server.reads).toBe(1)
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
  })
})

describe('no XMLHttpRequest (no platform)', () => {
  test('with xhr null: the default list with note null, at once, and no request', async () => {
    const s = setup({ xhr: false })
    expect(s.view()).toEqual(defaultView(null))
    await cold(s)
    s.c.retry()
    await s.c.idle()
    expect(s.view()).toEqual(defaultView(null))
    expect(s.server.reads).toBe(0)
    expect(s.readDiscovery).not.toHaveBeenCalled()
    expect(s.bearer.token).not.toHaveBeenCalled()
  })
})

describe('the token stays out (spec 9)', () => {
  test('after a 200, a 401-then-200 and a no-answer read, neither the log nor any oa.<pid>.* value holds the token', async () => {
    const s = setup()
    await cold(s)
    s.server.save(clone(WEB))
    s.server.next.push({
      status: 401,
      body: JSON.stringify({ status: 'error', error: 'invalid_token' }),
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.reads).toBe(3)
    s.server.next.push('error')
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.reads).toBe(4)
    const lines = getLogLines().join('\n')
    expect(lines).toMatch(/watchlists\.lists 200 \d+ms/)
    expect(lines).toMatch(/watchlists\.lists 401 \d+ms/)
    expect(lines).toMatch(/watchlists\.lists failed \d+ms/)
    for (const token of s.tokens) {
      expect(lines).not.toContain(token)
      for (const [key, value] of s.kv.data) {
        if (key.startsWith(`oa.${PID}.`)) expect(value).not.toContain(token)
      }
    }
    expect(lines).not.toContain('algo.example.com')
    // the request carried it only as the header
    for (const r of s.server.requests) {
      expect(r.url).toBe(LISTS_URL)
      expect(Object.keys(r.headers).filter((h) => /token|key/i.test(h))).toEqual([])
    }
  })
})

describe('sending and stopping', () => {
  test("with canSend() false nothing is sent; poke() after it turns true sends that open's read once", async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    await flush()
    s.c.poke()
    await flush()
    expect(s.server.reads).toBe(0)
    s.setCanSend(true)
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    s.c.poke()
    await s.c.idle()
    expect(s.server.reads).toBe(1)
    expect(s.view()).toEqual(webView())
  })

  test('forget() deletes webWatchlists, and nothing is written after it', async () => {
    const s = setup()
    await cold(s)
    expect(s.kv.data.has(KEY)).toBe(true)
    await s.c.forget()
    expect(s.kv.data.has(KEY)).toBe(false)
    s.c.open('long')
    s.c.retry()
    await s.c.idle()
    expect(s.kv.data.has(KEY)).toBe(false)
    expect(s.server.reads).toBe(1)
  })

  test('forget() while a read is out: its answer is never kept', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    const gone = s.c.forget()
    s.server.pending[0]?.answer(s.server.reply())
    await gone
    await s.c.idle()
    expect(s.kv.data.has(KEY)).toBe(false)
  })

  test('dispose just as an answer lands (too late to abort it): the answer is never kept', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    await flush()
    // the reply arrives, and the group unmounts before its handlers run
    s.server.pending[0]?.answer(s.server.reply())
    s.c.dispose()
    await s.c.idle()
    expect(s.kv.data.has(KEY)).toBe(false)
  })

  test('dispose stops an open waiting to send: nothing is ever sent', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    s.c.dispose()
    s.setCanSend(true)
    await s.c.idle()
    expect(s.xhrs).toHaveLength(0)
  })

  test("setShown('banks') sets shown and tells the subscribers; the same id again tells nobody", async () => {
    const s = setup()
    await cold(s)
    s.notified.mockClear()
    s.c.setShown('banks')
    expect(s.c.getState().shown).toBe('banks')
    expect(s.notified).toHaveBeenCalledTimes(1)
    s.c.setShown('banks')
    expect(s.notified).toHaveBeenCalledTimes(1)
    // a read keeps the list shown
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState().shown).toBe('banks')
  })
})
