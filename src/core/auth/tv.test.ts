// The TV as a device sign-in client (design 3 and 9; CLAUDE.md "Charting only"): it signs in as
// `openalgo-tv`, asks for market data and charts only whatever else the server offers, names
// itself "OpenAlgo TV", and a server that does not list it as a client cannot sign it in.
import { createProfileRepo } from '~/core/config/profile'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeDeviceAuth, fakeDeviceCode } from '../../../test/helpers/fakeDeviceAuth'
import { scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  DEVICE_CLIENT_ID,
  DEVICE_SCOPES,
  type DeviceScope,
  REQUIRED_SCOPES,
  TV_SCOPES,
} from './contract'
import { deviceNameFrom, FALLBACK_DEVICE_NAME } from './deviceName'
import { parseDiscovery } from './discovery'
import { createDeviceKit, type DeviceKitDeps } from './kit'
import { refusalFor } from './scopes'
import { createDeviceSession } from './session'
import { createTokenStore } from './tokenStore'
import { createDeviceWire, requestedScopes } from './wire'

const ORIGIN = 'http://192.168.1.20:5000'

/** A discovery document at ORIGIN that offers every scope there is. */
const discovery = (patch: Record<string, unknown> = {}) => ({
  device_sign_in: true,
  device_auth_version: 1,
  openalgo_version: '2.0.3.8',
  device_authorization_endpoint: `${ORIGIN}/oauth/device/code`,
  token_endpoint: `${ORIGIN}/oauth/device/token`,
  revocation_endpoint: `${ORIGIN}/oauth/device/revoke`,
  verification_uri: `${ORIGIN}/device`,
  clients_supported: ['openalgo-mobile', 'openalgo-tv'],
  scopes_supported: [...DEVICE_SCOPES],
  api_bearer: true,
  websocket: { url: 'ws://192.168.1.20:8765', reachable_from_network: true },
  ...patch,
})

const CODE_REPLY = {
  status: 200,
  body: {
    device_code: fakeDeviceCode(),
    user_code: 'BDKF-QRTW',
    verification_uri: `${ORIGIN}/device`,
    verification_uri_complete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
    expires_in: 600,
    interval: 5,
  },
}

/** A form body's fields, decoded. */
function formFields(body: unknown): Record<string, string> {
  if (typeof body !== 'string') throw new Error('not a form body')
  return Object.fromEntries(
    body.split('&').map((p) => {
      const [k = '', v = ''] = p.split('=')
      return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, ' '))]
    }),
  )
}

function kitOver(fetch: typeof globalThis.fetch, o: Partial<DeviceKitDeps> = {}) {
  return createDeviceKit({
    fetch,
    secureKV: memoryKV(),
    kv: memoryKV(),
    now: () => 5_000,
    WebSocketImpl: fakeSockets().WebSocketImpl,
    allowDevHosts: false,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => 'MiTV-MOOQ0',
    ...o,
  })
}

beforeEach(() => keepExpectedLogs({ info: /\[(http|device)\]/ }))
afterEach(() => jest.restoreAllMocks())

test('the TV signs in as the openalgo-tv client', () => {
  expect(DEVICE_CLIENT_ID).toBe('openalgo-tv')
})

test('it asks for market data and charts only: never account, never trading', () => {
  expect(TV_SCOPES).toEqual(['read:market', 'read:charts'])
  expect(TV_SCOPES).not.toContain('read:account')
  expect(TV_SCOPES).not.toContain('write:orders')
  // what a sign-in cannot do without is among what the TV asks for
  for (const s of REQUIRED_SCOPES) expect(TV_SCOPES).toContain(s)
})

describe('the device-code request the kit sends', () => {
  async function codeRequest(scopesSupported: readonly string[]) {
    const fetch = scriptedFetch({
      'GET /.well-known/openalgo-device': {
        status: 200,
        body: discovery({ scopes_supported: scopesSupported }),
      },
      'POST /oauth/device/code': CODE_REPLY,
    })
    const kit = kitOver(fetch)
    const a = await kit.readDiscovery(ORIGIN)
    if (a.kind !== 'on') throw new Error(`discovery is ${a.kind}`)
    const started = await kit.start(a.endpoints, { deviceName: kit.deviceName() })
    expect(started.kind).toBe('ok')
    const sent = fetch.calls.filter((c) => c.url === `${ORIGIN}/oauth/device/code`)
    expect(sent).toHaveLength(1)
    return formFields(sent[0]?.body)
  }

  test('asks for read:market read:charts as openalgo-tv, though the server offers all four', async () => {
    expect(await codeRequest(DEVICE_SCOPES)).toEqual({
      client_id: 'openalgo-tv',
      scope: 'read:market read:charts',
      device_name: 'OpenAlgo TV (MiTV-MOOQ0)',
    })
  })

  test('a server without read:charts is asked for market data alone', async () => {
    const f = await codeRequest(['read:market', 'read:account', 'write:orders'])
    expect(f.scope).toBe('read:market')
    expect(f.client_id).toBe('openalgo-tv')
  })

  test('the scope field is never empty: read:market is always named', () => {
    // an empty `scope` would leave the choice to the server's defaults, read:account among them
    expect(requestedScopes({ scopes: [] })).toEqual(['read:market'])
    expect(requestedScopes({ scopes: ['read:charts', 'write:orders'] })).toEqual([
      'read:market',
      'read:charts',
    ])
  })

  // the refresh grant's client_id is wire.test.ts's (the kit has no refresh)
  test('the poll and the revoke name openalgo-tv too', async () => {
    const fake = fakeDeviceAuth({ origin: ORIGIN, scopesSupported: [...DEVICE_SCOPES] })
    const kit = kitOver(fake.fetch)
    const a = await kit.readDiscovery(ORIGIN)
    if (a.kind !== 'on') throw new Error(`discovery is ${a.kind}`)
    const started = await kit.start(a.endpoints, { deviceName: kit.deviceName() })
    if (started.kind !== 'ok') throw new Error(`start is ${started.kind}`)
    fake.approve()
    const polled = await kit.poll(a.endpoints, started.authorization.deviceCode)
    expect(polled.kind === 'approved' && polled.tokens.scopes).toEqual([
      'read:market',
      'read:charts',
    ])
    if (polled.kind === 'approved') await kit.revoke(a.endpoints, polled.tokens.refreshToken)
    const device = fake.fetch.calls.filter((c) => c.url.includes('/oauth/device/'))
    expect(device.map((c) => formFields(c.body).client_id)).toEqual([
      'openalgo-tv',
      'openalgo-tv',
      'openalgo-tv',
    ])
  })
})

// Defence in depth: a server that grants more than the TV asked for (all four scopes) is never
// taken up on it. What the poll, the saved sign-in and every refresh keep is TV_SCOPES, so order
// writes and account reads are refused unsent.
describe('the scopes a TV keeps are TV_SCOPES, whatever the server grants', () => {
  const PID = 'p0123456789ab'

  async function grantedAll() {
    const fake = fakeDeviceAuth({ origin: ORIGIN, scopesSupported: [...DEVICE_SCOPES] })
    const kv = memoryKV()
    const secureKV = memoryKV()
    // the kit's clock is 5 s after the epoch: the saved access token has long lapsed
    const kit = kitOver(fake.fetch, { kv, secureKV })
    const a = await kit.readDiscovery(ORIGIN)
    if (a.kind !== 'on') throw new Error(`discovery is ${a.kind}`)
    const started = await kit.start(a.endpoints, { deviceName: kit.deviceName() })
    if (started.kind !== 'ok') throw new Error(`start is ${started.kind}`)
    fake.approve([...DEVICE_SCOPES])
    const polled = await kit.poll(a.endpoints, started.authorization.deviceCode)
    if (polled.kind !== 'approved') throw new Error(`poll is ${polled.kind}`)
    return { fake, kv, secureKV, kit, endpoints: a.endpoints, tokens: polled.tokens }
  }

  test('the approval and the saved sign-in hold read:market read:charts only', async () => {
    const g = await grantedAll()
    expect(g.fake.grants()[0]?.scopes).toEqual([...DEVICE_SCOPES])
    expect(g.tokens.scopes).toEqual([...TV_SCOPES])
    await createProfileRepo(g.kv).save({
      id: PID,
      restOrigin: ORIGIN,
      wsUrl: null,
      feedMode: 'polling',
      httpWarningAcked: false,
      serverVersion: '2.0.3.9',
      serverProduct: 'web',
      broker: null,
      createdAt: 5_000,
      lastFeedRetryAt: null,
    })
    await g.kit.save(PID, { tokens: g.tokens, endpoints: g.endpoints, deviceName: 'OpenAlgo TV' })
    const stored = (await createProfileRepo(g.kv).load())?.auth?.scopes ?? []
    expect(stored).toEqual([...TV_SCOPES])
    expect(refusalFor('placeorder', stored)).toMatchObject({ kind: 'NotPermitted', status: 0 })
    expect(refusalFor('funds', stored)).toMatchObject({ kind: 'NotPermitted', status: 0 })
    expect(refusalFor('quotes', stored)).toBeNull()
  })

  test('a refresh that answers all four keeps TV_SCOPES, and the session refuses orders and account reads unsent', async () => {
    const g = await grantedAll()
    const wire = createDeviceWire({ fetch: g.fake.fetch, now: () => Date.now() })
    const refreshed = await wire.refresh(g.endpoints, g.tokens.refreshToken)
    expect(refreshed.kind === 'ok' && refreshed.tokens.scopes).toEqual([...TV_SCOPES])

    // the session's own refresh (the stored access token has lapsed) adopts nothing wider
    const store = createTokenStore(g.secureKV, g.kv, PID)
    if (refreshed.kind !== 'ok') throw new Error(`refresh is ${refreshed.kind}`)
    await store.write({
      refresh: refreshed.tokens.refreshToken,
      access: refreshed.tokens.accessToken,
      expiresInS: 900,
      receivedAt: 5_000,
    })
    await store.mark()
    let held: readonly DeviceScope[] = [...TV_SCOPES]
    const adopted: (readonly DeviceScope[])[] = []
    const session = createDeviceSession({
      store,
      wire,
      endpoints: () => g.endpoints,
      scopes: () => held,
      onScopes: (next) => {
        adopted.push(next)
        held = next
      },
      readDiscovery: async () => ({ kind: 'on', endpoints: g.endpoints }),
      deviceName: () => 'OpenAlgo TV',
      signedOut: { halt: () => {}, notice: async () => {}, leave: () => {} },
      now: () => Date.now(),
    })
    try {
      await session.unlock()
      const before = g.fake.stats.refreshes
      await session.requestAuth.credential('quotes', { order: false })
      expect(g.fake.stats.refreshes).toBe(before + 1)
      expect(adopted).toEqual([])
      expect(held).toEqual([...TV_SCOPES])
      await expect(
        session.requestAuth.credential('placeorder', { order: true }),
      ).rejects.toMatchObject({ kind: 'NotPermitted', status: 0 })
      await expect(session.requestAuth.credential('funds', { order: false })).rejects.toMatchObject(
        { kind: 'NotPermitted', status: 0 },
      )
    } finally {
      session.dispose()
    }
  })
})

test('check after approval sends ping alone: never funds or any account route', async () => {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    routes: {
      'POST /api/v1/ping': {
        status: 200,
        body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
      },
    },
  })
  const t = fake.signIn([...TV_SCOPES])
  const r = await kitOver(fake.fetch).check(ORIGIN, {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresInS: 900,
    scopes: [...TV_SCOPES],
    deviceId: t.device_id,
    receivedAt: 5_000,
  })
  expect(r).toEqual({ kind: 'ok', brokerSession: 'active', broker: 'zerodha' })
  expect(fake.fetch.calls.map((c) => c.url)).toEqual([`${ORIGIN}/api/v1/ping`])
})

test('the device name is "OpenAlgo TV", with the model when there is one', () => {
  expect(FALLBACK_DEVICE_NAME).toBe('OpenAlgo TV')
  expect(deviceNameFrom('MiTV-MOOQ0').startsWith('OpenAlgo TV')).toBe(true)
  expect(deviceNameFrom('MiTV-MOOQ0')).toBe('OpenAlgo TV (MiTV-MOOQ0)')
  expect(deviceNameFrom(null)).toBe('OpenAlgo TV')
  expect(deviceNameFrom('小米')).toBe('OpenAlgo TV')
  const long = deviceNameFrom('x'.repeat(60))
  expect(long).toHaveLength(40)
  expect(long.startsWith('OpenAlgo TV (')).toBe(true)
  expect(long.endsWith(')')).toBe(true)
  expect(kitOver(scriptedFetch({}), { modelName: () => null }).deviceName()).toBe('OpenAlgo TV')
})

test('a server that lists only openalgo-mobile as a client is unusable for the TV', () => {
  const raw = (doc: Record<string, unknown>) => ({
    status: 200,
    contentType: 'application/json',
    text: JSON.stringify(doc),
    json: doc,
  })
  const parse = (doc: Record<string, unknown>) =>
    parseDiscovery(raw(doc), ORIGIN, { allowDevHosts: false })
  expect(parse(discovery({ clients_supported: ['openalgo-mobile'] }))).toEqual({
    kind: 'unusable',
    reason: 'version',
  })
  expect(parse(discovery({ clients_supported: ['openalgo-tv'] })).kind).toBe('on')
  // a server without Account for devices still signs the TV in
  expect(parse(discovery({ scopes_supported: ['read:market', 'read:charts'] })).kind).toBe('on')
})
