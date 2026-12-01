import { type DeviceAvailability, DISCOVERY_PATH } from '~/core/auth/contract'
import { parseDiscovery } from '~/core/auth/discovery'
import { createDeviceKit } from '~/core/auth/kit'
import { createProfileRepo } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import server2039 from '../../../test/fixtures/openalgo-2.0.3.9/server.json'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { COPY } from './copy'
import { checkServer, routeForDiscovery } from './flow'
import { saveSignIn } from './saveSignIn'

const ORIGIN = 'http://192.168.1.10:5000'

function onDoc(patch: Record<string, unknown> = {}) {
  return {
    device_sign_in: true,
    device_auth_version: 1,
    device_authorization_endpoint: `${ORIGIN}/oauth/device/code`,
    token_endpoint: `${ORIGIN}/oauth/device/token`,
    revocation_endpoint: `${ORIGIN}/oauth/device/revoke`,
    verification_uri: `${ORIGIN}/device`,
    clients_supported: ['openalgo-mobile', 'openalgo-tv'],
    scopes_supported: ['read:market', 'read:account', 'read:charts'],
    api_bearer: true,
    websocket: { url: 'ws://192.168.1.10:8765', reachable_from_network: true },
    ...patch,
  }
}

const parsed = (body: unknown, status = 200): DeviceAvailability =>
  parseDiscovery(
    { status, contentType: 'application/json', text: JSON.stringify(body), json: body },
    ORIGIN,
    { allowDevHosts: false },
  )

const info = (version: string | null, product: 'web' | 'desktop' | null = null) => ({
  version,
  product,
})

describe('routeForDiscovery', () => {
  test('device sign-in on goes to the code', () => {
    expect(routeForDiscovery({ availability: parsed(onDoc()), appInfo: info('2.0.3.8') })).toBe(
      '/device',
    )
  })

  test('turned off goes to the device-off screen', () => {
    const a = parsed({ device_sign_in: false, reason: 'turned_off' })
    expect(routeForDiscovery({ availability: a, appInfo: info('2.0.3.8') })).toBe('/device-off')
  })

  test('server not ready goes to the not-ready screen', () => {
    const a = parsed({ device_sign_in: false, reason: 'server_not_ready' })
    expect(routeForDiscovery({ availability: a, appInfo: info('2.0.3.8') })).toBe('/not-ready')
  })

  test('a server that names itself Desktop in discovery is Desktop when it is off or on', () => {
    const off = parsed({ device_sign_in: false, reason: 'turned_off', product: 'desktop' })
    expect(routeForDiscovery({ availability: off, appInfo: null })).toBe('/device-off')
    expect(
      routeForDiscovery({ availability: parsed(onDoc({ product: 'desktop' })), appInfo: null }),
    ).toBe('/device')
  })

  test('no discovery and product desktop in app-info goes to the not-yet screen', () => {
    expect(
      routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info('1.0.11', 'desktop') }),
    ).toBe('/desktop-not-yet')
  })

  test('no discovery and a 1.x version is Desktop, though app-info names no product', () => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info('1.0.11') })).toBe(
      '/desktop-not-yet',
    )
  })

  test('no discovery on a web version is a server whose proxy dropped the path: device-off', () => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info('2.0.3.8') })).toBe(
      '/device-off',
    )
  })

  test.each(['2.0.2', '2.0.3.6'])('no discovery on web %s is too old: update', (v) => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info(v) })).toBe(
      '/update',
    )
  })

  test('no discovery and a null version is too old: update', () => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info(null) })).toBe(
      '/update',
    )
  })

  test('no discovery at the floor (2.0.3.7) is device-off, the proxy case', () => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: info('2.0.3.7') })).toBe(
      '/device-off',
    )
  })

  test('discovery that cannot be used (version, scopes, address) goes to device-off', () => {
    const a = parsed(onDoc({ device_auth_version: 9 }))
    expect(a.kind).toBe('unusable')
    expect(routeForDiscovery({ availability: a, appInfo: info('2.0.3.8') })).toBe('/device-off')
  })

  test('no discovery and no app-info is not OpenAlgo', () => {
    expect(routeForDiscovery({ availability: { kind: 'absent' }, appInfo: null })).toEqual({
      error: COPY.notOpenAlgo,
    })
  })

  test('discovery with no answer is unreachable, or a ban, or try again', () => {
    const err = (kind: 'Network' | 'IpBanned' | 'Server') =>
      routeForDiscovery({
        availability: {
          kind: 'unknown',
          error: new ApiError({ kind, status: 0, endpoint: DISCOVERY_PATH }),
        },
        appInfo: null,
      })
    expect(err('Network')).toEqual({ error: COPY.unreachable })
    expect(err('Server')).toEqual({ error: COPY.deviceUnknown })
    expect(err('IpBanned')).toEqual({ error: expect.stringMatching(/\S/) })
    expect(err('IpBanned')).not.toEqual({ error: COPY.deviceUnknown })
  })
})

describe('checkServer', () => {
  afterEach(() => jest.restoreAllMocks())
  const deps = (fetch: typeof globalThis.fetch) => ({ fetch, allowDevHosts: false })
  const json = (body: unknown, status = 200) => ({ status, body })

  test('reads discovery at the normalized origin and returns what the screens keep', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json(onDoc()),
      'GET /auth/app-info': json({ version: '2.0.3.9' }),
    })
    const r = await checkServer('192.168.1.10:5000 ', deps(fetch))
    expect(r).toMatchObject({ route: '/device', url: ORIGIN, product: 'web' })
    expect(fetch.calls.map((c) => c.url)).toEqual([
      `${ORIGIN}${DISCOVERY_PATH}`,
      `${ORIGIN}/auth/app-info`,
    ])
  })

  // Discovery's openalgo_version is major.minor only ("2.0"): Settings needs app-info's full one.
  test('with discovery on it reads app-info too, for the full version', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json(onDoc({ openalgo_version: '2.0' })),
      'GET /auth/app-info': json({ version: '2.0.3.9' }),
    })
    expect(await checkServer(ORIGIN, deps(fetch))).toMatchObject({
      route: '/device',
      product: 'web',
      version: '2.0.3.9',
    })
  })

  // Task 11a (owner's TV, 2026-12-01: "OpenAlgo version: Unknown" on 2.0.3.9): what a 2.0.3.9 server
  // sends. Its discovery names major.minor only, by design (`_major_minor`); app-info names it whole.
  test('an OpenAlgo 2.0.3.9 server, as it answers: device sign-in, and the version 2.0.3.9 from app-info', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json(server2039.discovery),
      'GET /auth/app-info': json(server2039.appInfo),
    })
    const r = await checkServer(server2039.origin, deps(fetch))
    expect(r).toMatchObject({ route: '/device', product: 'web', version: '2.0.3.9' })
    expect(server2039.discovery.openalgo_version).toBe('2.0')
  })

  test("with discovery off it reads app-info too, and the route is still discovery's", async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({ device_sign_in: false, reason: 'turned_off' }),
      'GET /auth/app-info': json({ version: '2.0.3.9' }),
    })
    expect(await checkServer(ORIGIN, deps(fetch))).toMatchObject({
      route: '/device-off',
      version: '2.0.3.9',
    })
  })

  test.each([
    ['no reply', 'throw' as const],
    ['a ban', { status: 403, body: 'Access Denied: banned' }],
    ['an HTML page', { status: 200, contentType: 'text/html', body: '<html></html>' }],
    ['a 500', json({ error: 'x' }, 500)],
  ])(
    'app-info that fails (%s) while discovery answers leaves the version unknown, with no error line',
    async (_n, reply) => {
      const fetch = scriptedFetch({
        [`GET ${DISCOVERY_PATH}`]: json(onDoc()),
        'GET /auth/app-info': reply,
      })
      keepExpectedLogs({ info: /\[http\]/, warn: /\[http\]/ })
      const r = await checkServer(ORIGIN, deps(fetch))
      expect(r).toMatchObject({ route: '/device', product: 'web', version: null })
      expect(r).not.toHaveProperty('error')
    },
  )

  test('the full version reaches the saved profile (what Settings shows)', async () => {
    const fake = fakeDeviceAuth({
      origin: ORIGIN,
      routes: { 'GET /auth/app-info': json({ version: '2.0.3.9' }) },
    })
    const r = await checkServer(ORIGIN, deps(fake.fetch))
    if ('error' in r) throw new Error(r.error)
    if (r.availability.kind !== 'on') throw new Error(`discovery is ${r.availability.kind}`)
    const kv = memoryKV()
    const kit = createDeviceKit({
      fetch: fake.fetch,
      secureKV: memoryKV(),
      kv,
      now: () => Date.now(),
      WebSocketImpl: fakeSockets().WebSocketImpl,
      allowDevHosts: false,
      openBrowser: async () => {},
      openURL: async () => {},
      modelName: () => 'Shield',
    })
    const endpoints = r.availability.endpoints
    const started = await kit.start(endpoints, { deviceName: kit.deviceName() })
    if (started.kind !== 'ok') throw new Error(`start is ${started.kind}`)
    fake.approve()
    const polled = await kit.poll(endpoints, started.authorization.deviceCode)
    if (polled.kind !== 'approved') throw new Error(`poll is ${polled.kind}`)
    await saveSignIn(
      {
        origin: r.url,
        product: r.product,
        version: r.version,
        signIn: { tokens: polled.tokens, endpoints, deviceName: kit.deviceName() },
      },
      { kv, uuid: () => 'u-1', now: () => Date.now(), kit },
    )
    expect((await createProfileRepo(kv).load())?.serverVersion).toBe('2.0.3.9')
  })

  test('with no discovery it reads app-info for the version, Desktop by its 1.x version', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({}, 404),
      'GET /auth/app-info': json({ version: '1.0.11' }),
    })
    expect(await checkServer(ORIGIN, deps(fetch))).toMatchObject({
      route: '/desktop-not-yet',
      product: 'desktop',
      version: '1.0.11',
    })
  })

  test('a server that answers neither is not OpenAlgo', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({}, 404),
      'GET /auth/app-info': { status: 200, contentType: 'text/html', body: '<html></html>' },
    })
    expect(await checkServer(ORIGIN, deps(fetch))).toEqual({ error: COPY.notOpenAlgo })
  })

  test('a server that does not answer is unreachable', async () => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: 'throw' })
    expect(await checkServer(ORIGIN, deps(fetch))).toEqual({ error: COPY.unreachable })
  })

  test('app-info that fails after discovery was absent is unreachable', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({}, 404),
      'GET /auth/app-info': 'throw',
    })
    expect(await checkServer(ORIGIN, deps(fetch))).toEqual({ error: COPY.unreachable })
  })

  test('a bad address says so and sends nothing', async () => {
    const fetch = scriptedFetch({})
    const r = await checkServer('', deps(fetch))
    expect(r).toEqual({ error: expect.stringContaining('address') })
    expect(fetch.calls).toEqual([])
  })
})
