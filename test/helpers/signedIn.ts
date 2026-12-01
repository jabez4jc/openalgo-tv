// A finished device sign-in in memory stores, as onboarding leaves it: the profile, its sign-in
// record, the tokens in the secure store and the marker. Tokens are made at run time. The fake
// OpenAlgo answers `ping` (the services' broker check); `platform` is what the app group's
// services are built from, on the same fakes.
import type { DeviceEndpoints, DeviceKit, DeviceSignIn, TokenSet } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { createProfileRepo } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import type { PlatformDeps } from '~/core/services/services'
import type { SignedInProfile } from '~/features/account/signedIn'
import { saveSignIn } from '~/features/onboarding/saveSignIn'
import { fakeDeviceAuth } from './fakeDeviceAuth'
import type { Route } from './fakeFetch'
import { fakeSockets } from './fakeSocket'
import { memoryKV } from './memoryKV'

export const ORIGIN = 'http://192.168.1.6:5000'
export const DEVICE_NAME = 'OpenAlgo TV (Shield)'

export const endpointsFor = (origin: string, wsUrl: string | null = null): DeviceEndpoints => ({
  origin,
  authorization: `${origin}/oauth/device/code`,
  token: `${origin}/oauth/device/token`,
  revocation: `${origin}/oauth/device/revoke`,
  verification: `${origin}/device`,
  scopes: ['read:market', 'read:charts'],
  websocket: { url: wsUrl, reachableFromNetwork: true },
})

export const PING_OK = {
  status: 200,
  body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
}

/**
 * OpenAlgo's public app-info (`/auth/app-info`) for a server running `version`; an older server's
 * HTML page where it names none.
 */
export const appInfoReply = (version: string | null): Route =>
  version === null
    ? { status: 200, contentType: 'text/html', body: '<html></html>' }
    : { status: 200, body: { status: 'success', version, name: 'OpenAlgo' } }

/**
 * `kv` defaults to a memory store; a test of the real routes passes the app's own (AsyncStorage).
 * `version`: what the sign-in saved, and what the server's app-info names (Settings reads it).
 * `wsUrl`: the live feed's address discovery named (none: the TV polls). `routes`: more of the fake
 * OpenAlgo's routes (the chart's intervals, calendar, history and search; app-info in place of the
 * default).
 */
export async function seedSignedIn<K extends KV = ReturnType<typeof memoryKV>>(
  o: {
    version?: string | null
    origin?: string
    kv?: K
    wsUrl?: string
    routes?: Record<string, Route>
  } = {},
) {
  const origin = o.origin ?? ORIGIN
  const wsUrl = o.wsUrl ?? null
  const version = o.version === undefined ? '2.0.3.7' : o.version
  const fake = fakeDeviceAuth({
    origin,
    wsUrl,
    routes: {
      'POST /api/v1/ping': PING_OK,
      'GET /auth/app-info': appInfoReply(version),
      ...o.routes,
    },
  })
  const kv = o.kv ?? (memoryKV() as KV as K)
  const secure = memoryKV()
  const ws = fakeSockets()
  const kit: DeviceKit = createDeviceKit({
    fetch: fake.fetch,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    WebSocketImpl: ws.WebSocketImpl,
    allowDevHosts: false,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => 'Shield',
  })
  const r = fake.signIn(['read:market', 'read:charts'])
  const tokens: TokenSet = {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresInS: r.expires_in,
    scopes: ['read:market', 'read:charts'],
    deviceId: r.device_id,
    receivedAt: Date.now(),
  }
  const signIn: DeviceSignIn = {
    tokens,
    endpoints: endpointsFor(origin, wsUrl),
    deviceName: DEVICE_NAME,
  }
  await saveSignIn(
    {
      origin,
      product: 'web',
      version,
      signIn,
    },
    { kv, uuid: () => 'u-1234', now: () => Date.now(), kit },
  )
  // Read back, as the app does: the sign-in record is written after the profile.
  const profile = (await createProfileRepo(kv).load()) as SignedInProfile
  const platform: PlatformDeps = {
    fetch: fake.fetch,
    WebSocketImpl: ws.WebSocketImpl,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    allowDevHosts: false,
  }
  return { fake, kv, secure, kit, profile, tokens, ws, platform }
}
