import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { useState } from 'react'
import { BackHandler } from 'react-native'
import AppLayout from '~/app/(app)/_layout'
import HomeRoute from '~/app/(app)/index'
import SettingsRoute from '~/app/(app)/settings'
import { createTokenStore } from '~/core/auth/tokenStore'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { AccountProvider, SignedInProvider } from '~/features/account/context'
import { SETTINGS_COPY } from '~/features/account/copy'
import { tokens } from '~/ui/tokens'
import { memoryKV } from './helpers/memoryKV'
import { DEVICE_NAME, seedSignedIn } from './helpers/signedIn'

const mockReplace = jest.fn()
const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: jest.fn(),
    dismissTo: jest.fn(),
  }),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native')
    return <Text testID="redirect">{href}</Text>
  },
  Stack: () => {
    const { Text } = require('react-native')
    return <Text testID="stack">stack</Text>
  },
}))

/** Home with Settings pushed over it, as the app group's stack has them; Back pops Settings. */
const popSettings = { current: () => {} }
function HomeUnderSettings() {
  const [settings, setSettings] = useState(true)
  popSettings.current = () => setSettings(false)
  return (
    <>
      <HomeRoute />
      {settings ? <SettingsRoute /> : null}
    </>
  )
}

/** Select on Sign out, then on the confirm's Sign out. */
async function signOutConfirmed() {
  await fireEvent.press(screen.getByTestId('settings-sign-out'))
  await fireEvent.press(screen.getByTestId('settings-confirm-sign-out'))
}

type Seed = Awaited<ReturnType<typeof seedSignedIn>>
const accountDeps = (s: Seed) => ({
  kv: s.kv,
  secureKV: s.secure,
  fetch: s.fake.fetch,
  now: () => Date.now(),
  allowDevHosts: false,
})

beforeEach(async () => {
  mockReplace.mockClear()
  mockPush.mockClear()
  await AsyncStorage.clear()
  usePrefs.setState({ ...PREFS_DEFAULTS })
})
afterEach(() => jest.restoreAllMocks())

describe('cold start (the app group)', () => {
  test('no profile opens /server', async () => {
    const s = await seedSignedIn()
    s.kv.data.clear()
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <AppLayout />
      </AccountProvider>,
    )
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
  })

  test('a profile whose tokens were deleted opens /server', async () => {
    const s = await seedSignedIn()
    await createTokenStore(s.secure, s.kv, s.profile.id).clear()
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <AppLayout />
      </AccountProvider>,
    )
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
  })

  test('a signed-in profile opens the app (Home)', async () => {
    const s = await seedSignedIn()
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <AppLayout />
      </AccountProvider>,
    )
    expect(await screen.findByTestId('stack')).toBeTruthy()
    expect(screen.queryByTestId('redirect')).toBeNull()
  })
})

describe('Home', () => {
  async function home() {
    const s = await seedSignedIn()
    const backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      backs.push(h as () => boolean)
      return { remove: () => {} }
    })
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <SignedInProvider profile={s.profile}>
          <HomeRoute />
        </SignedInProvider>
      </AccountProvider>,
    )
    return { s, backs }
  }

  test('says which server it is signed in to, with the top bar', async () => {
    await home()
    expect(screen.getByTestId('home-signed-in')).toHaveTextContent('Signed in to 192.168.1.6:5000')
    for (const id of ['top-watchlist', 'top-chart', 'top-option-chain', 'top-settings']) {
      expect(screen.getByTestId(id)).toBeTruthy()
    }
  })

  test('Watchlist, Chart and Option chain are shown but not selectable; Settings opens Settings', async () => {
    await home()
    for (const id of ['top-watchlist', 'top-chart', 'top-option-chain']) {
      await fireEvent.press(screen.getByTestId(id))
    }
    expect(mockPush).not.toHaveBeenCalled()
    expect(screen.getByTestId('top-watchlist').props.accessibilityState?.disabled).toBe(true)
    await fireEvent.press(screen.getByTestId('top-settings'))
    expect(mockPush).toHaveBeenCalledWith('/settings')
  })

  test('a muted line under the top bar says Watchlist, Chart and Option chain come next', async () => {
    await home()
    const line = screen.getByTestId('home-coming')
    expect(line.props.children).toBe('Watchlist, Chart and Option chain come in the next update.')
    // muted, as the disabled items are (the theme is dark by default)
    expect(line).toHaveStyle({ color: tokens.dark.mutedForeground })
  })

  test('Settings has the one preferred focus', async () => {
    await home()
    expect(screen.getByTestId('top-settings').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('top-chart').props.hasTVPreferredFocus).toBeFalsy()
  })

  test('Back on Home is the system default: no handler, no sign-out', async () => {
    const { s, backs } = await home()
    expect(backs).toEqual([])
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(true)
    expect(s.fake.stats.revokes).toBe(0)
  })
})

describe('Settings', () => {
  async function settings(version: string | null = '2.0.3.7') {
    const s = await seedSignedIn({ version })
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <SignedInProvider profile={s.profile}>
          <SettingsRoute />
        </SignedInProvider>
      </AccountProvider>,
    )
    return s
  }

  test('shows the server address, the OpenAlgo version, the app version and the theme', async () => {
    await settings()
    expect(screen.getByTestId('settings-server')).toHaveTextContent('http://192.168.1.6:5000')
    expect(screen.getByTestId('settings-openalgo')).toHaveTextContent('2.0.3.7')
    expect(screen.getByTestId('settings-app')).toHaveTextContent('0.1.0')
    expect(screen.getByTestId('settings-theme')).toHaveTextContent('Dark')
    expect(screen.getByTestId('settings-sign-out')).toBeTruthy()
  })

  test('an OpenAlgo that named no version reads as unknown', async () => {
    await settings(null)
    expect(screen.getByTestId('settings-openalgo')).toHaveTextContent(SETTINGS_COPY.unknown)
  })

  test('the theme toggles between Dark and Light and is persisted', async () => {
    await settings()
    await fireEvent.press(screen.getByTestId('settings-theme'))
    expect(usePrefs.getState().theme).toBe('light')
    expect(screen.getByTestId('settings-theme')).toHaveTextContent('Light')
    await waitFor(async () => {
      expect(JSON.parse((await AsyncStorage.getItem('oa.prefs.v1')) ?? '{}').state.theme).toBe(
        'light',
      )
    })
    await fireEvent.press(screen.getByTestId('settings-theme'))
    expect(usePrefs.getState().theme).toBe('dark')
  })

  test('the theme row has the one preferred focus; Sign out has not', async () => {
    await settings()
    expect(screen.getByTestId('settings-theme').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('settings-sign-out').props.hasTVPreferredFocus).toBeFalsy()
  })

  test('Select on Sign out asks first: Cancel has the first focus, and nothing is sent yet', async () => {
    const s = await settings()
    await fireEvent.press(screen.getByTestId('settings-sign-out'))
    expect(screen.getByTestId('settings-confirm')).toHaveTextContent(
      'Sign out of OpenAlgo on this TV?',
    )
    expect(screen.getByTestId('settings-cancel')).toHaveTextContent('Cancel')
    expect(screen.getByTestId('settings-confirm-sign-out')).toHaveTextContent('Sign out')
    expect(screen.getByTestId('settings-cancel').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('settings-confirm-sign-out').props.hasTVPreferredFocus).toBeFalsy()
    expect(screen.getByTestId('settings-theme').props.hasTVPreferredFocus).toBeFalsy()
    expect(s.fake.stats.revokes).toBe(0)
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(true)
  })

  test('Cancel does nothing: no revoke, the tokens stay, and Sign out has the focus again', async () => {
    const s = await settings()
    await fireEvent.press(screen.getByTestId('settings-sign-out'))
    await fireEvent.press(screen.getByTestId('settings-cancel'))
    expect(screen.queryByTestId('settings-confirm')).toBeNull()
    expect(screen.getByTestId('settings-sign-out').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('settings-theme').props.hasTVPreferredFocus).toBeFalsy()
    await act(async () => {})
    expect(s.fake.stats.revokes).toBe(0)
    expect([...s.secure.data.keys()]).not.toEqual([])
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(true)
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('Back on the confirm cancels it, and nothing is signed out', async () => {
    let backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      backs.push(h as () => boolean)
      return {
        remove: () => {
          backs = backs.filter((x) => x !== h)
        },
      }
    })
    const s = await settings()
    expect(backs).toEqual([])
    await fireEvent.press(screen.getByTestId('settings-sign-out'))
    expect(backs).toHaveLength(1)
    await act(async () => {
      expect(backs.at(-1)?.()).toBe(true)
    })
    expect(screen.queryByTestId('settings-confirm')).toBeNull()
    expect(backs).toEqual([])
    expect(s.fake.stats.revokes).toBe(0)
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(true)
  })

  test('Sign out revokes at the server, deletes the tokens and opens /server', async () => {
    const s = await settings()
    await signOutConfirmed()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    expect(s.fake.stats.revokes).toBe(1)
    expect([...s.secure.data.keys()]).toEqual([])
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
    expect(screen.queryByTestId('settings-unreachable')).toBeNull()
  })

  test('with the server unreachable the tokens are deleted and the message shows before /server', async () => {
    const s = await settings()
    s.fake.control.failNext.set('/oauth/device/revoke', 'throw')
    await signOutConfirmed()
    const msg = await screen.findByTestId('settings-unreachable')
    expect(msg).toHaveTextContent(
      `Could not reach OpenAlgo to sign this TV out there. It will be signed out on this TV only; remove '${DEVICE_NAME}' on the OpenAlgo web's Connected devices page.`,
    )
    expect(msg.props.children).toBe(SETTINGS_COPY.revokeFailed(DEVICE_NAME))
    expect([...s.secure.data.keys()]).toEqual([])
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
    expect(mockReplace).not.toHaveBeenCalled()
    expect(screen.getByTestId('settings-continue').props.hasTVPreferredFocus).toBe(true)
    await fireEvent.press(screen.getByTestId('settings-continue'))
    expect(mockReplace).toHaveBeenCalledWith('/server')
  })

  test('Back on the unreachable notice goes to /server and Home no longer looks signed in', async () => {
    const s = await seedSignedIn()
    let backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      backs.push(h as () => boolean)
      return {
        remove: () => {
          backs = backs.filter((x) => x !== h)
        },
      }
    })
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <SignedInProvider profile={s.profile}>
          <HomeRoute />
          <SettingsRoute />
        </SignedInProvider>
      </AccountProvider>,
    )
    expect(screen.getByTestId('home-signed-in')).toBeTruthy()
    s.fake.control.failNext.set('/oauth/device/revoke', 'throw')
    await signOutConfirmed()
    await screen.findByTestId('settings-unreachable')
    expect(screen.queryByTestId('home-signed-in')).toBeNull()
    expect(screen.getByTestId('redirect')).toHaveTextContent('/server')
    const back = backs.at(-1)
    expect(back?.()).toBe(true)
    expect(mockReplace).toHaveBeenCalledWith('/server')
  })

  test('Back while the sign-out is in flight: once the tokens are gone Home opens /server, not a blank screen', async () => {
    const s = await seedSignedIn()
    // the revoke waits until the test lets it go, then finds no server
    let release = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (String(input).endsWith('/oauth/device/revoke')) {
        await held
        throw new TypeError('Network request failed')
      }
      return s.fake.fetch(input, init)
    }
    await render(
      <AccountProvider deps={{ ...accountDeps(s), fetch }}>
        <SignedInProvider profile={s.profile}>
          <HomeUnderSettings />
        </SignedInProvider>
      </AccountProvider>,
    )
    await signOutConfirmed()
    expect(screen.getByTestId('settings-confirm-sign-out')).toHaveTextContent(
      SETTINGS_COPY.signingOut,
    )
    // Back pops Settings while the revoke is out: Home is on screen again
    await act(async () => popSettings.current())
    expect(screen.queryByTestId('settings-confirm-sign-out')).toBeNull()
    expect(screen.getByTestId('home-signed-in')).toBeTruthy()
    await act(async () => release())
    await waitFor(async () =>
      expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false),
    )
    // nothing signed in shows, and Home sends the TV to the server step itself (Settings, gone,
    // could not show its notice or navigate)
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
    expect(screen.queryByTestId('home-signed-in')).toBeNull()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('with no refresh token nothing is sent and the unreachable sentence is not shown', async () => {
    const s = await settings()
    s.secure.data.clear()
    await signOutConfirmed()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    expect(s.fake.stats.revokes).toBe(0)
    expect(screen.queryByTestId('settings-unreachable')).toBeNull()
  })

  test('a store that cannot delete says so and stays on Settings', async () => {
    const s = await settings()
    jest.spyOn(s.secure, 'del').mockRejectedValue(new Error('keystore'))
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    await signOutConfirmed()
    expect(await screen.findByTestId('settings-error')).toHaveTextContent(SETTINGS_COPY.failed)
    expect(mockReplace).not.toHaveBeenCalled()
    await act(async () => {})
  })
})
