import { createTokenStore } from '~/core/auth/tokenStore'
import { deskEnded } from '~/core/chartsync/desk'
import { testFiles } from '~/core/chartsync/testFiles'
import { createProfileRepo } from '~/core/config/profile'
import { createServices, disposeServices, type Services } from '~/core/services/services'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { loadSignedIn } from './signedIn'
import { signOut } from './signOut'

type Seed = Awaited<ReturnType<typeof seedSignedIn>>

const deps = (s: Seed) => ({
  kv: s.kv,
  secureKV: s.secure,
  fetch: s.fake.fetch,
  now: () => Date.now(),
  allowDevHosts: false,
})

const made: Services[] = []
afterEach(() => {
  for (const s of made.splice(0)) disposeServices(s)
  jest.restoreAllMocks()
})

/** The app group's services over the seed, with chart sync's files in memory. */
function services(s: Seed, o: { coldStart?: boolean } = {}) {
  const files = testFiles()
  const onSignedOut = jest.fn()
  const services = createServices(s.profile, {
    ...s.platform,
    chartSync: {
      files,
      xhr: () => {
        throw new Error('chart sync is off for this profile')
      },
      os: 'android',
    },
    onSignedOut,
  })
  made.push(services)
  const started = o.coldStart === false ? Promise.resolve() : services.lifecycle.coldStart()
  return started.then(() => ({ services, files, onSignedOut }))
}

beforeEach(() => {
  // the request and sign-in lines every sign-out makes
  for (const m of ['info', 'debug'] as const) jest.spyOn(console, m).mockImplementation(() => {})
})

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
  const { services: svc, onSignedOut } = await services(s)
  expect(await signOut(svc)).toBe('revoked')
  expect(s.fake.stats.revokes).toBe(1)
  expect(s.fake.grants().every((g) => g.revoked)).toBe(true)
  expect([...s.secure.data.keys()]).toEqual([])
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
  // The profile (the address) stays for the next sign-in.
  expect((await createProfileRepo(s.kv).load())?.restOrigin).toBe(s.profile.restOrigin)
  expect(await loadSignedIn(deps(s))).toBeNull()
  // the screen leaves for the server step itself: the services never do it a second time
  expect(onSignedOut).not.toHaveBeenCalled()
})

test('an unreachable server: the tokens are deleted all the same', async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  s.fake.control.failNext.set('/oauth/device/revoke', 'throw')
  expect(await signOut(svc)).toBe('unreachable')
  expect([...s.secure.data.keys()]).toEqual([])
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
})

test('the refresh token is sent to the revocation endpoint only, never logged', async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  const log = jest.spyOn(console, 'info').mockImplementation(() => {})
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  await signOut(svc)
  const seen = JSON.stringify([...log.mock.calls, ...warn.mock.calls])
  expect(seen).not.toContain(s.tokens.refreshToken)
  expect(seen).not.toContain(s.tokens.accessToken)
  const carried = s.fake.fetch.calls.filter((c) =>
    JSON.stringify(c).includes(s.tokens.refreshToken),
  )
  expect(carried.map((c) => c.url)).toEqual([`${s.profile.restOrigin}/oauth/device/revoke`])
})

test('no refresh token held: nothing is sent, and the result is not "unreachable"', async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s, { coldStart: false })
  s.secure.data.clear()
  expect(await signOut(svc)).toBe('no_token')
  expect(s.fake.stats.revokes).toBe(0)
  expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
})

test('after sign-out, memoryChartSyncFiles lists nothing under chart-sync/<pid>/', async () => {
  const s = await seedSignedIn()
  const { services: svc, files } = await services(s)
  const pid = s.profile.id
  await files.write('document', `chart-sync/${pid}/state.json`, '{"revision":42}')
  await files.write('cache', `chart-sync/${pid}/modules/${'a'.repeat(64)}`, 'study')
  await files.write('document', 'chart-sync/pother/state.json', '{}')
  await s.kv.set(`oa.${pid}.chartSync`, '{"v":1}')
  await signOut(svc)
  expect(await files.list('document', `chart-sync/${pid}`)).toEqual([])
  expect(await files.list('cache', `chart-sync/${pid}/modules`)).toEqual([])
  expect([...files.data.keys()]).toEqual(['document/chart-sync/pother/state.json'])
  expect(s.kv.data.has(`oa.${pid}.chartSync`)).toBe(false)
})

test('tokens that cannot be deleted: it throws, and the quietened sign-in works again', async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  jest.spyOn(s.secure, 'del').mockRejectedValue(new Error('keystore'))
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  await expect(signOut(svc)).rejects.toThrow('keystore')
  expect(svc.session.isLeaving()).toBe(false)
  expect(svc.scheduler.stats().halted).toBe(false)
})

test("after sign-out the TV's desk is gone: no chart setup of this account stays for the next (task 10)", async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  const pid = s.profile.id
  await s.kv.set(
    `oa.${pid}.chartTvDesk`,
    JSON.stringify({ v: 1, signIn: s.profile.auth.signedInAt }),
  )
  await s.kv.set(`oa.pother.chartTvDesk`, '{"v":1}')
  await signOut(svc)
  expect(s.kv.data.has(`oa.${pid}.chartTvDesk`)).toBe(false)
  expect(s.kv.data.has('oa.pother.chartTvDesk')).toBe(true)
})

// Milestone 3, task 2: the web's watchlists kept for this sign-in go with it (design 8).
test("sign-out deletes oa.<pid>.webWatchlists, and only this profile's", async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  const pid = s.profile.id
  const forget = jest.spyOn(svc.watchlists, 'forget')
  // the cold start's own read has ended (this server names no watchlists): only sign-out is left
  await svc.watchlists.idle()
  await s.kv.set(
    `oa.${pid}.webWatchlists`,
    JSON.stringify({
      v: 1,
      signIn: s.profile.auth.signedInAt,
      etag: null,
      lists: [{ id: '1', name: 'Banks', items: [{ exchange: 'NSE', symbol: 'SBIN' }] }],
      fetchedAt: 1,
    }),
  )
  await s.kv.set('oa.pother.webWatchlists', '{"v":1}')
  await signOut(svc)
  expect(forget).toHaveBeenCalledTimes(1)
  expect(s.kv.data.has(`oa.${pid}.webWatchlists`)).toBe(false)
  expect(s.kv.data.has('oa.pother.webWatchlists')).toBe(true)
})

// Final review (task 10 carry): sign-out deleted the desk outside the desk's own order, and the
// chart, still mounted under Settings, kept it again 2 s after its last change. The desk now goes
// in its own order and nothing keeps it again on the services' storage (tvDesk.test.ts has the
// chart's side of it).
test("sign-out ends the desk on the services' storage, the one the chart keeps it on (final review)", async () => {
  const s = await seedSignedIn()
  const { services: svc } = await services(s)
  expect(deskEnded(svc.storage)).toBe(false)
  await signOut(svc)
  expect(deskEnded(svc.storage)).toBe(true)
  expect(s.kv.data.has(`oa.${s.profile.id}.chartTvDesk`)).toBe(false)
})
