// The sign-out -> sign-in cycle through the real routes: expo-router's renderRouter over src/app,
// with the root layout's native deps swapped for a fake OpenAlgo (an in-memory secure store; the
// app's own AsyncStorage KV, as the onboarding layout uses it). Home -> Settings -> Sign out
// (confirmed) -> /server, which holds the last address -> the device screen's approval -> Home
// says "Signed in to ..." again. It proves the (app) group remounts, so `wiped` and useBoot start
// over, and that no step on the way is a blank screen.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import type { DeviceKit } from '~/core/auth/contract'
import { createTokenStore } from '~/core/auth/tokenStore'
import { asyncStorageKV } from '~/core/config/bindings'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import type { PlatformDeps } from '~/core/services/services'
import type { AccountDeps } from '~/features/account/signedIn'
import { keepExpectedLogs } from './helpers/consoleLogs'
import { ORIGIN, seedSignedIn } from './helpers/signedIn'

// What the root layout provides in the app (core/services/deps.ts binds the native ones).
const mockApp: {
  kit: DeviceKit | null
  deps: AccountDeps | null
  platform: PlatformDeps | null
} = { kit: null, deps: null, platform: null }
jest.mock('~/core/services/deps', () => ({
  get defaultDeviceKit() {
    return mockApp.kit
  },
  get defaultAccountDeps() {
    return mockApp.deps
  },
  get defaultAppDeps() {
    return mockApp.platform
  },
}))

const realFetch = globalThis.fetch

beforeEach(async () => {
  keepExpectedLogs({ info: /\[(http|device|ws)\]/ })
  await AsyncStorage.clear()
  usePrefs.setState({ ...PREFS_DEFAULTS })
})
afterEach(() => {
  globalThis.fetch = realFetch
  mockApp.kit = null
  mockApp.deps = null
  mockApp.platform = null
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('sign out, then sign in again: the app group starts over and Home says where it is signed in', async () => {
  const s = await seedSignedIn({ kv: asyncStorageKV })
  mockApp.kit = s.kit
  mockApp.deps = {
    kv: asyncStorageKV,
    secureKV: s.secure,
    fetch: s.fake.fetch,
    now: () => Date.now(),
    allowDevHosts: false,
  }
  // the app group's services, on the same fake OpenAlgo
  mockApp.platform = s.platform
  // the onboarding layout calls the global fetch
  globalThis.fetch = s.fake.fetch

  const app = await renderRouter('src/app', { initialUrl: '/' })

  // cold start, signed in: Home
  expect(await screen.findByTestId('home-signed-in')).toHaveTextContent(
    'Signed in to 192.168.1.6:5000',
  )
  expect(app.getPathname()).toBe('/')

  // Home -> Settings -> Sign out, confirmed
  await fireEvent.press(screen.getByTestId('top-settings'))
  await screen.findByTestId('settings-sign-out')
  expect(app.getPathname()).toBe('/settings')
  await fireEvent.press(screen.getByTestId('settings-sign-out'))
  await fireEvent.press(screen.getByTestId('settings-confirm-sign-out'))

  // the server step, holding the last address; the tokens are gone and the grant is revoked
  const field = await screen.findByTestId('server-url')
  expect(app.getPathname()).toBe('/server')
  expect(field.props.value).toBe(ORIGIN)
  expect(screen.queryByTestId('home-signed-in')).toBeNull()
  expect(await createTokenStore(s.secure, asyncStorageKV, s.profile.id).hasDevice()).toBe(false)
  expect(s.fake.stats.revokes).toBe(1)
  expect(s.fake.grants()[0]?.revoked).toBe(true)

  // sign in again: Continue -> the code -> approved on the web
  await fireEvent.press(screen.getByTestId('server-continue'))
  await screen.findByTestId('device-code')
  expect(app.getPathname()).toBe('/device')
  s.fake.approve()
  await act(async () => {
    await jest.advanceTimersByTimeAsync(6_000)
  })

  // the app group again, from a fresh boot: Home is signed in, not blank
  expect(await screen.findByTestId('home-signed-in')).toHaveTextContent(
    'Signed in to 192.168.1.6:5000',
  )
  expect(app.getPathname()).toBe('/')
  expect(screen.getByTestId('top-settings').props.hasTVPreferredFocus).toBe(true)
  await waitFor(async () =>
    expect(await createTokenStore(s.secure, asyncStorageKV, s.profile.id).hasDevice()).toBe(true),
  )
  expect(s.fake.grants()).toHaveLength(2)
  expect(s.fake.grants()[1]?.revoked).toBe(false)
  // the second group's services stop with it, inside the test: under renderRouter's fake timers
  // React's act would leave the unmount for a timer that only runs after the test. React finishes
  // it on its scheduler's own turn (setImmediate in Node), which a loaded machine may run after one
  // setTimeout, so the test waits for the tree to go rather than for one turn.
  jest.useRealTimers()
  await app.unmount()
  await waitFor(() => expect(screen.queryByTestId('home-signed-in')).toBeNull())
})
