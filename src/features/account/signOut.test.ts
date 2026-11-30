import { createTokenStore } from '~/core/auth/tokenStore'
import { createProfileRepo } from '~/core/config/profile'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { loadSignedIn } from './signedIn'
import { signOut } from './signOut'

const deps = (s: Awaited<ReturnType<typeof seedSignedIn>>) => ({
  kv: s.kv,
  secureKV: s.secure,
  fetch: s.fake.fetch,
  now: () => Date.now(),
  allowDevHosts: false,
})

async function signedInProfile(s: Awaited<ReturnType<typeof seedSignedIn>>) {
  const p = await loadSignedIn(deps(s))
  if (!p) throw new Error('not signed in')
  return p
}

test('loadSignedIn: a finished sign-in is signed in; no profile, or no marker, is not', async () => {
  const s = await seedSignedIn()
  expect((await loadSignedIn(deps(s)))?.id).toBe(s.profile.id)
  await createTokenStore(s.secure, s.kv, s.profile.id).clear()
  expect(await loadSignedIn(deps(s))).toBeNull()
  const empty = await seedSignedIn()
  empty.kv.data.clear()
  expect(await loadSignedIn(deps(empty))).toBeNull()
})

test('a reachable server: the grant is revoked there and the tokens are deleted', async () => {
  const s = await seedSignedIn()
  const p = await signedInProfile(s)
  expect(await signOut(p, deps(s))).toBe('revoked')
  expect(s.fake.stats.revokes).toBe(1)
  expect(s.fake.grants().every((g) => g.revoked)).toBe(true)
  expect([...s.secure.data.keys()]).toEqual([])
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
  // The profile (the address) stays for the next sign-in.
  expect((await createProfileRepo(s.kv).load())?.restOrigin).toBe(s.profile.restOrigin)
  expect(await loadSignedIn(deps(s))).toBeNull()
})

test('an unreachable server: the tokens are deleted all the same', async () => {
  const s = await seedSignedIn()
  const p = await signedInProfile(s)
  s.fake.control.failNext.set('/oauth/device/revoke', 'throw')
  expect(await signOut(p, deps(s))).toBe('unreachable')
  expect([...s.secure.data.keys()]).toEqual([])
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
})

test('the refresh token is sent to the revocation endpoint only, never logged', async () => {
  const s = await seedSignedIn()
  const p = await signedInProfile(s)
  const log = jest.spyOn(console, 'info').mockImplementation(() => {})
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  await signOut(p, deps(s))
  const seen = JSON.stringify([...log.mock.calls, ...warn.mock.calls])
  expect(seen).not.toContain(s.tokens.refreshToken)
  expect(seen).not.toContain(s.tokens.accessToken)
  log.mockRestore()
  warn.mockRestore()
})

test('no refresh token held: nothing is sent, and the result is not "unreachable"', async () => {
  const s = await seedSignedIn()
  const p = await signedInProfile(s)
  s.secure.data.clear()
  expect(await signOut(p, deps(s))).toBe('no_token')
  expect(s.fake.stats.revokes).toBe(0)
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
})
