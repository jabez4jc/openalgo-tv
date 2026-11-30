// Sign out of this TV (design 5.5, device sign-in design 12.4): the device is signed out on
// OpenAlgo first, then its tokens and marker are deleted whether or not the server answered. The
// profile stays, so the server step pre-fills its address for the next sign-in (server.tsx). The
// TV has no running services container, so the device session is built here just for its refresh
// token and its wipe.

import { readDiscovery } from '~/core/auth/discovery'
import { createDeviceSession } from '~/core/auth/session'
import { createTokenStore } from '~/core/auth/tokenStore'
import { createDeviceWire } from '~/core/auth/wire'
import { keylessClient } from '~/core/http/clients'
import type { AccountDeps, SignedInProfile } from './signedIn'

/**
 * 'revoked' when OpenAlgo answered; 'unreachable' when a revoke was sent and failed; 'no_token' when
 * no refresh token was held, so nothing was sent. The tokens are gone in every case.
 */
export async function signOut(
  profile: SignedInProfile,
  d: AccountDeps,
): Promise<'revoked' | 'unreachable' | 'no_token'> {
  const auth = profile.auth
  const wire = createDeviceWire({ fetch: d.fetch, now: d.now })
  const session = createDeviceSession({
    store: createTokenStore(d.secureKV, d.kv, profile.id),
    wire,
    endpoints: () => auth.endpoints,
    scopes: () => auth.scopes,
    // A sign-out never refreshes, so discovery is not read here; the answer is for the type.
    readDiscovery: () =>
      readDiscovery(keylessClient(auth.endpoints.origin, d.fetch), auth.endpoints.origin, {
        allowDevHosts: d.allowDevHosts,
      }),
    deviceName: () => auth.deviceName,
    signedOut: { halt: () => {}, notice: async () => {}, leave: () => {} },
    now: d.now,
  })
  try {
    const token = await session.refreshToken()
    const result = token ? await wire.revoke(auth.endpoints, token) : 'no_token'
    await session.wipe()
    return result
  } finally {
    session.dispose()
  }
}
