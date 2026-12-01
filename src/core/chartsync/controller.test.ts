// The chart sync controller (chart sync design 5, 6, 9, 10; TV design 7): when it syncs, what each
// answer leaves, the check before an apply, the epoch each apply moves, and what the grid is told.
// OpenAlgo TV: the projection is the grid's, in memory; a late answer is held only over the TV's
// own changes; Sync now is a long open. The phone's storage gate, before-sync copy and drawing
// budget cases left with the code they tested.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DeviceScope } from '~/core/auth/contract'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import type { XhrLike } from '~/core/http/conditional'
import { ApiError } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import grid8 from '../../../test/fixtures/chartSync/state-reply-grid8.json'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  FETCH_IDLE_MS,
  LONG_BACKGROUND_MS,
  OPEN_WAIT_MS,
  TV_DESK_NAME,
  TV_MAX_PANES,
} from './contract'
import { createChartSyncController, NO_SCOPE_MESSAGE } from './controller'
import { projectGrid } from './projectGrid'
import { ChartSetupSchema } from './schemas'
import { testFiles } from './testFiles'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 10, 30, 4, 0)
const S = 1000
const CS = {
  version: 1,
  state: `${ORIGIN}/chart-sync/api/state`,
  modules: `${ORIGIN}/chart-sync/api/modules/`,
  instrument: `${ORIGIN}/chart-sync/api/instrument`,
}
const TV: DeviceScope[] = ['read:market', 'read:charts']
const FIXTURES = path.join(__dirname, '../../../test/fixtures/chartSync/modules')
const VWAP = readFileSync(path.join(FIXTURES, 'vwap_bands.js'), 'utf8')
const RSI = readFileSync(path.join(FIXTURES, 'rsi_div.oscript'), 'utf8')
const VWAP_SHA = fixture.data.modules.indicators[0]?.sha256 as string
const RSI_SHA = fixture.data.modules.openscript[0]?.sha256 as string
const RSI_REF = { sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }
/** The fixture's store, which names the web's setup with its revision. */
const STORE = fixture.data.store_id
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
/** The grid a document projects to at the TV's cap. */
const gridOf = (doc: unknown) => projectGrid(ChartSetupSchema.parse(clone(doc)), TV_MAX_PANES)
/** The setup a grid page is told for the fixture's revision 42 at `epoch`. */
const setupAt = (epoch: number, revision = 42) => ({
  revision,
  epoch,
  settings: null,
  customIds: fixture.data.custom_ids,
  modules: { indicators: [], openscript: [RSI_REF] },
  customJs: false,
})
/**
 * The fixture's manifest as OpenAlgo 2.0.3.7 sends it to a device (chart_sync_service
 * `device_manifest`): no custom JavaScript indicator, each moved to `skipped` as not_on_devices,
 * sorted by file.
 */
const DEVICE_MODULES = {
  indicators: [],
  openscript: clone(fixture.data.modules.openscript),
  skipped: [
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'not_on_devices' },
  ],
}
const REVISION_0 = {
  ...clone(fixture.data),
  store_id: null,
  revision: 0,
  saved_at: null,
  writer: null,
  workspace_context: null,
  workspace: null,
  drawings: {},
  drawings_changed: {},
  preferences: {},
  custom_ids: {},
}

type Reply = { status: number; body?: string; headers?: Record<string, string> } | 'hang' | 'error'

/** A page as nginx or a proxy writes one (dev/mock-server/rest.mjs RATE_LIMITED.nginx). */
const htmlPage = (status: number, title: string): Reply => ({
  status,
  body: `<html>\r\n<head><title>${title}</title></head>\r\n<body>\r\n<center><h1>${title}</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n`,
  headers: { 'content-type': 'text/html' },
})

class Xhr implements XhrLike {
  readyState = 0
  status = 0
  responseText = ''
  responseType: '' | 'text' = ''
  withCredentials = true
  timeout = 0
  url = ''
  headers: Record<string, string> = {}
  aborted = false
  private res: Record<string, string> = {}
  onreadystatechange: (() => void) | null = null
  onprogress: ((e: { loaded?: number }) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor(private server: FakeServer) {}
  open(_m: string, url: string) {
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  getResponseHeader(k: string) {
    return this.res[k.toLowerCase()] ?? null
  }
  send() {
    this.server.take(this)
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  answer(r: Exclude<Reply, 'hang' | 'error'>) {
    if (this.aborted) return
    this.status = r.status
    this.res = Object.fromEntries(
      Object.entries({ 'content-type': 'application/json', ...r.headers }).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    )
    this.readyState = 2
    this.onreadystatechange?.()
    this.responseText = r.body ?? ''
    this.onprogress?.({ loaded: this.responseText.length })
    this.readyState = 4
    this.onload?.()
  }
}

/** OpenAlgo's chart sync routes as the server PRD writes them, in memory. */
class FakeServer {
  doc: Record<string, unknown> = clone(fixture.data)
  etag = '"cs1-00000000000000000000000000000001"'
  modules: Record<string, string> = { [VWAP_SHA]: VWAP, [RSI_SHA]: RSI }
  /** Replies for the next state reads, in order; then the default. */
  next: Reply[] = []
  requests: { url: string; headers: Record<string, string> }[] = []
  pending: Xhr[] = []
  private n = 1
  get stateReads() {
    return this.requests.filter((r) => r.url.startsWith(CS.state)).length
  }
  /** A save on the web: a new revision and a new ETag. */
  save(patch: (doc: typeof fixture.data) => void = () => {}) {
    const d = this.doc as typeof fixture.data
    patch(d)
    d.revision += 1
    this.n++
    this.etag = `"cs1-${String(this.n).padStart(32, '0')}"`
  }
  /** The state reply as the server sends it now. */
  reply(): Exclude<Reply, 'hang' | 'error'> {
    return {
      status: 200,
      body: JSON.stringify({ status: 'success', data: this.doc }),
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
    if (x.url.startsWith(`${CS.state}?`)) {
      const forced = this.next.shift()
      if (forced) return forced
      if (x.headers['If-None-Match'] === this.etag) {
        return { status: 304, headers: { etag: this.etag } }
      }
      return this.reply()
    }
    if (x.url.startsWith(CS.modules)) {
      const text = this.modules[x.url.slice(CS.modules.length)]
      return text === undefined
        ? { status: 404, body: JSON.stringify({ status: 'error', message: 'changed' }) }
        : { status: 200, body: text, headers: { 'content-type': 'text/plain' } }
    }
    if (x.url.startsWith(`${CS.instrument}?`)) {
      return {
        status: 200,
        body: JSON.stringify({ status: 'success', symbol: 'INFY', contractFound: true }),
      }
    }
    return { status: 404, body: '<html></html>', headers: { 'content-type': 'text/html' } }
  }
}

type SetupOptions = {
  /** False: the profile has no sign-in record (between onboarding's two saves). */
  signedIn?: boolean
  scopes?: DeviceScope[]
  chartSync?: typeof CS | null
  canSend?: boolean
  kv?: ReturnType<typeof memoryKV>
  files?: ReturnType<typeof testFiles>
  server?: FakeServer
  /** The wall clock at the start. */
  at?: number
}

const made: { dispose(): void }[] = []

function setup(o: SetupOptions = {}) {
  const kv = o.kv ?? memoryKV()
  const storage = profileStorage(kv, PID)
  const files = o.files ?? testFiles()
  const server = o.server ?? new FakeServer()
  const xhrs: Xhr[] = []
  let canSend = o.canSend ?? true
  let now = o.at ?? T0
  let mono = 0
  const signedIn = o.signedIn ?? true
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
    ...(signedIn
      ? {
          auth: {
            deviceName: 'OpenAlgo TV (MiTV)',
            deviceId: 'grant-1',
            scopes: o.scopes ?? TV,
            endpoints: {
              origin: ORIGIN,
              authorization: `${ORIGIN}/oauth/device/code`,
              token: `${ORIGIN}/oauth/device/token`,
              revocation: `${ORIGIN}/oauth/device/revoke`,
              verification: `${ORIGIN}/device`,
              scopes: o.scopes ?? TV,
              websocket: { url: null, reachableFromNetwork: true },
              ...(o.chartSync === undefined ? { chartSync: CS } : { chartSync: o.chartSync }),
            },
            signedInAt: T0,
          },
        }
      : {}),
  }
  const bearer = {
    token: jest.fn(async () => 'tok-1'),
    rejected: jest.fn(async () => 'tok-2'),
    accepted: jest.fn(),
  }
  const onBan = jest.fn()
  const c = createChartSyncController({
    profile: () => profile,
    storage,
    platform: {
      files,
      xhr: () => {
        const x = new Xhr(server)
        xhrs.push(x)
        return x
      },
      os: 'android',
    },
    bearer,
    canSend: () => canSend,
    onBan,
    now: () => now,
    monotonicNow: () => mono,
  })
  made.push(c)
  return {
    c,
    kv,
    storage,
    files,
    server,
    xhrs,
    bearer,
    onBan,
    setCanSend(v: boolean) {
      canSend = v
      c.poke()
    },
    /** In the background for `ms` on the monotonic clock and `wall` on the wall clock, then back. */
    async away(ms: number, wall = ms) {
      c.appState('background')
      mono += ms
      now += wall
      c.appState('active')
      await c.idle()
    },
    tick(ms: number) {
      now += ms
    },
  }
}

async function cold(s: ReturnType<typeof setup>) {
  s.c.open('cold')
  await s.c.idle()
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  clearLogs()
})
afterEach(() => {
  for (const c of made.splice(0)) c.dispose()
  jest.useRealTimers()
})

describe('when it syncs (design 5)', () => {
  test('a cold open fetches with the device token and applies at epoch 1; prepareGrid answers that projection', async () => {
    const s = setup()
    await cold(s)
    expect(s.server.stateReads).toBe(1)
    const first = s.server.requests[0]
    expect(first?.url).toBe(`${CS.state}?v=1&budget=1200000`)
    expect(first?.headers.Authorization).toBe('Bearer tok-1')
    expect(first?.headers['If-None-Match']).toBeUndefined()
    expect(s.c.getState()).toEqual({
      status: { kind: 'synced', asOf: null },
      report: {
        drawingsLeftOnWeb: 0,
        skippedModules: [
          { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
        ],
        panesOnWeb: 2,
        // the shared example's two panes fit the grid of four
        panesShown: 2,
      },
      epoch: 1,
      // the server answered now; the grid shows the web's setup, with none of the TV's changes
      syncedAt: T0,
      tv: null,
    })
    expect(await s.c.prepareGrid()).toEqual({
      epoch: 1,
      setup: setupAt(1),
      grid: gridOf(fixture.data),
      // the web setup the page is built from: what a TV change is made over (task 10)
      base: { revision: 42, storeId: STORE, at: T0 },
    })
    // the OpenScript module, fetched once by hash and kept under the cache root; custom JavaScript
    // is never on the TV, so an indicator a server lists is never fetched nor kept
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules)).map((r) => r.url)).toEqual(
      [CS.modules + RSI_SHA],
    )
    expect(s.files.data.get(`cache/chart-sync/${PID}/modules/${RSI_SHA}`)).toBe(RSI)
    expect(s.files.data.has(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`)).toBe(false)
  })

  test('grid8 at the cap of four: the report says 4 of 8, and prepareGrid answers p0..p3 on a 2x2 grid', async () => {
    expect(TV_MAX_PANES).toBe(4)
    const server = new FakeServer()
    server.doc = clone(grid8.data)
    const s = setup({ server })
    await cold(s)
    expect(s.c.getState().report).toMatchObject({ panesOnWeb: 8, panesShown: 4 })
    const prepared = await s.c.prepareGrid()
    const ws = prepared?.grid.workspace as { panes: { id: string }[]; layout: { preset?: string } }
    expect(ws.panes.map((p) => p.id)).toEqual(['p0', 'p1', 'p2', 'p3'])
    expect(ws.layout.preset).toBe('2x2')
    expect(prepared?.grid).toEqual(gridOf(grid8.data))
  })

  test('the manifest OpenAlgo 2.0.3.7 sends a device: no indicator, vwap_bands skipped, chart sync on', async () => {
    const s = setup()
    s.server.doc.modules = DEVICE_MODULES
    // an indicator a cache holds is deleted with the rest the manifest does not list
    s.files.data.set(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`, VWAP)
    await cold(s)
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules)).map((r) => r.url)).toEqual(
      [CS.modules + RSI_SHA],
    )
    expect(s.files.data.has(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`)).toBe(false)
    // not_on_devices is a reason this build reads as 'other': the list then words the page's own
    // reason, custom_js_off
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'synced', asOf: null },
      epoch: 1,
      report: {
        skippedModules: [
          { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
          { file: 'vwap_bands.js', reason: 'other' },
        ],
      },
    })
    expect((await s.c.prepareGrid())?.setup.modules).toEqual({
      indicators: [],
      openscript: [RSI_REF],
    })
    expect(await s.c.readModule('indicator', VWAP_SHA)).toBeNull()
  })

  test('a return after 119 s fetches (a 304) and applies nothing; after 120 s it applies at epoch 2 (Review Focus 4)', async () => {
    const s = setup()
    await cold(s)
    s.c.markTvChange()
    await s.away(LONG_BACKGROUND_MS - S)
    expect(s.server.stateReads).toBe(2)
    expect(s.server.requests.at(-1)?.headers['If-None-Match']).toBe(s.server.etag)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'synced', asOf: null } })
    expect((await s.c.prepareGrid())?.epoch).toBe(1)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(3)
    // every open puts the web's setup back: the TV's changes go with the page the epoch keys
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    expect((await s.c.prepareGrid())?.epoch).toBe(2)
  })

  test('inactive is not a background', async () => {
    const s = setup()
    await cold(s)
    s.c.appState('inactive')
    s.c.appState('active')
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
  })

  test.each([
    // the monotonic clock may stand still while the TV sleeps
    ['the TV slept: 10 min on the wall clock, none on the monotonic one', 0, 10 * 60 * S],
    ['120 s monotonic, the wall clock set back an hour', LONG_BACKGROUND_MS, -3600 * S],
    // a clock change costs at worst one extra apply
    ['10 s away, the wall clock set back an hour', 10 * S, -3600 * S],
    ['10 s away, the wall clock set a day ahead', 10 * S, 86_400 * S],
  ])('%s: a long open, the TV changes go', async (_name, mono, wall) => {
    const s = setup()
    await cold(s)
    s.c.markTvChange()
    await s.away(mono, wall)
    expect(s.server.stateReads).toBe(2)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
  })

  test('a new revision found on a quick return: stored and changed; the next page applies it unless the TV changed the grid', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.server.save()
    s.c.markTvChange()
    await s.away(60 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    expect(
      JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}'),
    ).toMatchObject({ revision: 43 })
    // the page built again in the same epoch (a lost renderer) keeps what the TV shows
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 1, setup: { revision: 42 } })
    expect(s.c.getState().status).toEqual({ kind: 'changed' })
    // with no TV change on screen the next page applies it
    release()
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 2, setup: { revision: 43 } })
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
  })

  test('clearTvChange: the grid shows the web setup again (Web layout), so the next page in the same epoch applies a held revision', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.server.save()
    s.c.markTvChange()
    await s.away(60 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 1, setup: { revision: 42 } })
    s.c.clearTvChange()
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 2, setup: { revision: 43 } })
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    release()
  })

  test('a quick return never applies, even with nothing changed on the TV', async () => {
    const s = setup()
    await cold(s)
    s.server.save()
    await s.away(10 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    // the next long open applies it
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced' } })
    expect((await s.c.prepareGrid())?.setup.revision).toBe(43)
  })

  test('a long return with the grid on screen and the TV changes in it applies: the epoch moves', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.c.markTvChange()
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    expect((await s.c.prepareGrid())?.epoch).toBe(2)
    release()
  })

  test('a page that asks before a cold open can talk: the stored copy is applied once, and the epoch moves once, not twice (task 10)', async () => {
    const kv = memoryKV()
    const files = testFiles()
    const server = new FakeServer()
    const before = setup({ kv, files, server })
    await cold(before)
    before.c.dispose()
    // The TV starts again: the open waits for the unlock, and the chart screen asks for its grid
    // first. Its wait ends before the open's, whose read is out for good.
    const s = setup({ kv, files, server, canSend: false })
    server.next.push('hang')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(10)
    const asked = s.c.prepareGrid()
    await jest.advanceTimersByTimeAsync(500)
    s.setCanSend(true)
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS + 500)
    expect(await asked).toMatchObject({ epoch: 2 })
    expect(s.c.getState().epoch).toBe(2)
    expect(getLogLines().filter((l) => l.includes('applied revision'))).toHaveLength(2)
    // a late answer with a newer revision is applied as after any cold open
    server.save()
    server.pending[0]?.answer(server.reply())
    await s.c.idle()
    expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
  })

  describe('a late answer after a cold start (Review Focus 4)', () => {
    /** A TV that synced before, started again: its fetch answers 5 s late with revision 43. */
    async function lateColdStart() {
      const kv = memoryKV()
      const files = testFiles()
      const server = new FakeServer()
      const before = setup({ kv, files, server })
      await cold(before)
      before.c.dispose()
      const s = setup({ kv, files, server })
      server.save()
      server.next.push('hang')
      s.c.open('cold')
      await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
      // the stored copy is applied at 3 s; the page opens on it
      expect(s.c.getState().epoch).toBe(2)
      const release = s.c.chartMounted()
      expect(await s.c.prepareGrid()).toMatchObject({ epoch: 2, setup: { revision: 42 } })
      const answer = async () => {
        await jest.advanceTimersByTimeAsync(2 * S)
        server.pending[0]?.answer(server.reply())
        await s.c.idle()
      }
      return { s, release, answer }
    }

    test('after 5 s with a chart mounted and no TV change: applied', async () => {
      const { s, release, answer } = await lateColdStart()
      await answer()
      expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
      expect(await s.c.prepareGrid()).toMatchObject({ epoch: 3, setup: { revision: 43 } })
      release()
    })

    test('after markTvChange(): held, and the status is changed', async () => {
      const { s, release, answer } = await lateColdStart()
      s.c.markTvChange()
      await answer()
      expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'changed' } })
      expect(await s.c.prepareGrid()).toMatchObject({ epoch: 2, setup: { revision: 42 } })
      // Sync now brings it in
      await s.c.syncNow()
      expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
      expect(await s.c.prepareGrid()).toMatchObject({ epoch: 3, setup: { revision: 43 } })
      release()
    })
  })

  test('a late answer with a new revision is applied at once when no chart is on screen', async () => {
    const s = setup()
    await cold(s)
    s.server.save()
    s.server.next.push('hang')
    s.c.open('long')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.c.getState().epoch).toBe(2)
    s.c.markTvChange()
    s.server.pending[0]?.answer(s.server.reply())
    await s.c.idle()
    expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
  })

  test('one sync at a time: an open during a sync joins it', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(10)
    s.c.appState('background')
    s.c.appState('active')
    await jest.advanceTimersByTimeAsync(10)
    expect(s.server.stateReads).toBe(1)
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
  })

  test('the apply waits for the unlock, and nothing goes out while not talking', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS * 2)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState()).toMatchObject({ epoch: 0, status: { kind: 'waiting', failed: false } })
    s.c.poke()
    await jest.advanceTimersByTimeAsync(10)
    expect(s.xhrs).toHaveLength(0)
    s.setCanSend(true)
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
    expect(s.c.getState().epoch).toBe(1)
  })
})

describe("the TV's desk: its changes kept across app opens (task 10, ruling M2-R12)", () => {
  const BASE_42 = { revision: 42, storeId: STORE, at: T0 }

  test('markTvChange(base): the state names the base; nothing newer on the web says nothing; clearTvChange lets it go', async () => {
    const s = setup()
    await cold(s)
    s.c.markTvChange(BASE_42)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced' }, tv: BASE_42 })
    s.c.clearTvChange()
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced' }, tv: null })
    // without a base, the TV's change is made over the setup applied now
    s.tick(5 * S)
    s.c.markTvChange()
    expect(s.c.getState().tv).toEqual(BASE_42)
    // a later change with no base keeps the one held
    s.tick(5 * S)
    s.c.markTvChange()
    expect(s.c.getState().tv).toEqual(BASE_42)
    // a page built from the TV's desk names the base the desk was made over
    s.c.markTvChange({ revision: 41, storeId: STORE, at: T0 - 60 * S })
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'changed' },
      tv: { revision: 41, storeId: STORE, at: T0 - 60 * S },
    })
  })

  test('an app open over a kept desk: the web revision newer than its base is changed, the desk stays on the page; Sync now lets it go', async () => {
    const kv = memoryKV()
    const files = testFiles()
    const server = new FakeServer()
    const before = setup({ kv, files, server })
    await cold(before)
    before.c.dispose()
    // the web saves revision 43 while the TV is off; the TV's desk was made over 42
    server.save()
    const s = setup({ kv, files, server })
    const release = s.c.chartMounted()
    s.c.markTvChange(BASE_42)
    await cold(s)
    // the open applies the web's 43 (the page is built again, from the desk) ...
    expect(s.c.getState().epoch).toBe(2)
    // ... and the page built from the desk says so again
    s.c.markTvChange(BASE_42)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'changed' }, tv: BASE_42 })
    // a desk made over the web's own revision says nothing
    s.c.markTvChange({ revision: 43, storeId: STORE, at: T0 })
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced', asOf: null } })
    // a desk made over another store (the web's setup started again) is changed
    s.c.clearTvChange()
    s.c.markTvChange({ revision: 50, storeId: 'another-store', at: T0 })
    expect(s.c.getState().status).toEqual({ kind: 'changed' })
    // a desk made before chart sync had anything: anything saved on the web is newer
    s.c.clearTvChange()
    s.c.markTvChange({ revision: 0, storeId: null, at: null })
    expect(s.c.getState().status).toEqual({ kind: 'changed' })
    // Sync now: the TV's changes go, and the web's setup is applied
    await s.c.syncNow()
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'synced', asOf: null },
      tv: null,
      epoch: 3,
    })
    release()
  })

  test('with a desk on screen a late answer is held, not applied', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.c.markTvChange(BASE_42)
    s.server.save()
    await s.away(60 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 1, base: BASE_42 })
    release()
  })

  test('syncedAt is when the server last answered with the setup the TV has', async () => {
    const s = setup()
    await cold(s)
    expect(s.c.getState().syncedAt).toBe(T0)
    s.tick(60 * S)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState().syncedAt).toBe(T0 + 60 * S + LONG_BACKGROUND_MS)
    // a read with no answer leaves it as it was
    s.server.next.push('error')
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({
      syncedAt: T0 + 60 * S + LONG_BACKGROUND_MS,
      status: { kind: 'synced', asOf: T0 + 60 * S + LONG_BACKGROUND_MS },
    })
  })
})

describe('Sync now', () => {
  test('syncNow() applies like a long open and resolves when it ends', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.c.markTvChange()
    s.server.save()
    s.server.next.push('hang')
    let done = false
    const sync = s.c.syncNow().then(() => {
      done = true
    })
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    // the copy in hand is applied at 3 s, as a long open does: the TV's changes go
    expect(s.c.getState().epoch).toBe(2)
    expect(done).toBe(false)
    // the late answer is the web's newer setup: nothing the TV changed holds it now
    s.server.pending[0]?.answer(s.server.reply())
    await sync
    expect(done).toBe(true)
    expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
    expect((await s.c.prepareGrid())?.setup.revision).toBe(43)
    expect(s.server.stateReads).toBe(2)
    release()
  })

  test('on a server without chart sync it sends nothing and resolves', async () => {
    const s = setup({ chartSync: null })
    await s.c.syncNow()
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 0 })
  })
})

describe('profiles and servers chart sync does not apply to', () => {
  test('a profile with no sign-in record sends nothing, keeps no file, and is off', async () => {
    const s = setup({ signedIn: false })
    await cold(s)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.xhrs).toHaveLength(0)
    expect(s.bearer.token).not.toHaveBeenCalled()
    expect([...s.files.data.keys()]).toEqual([])
    expect(s.c.getState()).toEqual({
      status: { kind: 'off' },
      report: { drawingsLeftOnWeb: 0, skippedModules: [], panesOnWeb: 0, panesShown: 0 },
      epoch: 0,
      syncedAt: null,
      tv: null,
    })
    expect(await s.c.prepareGrid()).toBeNull()
    await expect(
      s.c.instrumentFacts({ symbol: 'INFY', exchange: 'NSE' }, new AbortController().signal),
    ).rejects.toMatchObject({ kind: 'Unsupported' })
  })

  test('an older server (no chart_sync) sends nothing and is off', async () => {
    const s = setup({ chartSync: null })
    await cold(s)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 0 })
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test('endpoints that no longer name this origin (a server move) are off', async () => {
    const s = setup({
      chartSync: { ...CS, state: 'https://old.example.com/chart-sync/api/state' },
    })
    await cold(s)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState().status).toEqual({ kind: 'off' })
  })

  test('a grant without read:charts sends nothing and says so', async () => {
    const s = setup({ scopes: ['read:market'] })
    await cold(s)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState().status).toEqual({ kind: 'no_scope', message: NO_SCOPE_MESSAGE })
    expect(await s.c.prepareGrid()).toBeNull()
  })
})

describe('the answers (design 6)', () => {
  test('200 stores the copy and its ETag; the next read sends If-None-Match; 304 keeps it', async () => {
    const s = setup()
    await cold(s)
    const stored = s.files.data.get(`document/chart-sync/${PID}/state.json`)
    expect(JSON.parse(stored ?? '{}')).toEqual(fixture.data)
    const rec = JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}')
    expect(rec).toMatchObject({
      etag: s.server.etag,
      storeId: '7f3a9c01b2d4e6f8',
      revision: 42,
      fetchedAt: T0,
      epoch: 1,
      applied: { etag: s.server.etag, revision: 42 },
    })
    expect(rec).not.toHaveProperty('beforeSyncTaken')
    s.tick(5 * S)
    await s.away(10 * S)
    expect(s.server.requests.at(-1)?.headers['If-None-Match']).toBe(s.server.etag)
    expect(JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}').fetchedAt).toBe(T0 + 15 * S)
    expect(s.files.data.get(`document/chart-sync/${PID}/state.json`)).toBe(stored)
  })

  test('a 200 with a field this build does not know is taken; one with the stored ETag is a 304', async () => {
    const s = setup()
    s.server.doc.added_later = { anything: true }
    await cold(s)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    const written = s.files.data.get(`document/chart-sync/${PID}/state.json`)
    // a platform cache answering with its own copy
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, revision: 99 } }),
      headers: { etag: s.server.etag },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.files.data.get(`document/chart-sync/${PID}/state.json`)).toBe(written)
  })

  // 1550ac0: a 200 with no ETag names no version, so it is never taken for a 304, even over a copy
  // stored with no ETag either; and a copy with none is compared with the applied one by its store
  // and revision.
  const noEtag = (doc: unknown): Reply => ({
    status: 200,
    body: JSON.stringify({ status: 'success', data: doc }),
  })
  const stored = (s: ReturnType<typeof setup>) => ({
    copy: JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}'),
    record: JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}'),
  })

  test('a 200 with no ETag over a copy stored with none is the new copy, applied at the long open', async () => {
    const s = setup()
    s.server.next.push(noEtag(s.server.doc))
    await cold(s)
    expect(stored(s).record).toMatchObject({ etag: null, applied: { etag: null, revision: 42 } })
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(LONG_BACKGROUND_MS)
    expect(stored(s).copy.revision).toBe(43)
    expect(stored(s).record).toMatchObject({
      etag: null,
      revision: 43,
      lastResult: 'ok',
      applied: { revision: 43 },
    })
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
  })

  test('a 200 with no ETag over a stored ETag replaces the copy: it is no 304', async () => {
    const s = setup()
    await cold(s)
    expect(stored(s).record.etag).toBe(s.server.etag)
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(LONG_BACKGROUND_MS)
    expect(stored(s).copy.revision).toBe(43)
    expect(stored(s).record).toMatchObject({
      etag: null,
      lastResult: 'ok',
      applied: { revision: 43 },
    })
    expect(s.c.getState().epoch).toBe(2)
  })

  test('a quick return with a new revision and no ETag, the TV changed: changed, then applied by Sync now', async () => {
    const s = setup()
    s.server.next.push(noEtag(s.server.doc))
    await cold(s)
    const release = s.c.chartMounted()
    s.c.markTvChange()
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(60 * S)
    expect(stored(s).copy.revision).toBe(43)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    s.server.next.push(noEtag(s.server.doc))
    await s.c.syncNow()
    expect(await s.c.prepareGrid()).toMatchObject({ epoch: 2, setup: { revision: 43 } })
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    release()
  })

  test('started again and not talking yet: the grid opens on the newest local copy', async () => {
    const kv = memoryKV()
    const files = testFiles()
    const first = setup({ kv, files })
    first.server.next.push(noEtag(first.server.doc))
    await cold(first)
    const release = first.c.chartMounted()
    first.c.markTvChange()
    first.server.save()
    first.server.next.push(noEtag(first.server.doc))
    await first.away(60 * S)
    expect(stored(first).copy.revision).toBe(43)
    release()
    first.c.dispose()
    // the next run, its sign-in not working yet: nothing is fetched, the copy on the TV is shown
    const next = setup({ kv, files, canSend: false })
    next.c.open('cold')
    const prepared = next.c.prepareGrid()
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(await prepared).toMatchObject({ epoch: 2, setup: { revision: 43 } })
    expect(next.xhrs).toHaveLength(0)
  })

  test('403 insufficient_scope: no_scope with the server sentence, no request after, nothing applied', async () => {
    const s = setup()
    await cold(s)
    const sentence = 'This device was not allowed to read charts. (server)'
    s.server.next.push({
      status: 403,
      body: JSON.stringify({ status: 'error', message: sentence, error: 'insufficient_scope' }),
      headers: { 'www-authenticate': 'Bearer error="insufficient_scope", scope="read:charts"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'no_scope', message: sentence },
      epoch: 1,
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(2)
    // the page opens on its fallback: nothing of the web's setup applies now
    expect(await s.c.prepareGrid()).toBeNull()
    expect(await s.c.readModule('openscript', RSI_SHA)).toBeNull()
  })

  test('15 s of silence is abandoned; the copy is applied at 3 s and stays, as fetched before', async () => {
    const s = setup()
    await cold(s)
    s.tick(60 * S)
    s.server.next.push('hang')
    s.c.appState('background')
    s.c.appState('active')
    // a quick return: forced long by the clock
    s.c.open('long')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    // the long open joined the quick one; the apply came from the copy at 3 s
    expect(s.c.getState().epoch).toBe(2)
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.server.pending[0]?.aborted).toBe(true)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: T0 })
  })

  test('a TV that synced before: while the first read of this run is out the status names no fetch time; once that read gives no answer it says when the copy was fetched (task 9a fix round 1)', async () => {
    const kv = memoryKV()
    const files = testFiles()
    const server = new FakeServer()
    const before = setup({ kv, files, server })
    await cold(before)
    expect(before.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    before.c.dispose()
    // The app opens again an hour later: the stored record names the copy fetched at T0. Nothing
    // has failed while the read is out, so nothing says the copy is an old one.
    const s = setup({ kv, files, server, at: T0 + 3_600 * S })
    server.next.push('hang')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(0)
    expect(server.stateReads).toBe(2)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    // the open applies the copy at 3 s, the read still out: still nothing to say
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    // 15 s of silence: the read is given up, and the copy in use is the one fetched at T0
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: T0 })
    // the next read is out: the copy is still the one from T0 until it answers
    server.next.push('hang')
    s.c.appState('background')
    s.c.appState('active')
    await jest.advanceTimersByTimeAsync(0)
    expect(server.stateReads).toBe(3)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: T0 })
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    // and one that answers ends it
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
  })

  test('a TV that never fetched: while the first read of this run waits for the unlock or is out, waiting says no read has failed; once one gives no answer it says so (task 9a fix round 2)', async () => {
    const s = setup({ canSend: false })
    s.server.next.push('hang')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(10)
    // locked: nothing is sent, and nothing has failed
    expect(s.server.stateReads).toBe(0)
    expect(s.c.getState().status).toEqual({ kind: 'waiting', failed: false })
    s.setCanSend(true)
    await jest.advanceTimersByTimeAsync(10)
    // the first read is out: still nothing has failed
    expect(s.server.stateReads).toBe(1)
    expect(s.c.getState().status).toEqual({ kind: 'waiting', failed: false })
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 0, status: { kind: 'waiting', failed: false } })
    // 15 s of silence: the read is given up, and the server was not reached
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.c.getState().status).toEqual({ kind: 'waiting', failed: true })
    // the next read is out: the last one still failed until it answers
    s.server.next.push('hang')
    s.c.appState('background')
    s.c.appState('active')
    await jest.advanceTimersByTimeAsync(0)
    expect(s.server.stateReads).toBe(2)
    expect(s.c.getState().status).toEqual({ kind: 'waiting', failed: true })
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    // and one that answers brings the web's setup
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'synced', asOf: null } })
  })

  test('an envelope version this build does not read: update_app, the copy kept, nothing applied', async () => {
    const s = setup()
    await cold(s)
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, version: 2 } }),
      headers: { etag: '"cs1-v2"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    expect(
      JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}').version,
    ).toBe(1)
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test('a refused envelope stays refused through a later failed read: nothing is applied', async () => {
    const s = setup()
    await cold(s)
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, version: 2 } }),
      headers: { etag: '"cs1-v2"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    s.server.next.push('error')
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    // a readable answer ends it
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced', asOf: null }, epoch: 2 })
  })

  test.each([
    [
      '503 check_unavailable',
      { status: 503, body: '{"status":"error","reason":"check_unavailable"}' },
    ],
    ['429', { status: 429, body: '{"status":"error"}' }],
    ['a 500', { status: 500, body: '{"status":"error"}' }],
    ['no reply', 'error' as const],
    ['a body that is not the document', { status: 200, body: '{"status":"success","data":{}}' }],
    ['a body that is not JSON', { status: 200, body: '{"status":' }],
    // Pages, not chart sync gone: the status is read before the content type, as discovery does.
    ["the nginx 429 page of OpenAlgo's docker install", htmlPage(429, '429 Too Many Requests')],
    ["nginx's limit_req 503 page (its default status)", htmlPage(503, '503 Service Unavailable')],
    ['a proxy 502 page', htmlPage(502, '502 Bad Gateway')],
    ['a proxy 504 page', htmlPage(504, '504 Gateway Time-out')],
    ['a 403 page that is no ban and no scope refusal', htmlPage(403, '403 Forbidden')],
  ])('%s keeps the copy and applies it: synced as of the last fetch', async (_name, reply) => {
    const s = setup()
    await cold(s)
    s.tick(60 * S)
    s.server.next.push(reply as Reply)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced', asOf: T0 }, epoch: 2 })
  })

  test('offline on a TV that never fetched: waiting, and the grid opens on its fallback', async () => {
    const s = setup()
    s.server.next.push('error')
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'waiting', failed: true }, epoch: 0 })
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test.each([
    ['a 404 page', htmlPage(404, '404 Not Found')],
    ['a JSON 404', { status: 404, body: '{"status":"error","message":"Not found"}' }],
    ["a 200 page (an older server's web app, or its login page)", htmlPage(200, 'OpenAlgo')],
  ])('%s: chart sync is gone from the server, off; nothing more is asked', async (_n, reply) => {
    const s = setup()
    s.server.next.push(reply)
    await cold(s)
    expect(s.c.getState().status).toEqual({ kind: 'off' })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(1)
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test('chart sync gone after an apply: off, and the grid opens on its fallback', async () => {
    const s = setup()
    await cold(s)
    s.server.next.push({ status: 404, body: '{"status":"error","message":"Not found"}' })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 1 })
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test('a ban goes to the services guard', async () => {
    const s = setup()
    s.server.next.push({
      status: 403,
      body: 'Access Denied: Your IP has been banned',
      headers: { 'content-type': 'text/plain' },
    })
    await cold(s)
    expect(s.onBan).toHaveBeenCalledWith(expect.objectContaining({ kind: 'IpBanned' }))
  })

  test('no request carries an API key; the token travels only as Authorization', async () => {
    const s = setup()
    await cold(s)
    await s.c.instrumentFacts({ symbol: 'M&M', exchange: 'NSE' }, new AbortController().signal)
    // the state, the OpenScript module and the facts
    expect(s.server.requests.length).toBeGreaterThanOrEqual(3)
    for (const r of s.server.requests) {
      expect(r.url).not.toMatch(/apikey|tok-1/i)
      expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toContain('accept-encoding')
      const withToken = Object.entries(r.headers).filter(([, v]) => v.includes('tok-1'))
      expect(withToken).toEqual([['Authorization', 'Bearer tok-1']])
    }
    expect(s.server.requests.at(-1)?.url).toBe(`${CS.instrument}?symbol=M%26M&exchange=NSE`)
    const logs = getLogLines().join('\n')
    expect(logs).not.toContain('tok-1')
    expect(logs).not.toContain(ORIGIN)
  })
})

describe('before an apply: can this build read it (design 9)', () => {
  test.each([
    [
      "a pane's chart.version 3",
      (d: typeof fixture.data) =>
        ((d.workspace.panes[1] as { chart: { version: number } }).chart.version = 3),
    ],
    ['writer.library 3.0.0', (d: typeof fixture.data) => (d.writer.library = '3.0.0')],
  ])('%s applies nothing: update_app, the grid on its fallback', async (_name, patch) => {
    const s = setup()
    await cold(s)
    s.server.save(patch)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    expect(await s.c.prepareGrid()).toBeNull()
  })

  test('a drawings document of version 4 does not stop the apply', async () => {
    const s = setup()
    s.server.save((d) => {
      ;(d.drawings.grid.p0['NSE:INFY'] as { version: number }).version = 4
    })
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced' }, epoch: 1 })
    const infy = (await s.c.prepareGrid())?.grid.drawings.p0?.find((d) => d.symbol === 'INFY')
    expect(infy?.doc).toMatchObject({ version: 4 })
  })

  test('revision 0 (nothing saved on the web): empty, no workspace, modules load', async () => {
    const s = setup()
    s.server.doc = clone(REVISION_0)
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'empty' }, epoch: 0 })
    expect(await s.c.prepareGrid()).toEqual({
      epoch: 0,
      setup: {
        revision: 0,
        epoch: 0,
        settings: null,
        customIds: {},
        modules: { indicators: [], openscript: [RSI_REF] },
        customJs: false,
      },
      grid: {
        workspace: null,
        settings: {},
        drawings: {},
        favorites: [],
        report: { panesOnWeb: 0, panesShown: 0, drawingsLeftOnWeb: 0 },
      },
      // revision 0's: a TV change over it is made over nothing saved on the web
      base: { revision: 0, storeId: null, at: T0 },
    })
  })

  test("revision 0 after an apply (the server's store was reset): empty, the applied custom ids kept", async () => {
    const s = setup()
    await cold(s)
    s.server.doc = clone(REVISION_0)
    s.server.etag = '"cs1-ffffffffffffffffffffffffffffffff"'
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'empty' }, epoch: 1 })
    expect(await s.c.prepareGrid()).toMatchObject({
      epoch: 1,
      setup: { revision: 0, epoch: 1, customIds: fixture.data.custom_ids },
      grid: { workspace: null },
    })
  })
})

describe('what the grid is told', () => {
  test('the applied setup: custom ids and verified OpenScript; no custom JS, no indicator, the settings per pane', async () => {
    const s = setup()
    await cold(s)
    const prepared = await s.c.prepareGrid()
    expect(prepared?.setup).toEqual(setupAt(1))
    expect(prepared?.grid.settings).toEqual({ p0: { 'canvas.grid.vertLines': false } })
    // a module whose bytes changed on disk is not offered
    s.files.data.set(`cache/chart-sync/${PID}/modules/${RSI_SHA}`, 'tampered')
    expect((await s.c.prepareGrid())?.setup.modules.openscript).toEqual([])
  })

  test('prepareGrid waits at most OPEN_WAIT_MS for an open in progress', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    let answered = false
    const p = s.c.prepareGrid().then((r) => {
      answered = true
      return r
    })
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS - 1)
    expect(answered).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    expect(await p).toBeNull()
  })

  test("readModule serves only an OpenScript hash the setup lists, only intact; readModule('indicator', sha) is always null", async () => {
    const s = setup()
    await cold(s)
    expect(await s.c.readModule('openscript', RSI_SHA)).toBe(RSI)
    // an indicator is never served, even one whose bytes the cache holds
    s.files.data.set(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`, VWAP)
    expect(await s.c.readModule('indicator', VWAP_SHA)).toBeNull()
    expect(await s.c.readModule('indicator', RSI_SHA)).toBeNull()
    // an indicator hash is never a script
    expect(await s.c.readModule('openscript', VWAP_SHA)).toBeNull()
    expect(await s.c.readModule('openscript', 'f'.repeat(64))).toBeNull()
    s.files.data.set(`cache/chart-sync/${PID}/modules/${RSI_SHA}`, 'tampered')
    expect(await s.c.readModule('openscript', RSI_SHA)).toBeNull()
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules))).toHaveLength(1)
  })

  test('instrument facts: GET with the token, the body as it came; a refusal is an ApiError', async () => {
    const s = setup()
    await cold(s)
    const body = await s.c.instrumentFacts(
      { symbol: 'INFY', exchange: 'NSE' },
      new AbortController().signal,
    )
    expect(body).toEqual({ status: 'success', symbol: 'INFY', contractFound: true })
    const t = setup({ canSend: false })
    await expect(
      t.c.instrumentFacts({ symbol: 'INFY', exchange: 'NSE' }, new AbortController().signal),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('sign-out and dispose', () => {
  test("forget deletes both folders and the record, and the TV's desk; nothing is written after", async () => {
    const s = setup()
    await cold(s)
    await s.kv.set(`oa.${PID}.chartTvDesk`, '{"v":1}')
    expect(TV_DESK_NAME).toBe('chartTvDesk')
    expect([...s.files.data.keys()].length).toBeGreaterThan(0)
    await s.c.forget()
    expect([...s.files.data.keys()]).toEqual([])
    expect(s.kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
    expect(s.kv.data.has(`oa.${PID}.chartTvDesk`)).toBe(false)
    s.c.open('long')
    await s.c.idle()
    expect([...s.files.data.keys()]).toEqual([])
  })

  test('dispose stops an open waiting for the unlock: nothing is ever sent', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    s.c.dispose()
    s.setCanSend(true)
    await s.c.idle()
    expect(s.xhrs).toHaveLength(0)
  })
})
