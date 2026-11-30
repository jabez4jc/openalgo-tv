// Saves an approved sign-in (design 7.1 step 5): the profile first, then `kit.save` (the tokens to
// the secure store, the profile's sign-in record, the marker last), so boot sees a finished
// sign-in or none. Nothing here writes a secret. Trimmed from the phone's saveOnboarding: the TV
// has no capability table, feed test or http warning.
import type { DeviceKit, DeviceSignIn } from '~/core/auth/contract'
import type { ServerProduct } from '~/core/config/product'
import { createProfileRepo, newProfileId, type ServerProfile } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'

export type Approved = {
  /** The address the server step checked; a sign-in another origin issued is refused. */
  origin: string
  product: ServerProduct
  version: string | null
  signIn: DeviceSignIn
}

export async function saveSignIn(
  r: Approved,
  d: { kv: KV; uuid: () => string; now: () => number; kit: Pick<DeviceKit, 'save'> },
): Promise<ServerProfile> {
  if (r.signIn.endpoints.origin !== r.origin) throw new Error('the sign-in is for another server')
  const repo = createProfileRepo(d.kv)
  const existing = await repo.load()
  const wsUrl = r.signIn.endpoints.websocket.url
  const profile: ServerProfile = {
    id: existing?.id ?? newProfileId(d.uuid()),
    restOrigin: r.origin,
    wsUrl,
    feedMode: wsUrl ? 'live' : 'polling',
    httpWarningAcked: existing?.httpWarningAcked ?? false,
    serverVersion: r.version,
    serverProduct: r.product,
    broker: null,
    createdAt: existing?.createdAt ?? d.now(),
    lastFeedRetryAt: null,
  }
  await repo.save(profile)
  await d.kit.save(profile.id, r.signIn)
  return profile
}
