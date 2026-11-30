// Whether this TV holds a finished device sign-in (design 7.1: the profile with its sign-in
// record, and the marker the sign-in writes last). The tokens themselves are not read here.
import { createTokenStore } from '~/core/auth/tokenStore'
import { createProfileRepo, type ProfileAuth, type ServerProfile } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import type { SecureKV } from '~/core/credentials/secureKV'

export type AccountDeps = {
  kv: KV
  secureKV: SecureKV
  fetch: typeof fetch
  now: () => number
  allowDevHosts: boolean
}

export type SignedInProfile = ServerProfile & { auth: ProfileAuth }

/** The active profile when it is signed in, else null (first run, or signed out). */
export async function loadSignedIn(d: Pick<AccountDeps, 'kv' | 'secureKV'>) {
  const profile = await createProfileRepo(d.kv).load()
  if (!profile?.auth) return null
  if (!(await createTokenStore(d.secureKV, d.kv, profile.id).hasDevice())) return null
  return profile as SignedInProfile
}
