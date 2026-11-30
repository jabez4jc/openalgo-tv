// A finished device sign-in in memory stores, as onboarding leaves it: the profile, its sign-in
// record, the tokens in the secure store and the marker. Tokens are made at run time.
import type { DeviceEndpoints, DeviceKit, DeviceSignIn, TokenSet } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { createProfileRepo } from '~/core/config/profile'
import type { SignedInProfile } from '~/features/account/signedIn'
import { saveSignIn } from '~/features/onboarding/saveSignIn'
import { fakeDeviceAuth } from './fakeDeviceAuth'
import { fakeSockets } from './fakeSocket'
import { memoryKV } from './memoryKV'

export const ORIGIN = 'http://192.168.1.6:5000'
export const DEVICE_NAME = 'OpenAlgo TV (Shield)'

export const endpointsFor = (origin: string): DeviceEndpoints => ({
  origin,
  authorization: `${origin}/oauth/device/code`,
  token: `${origin}/oauth/device/token`,
  revocation: `${origin}/oauth/device/revoke`,
  verification: `${origin}/device`,
  scopes: ['read:market', 'read:charts'],
  websocket: { url: null, reachableFromNetwork: true },
})

export async function seedSignedIn(
  o: { version?: string | null; origin?: string; kv?: ReturnType<typeof memoryKV> } = {},
) {
  const origin = o.origin ?? ORIGIN
  const fake = fakeDeviceAuth({ origin })
  const kv = o.kv ?? memoryKV()
  const secure = memoryKV()
  const kit: DeviceKit = createDeviceKit({
    fetch: fake.fetch,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    WebSocketImpl: fakeSockets().WebSocketImpl,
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
  const signIn: DeviceSignIn = { tokens, endpoints: endpointsFor(origin), deviceName: DEVICE_NAME }
  await saveSignIn(
    {
      origin,
      product: 'web',
      version: o.version === undefined ? '2.0.3.7' : o.version,
      signIn,
    },
    { kv, uuid: () => 'u-1234', now: () => Date.now(), kit },
  )
  // Read back, as the app does: the sign-in record is written after the profile.
  const profile = (await createProfileRepo(kv).load()) as SignedInProfile
  return { fake, kv, secure, kit, profile, tokens }
}
