import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import DesktopNotYetRoute from '~/app/(onboarding)/desktop-not-yet'
import DeviceOffRoute from '~/app/(onboarding)/device-off'
import NotReadyRoute from '~/app/(onboarding)/not-ready'
import ServerRoute from '~/app/(onboarding)/server'
import UpdateRoute from '~/app/(onboarding)/update'
import { DISCOVERY_PATH } from '~/core/auth/contract'
import { createProfileRepo } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import { scriptedFetch } from '../../../test/helpers/fakeFetch'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type Draft, OnboardingProvider } from './context'
import { COPY } from './copy'

const mockPush = jest.fn()
const mockReplace = jest.fn()
const mockBack = jest.fn()
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, dismissTo: mockBack }),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native')
    return <Text testID="redirect">{href}</Text>
  },
}))

const ORIGIN = 'http://192.168.1.6:5000'
const json = (body: unknown, status = 200) => ({ status, body })
const onDoc = {
  device_sign_in: true,
  device_auth_version: 1,
  device_authorization_endpoint: `${ORIGIN}/oauth/device/code`,
  token_endpoint: `${ORIGIN}/oauth/device/token`,
  revocation_endpoint: `${ORIGIN}/oauth/device/revoke`,
  verification_uri: `${ORIGIN}/device`,
  scopes_supported: ['read:market', 'read:charts'],
  api_bearer: true,
}
/** App-info, which the server step reads after discovery for the full version. */
const APP_INFO = { 'GET /auth/app-info': json({ version: '2.0.3.9' }) }

function renderScreen(
  ui: React.ReactElement,
  fetch: typeof globalThis.fetch,
  initial?: Partial<Draft>,
  kv: KV = memoryKV(),
) {
  return render(
    <OnboardingProvider
      deps={{ fetch, allowDevHosts: false, kv, uuid: () => 'u-1' }}
      initial={initial}
    >
      {ui}
    </OnboardingProvider>,
  )
}

beforeEach(() => {
  mockPush.mockClear()
  mockReplace.mockClear()
  mockBack.mockClear()
})

describe('server screen', () => {
  // empty, not http://192.168.: a public server's owner had to delete it first (M70B, 9 Dec), and a
  // bare address is completed either way (https for a public name, http and :5000 at home)
  test('starts empty with the hint, and the field has the first focus', async () => {
    await renderScreen(<ServerRoute />, scriptedFetch({}))
    expect((await screen.findByTestId('server-url')).props.value).toBe('')
    expect(
      screen.getByText('The address you open OpenAlgo at, for example http://192.168.1.10:5000'),
    ).toBeTruthy()
    expect(screen.getByTestId('server-url').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('server-continue').props.hasTVPreferredFocus).toBeFalsy()
  })

  test('after a sign-out the field holds the last server address, and Continue checks it', async () => {
    // sign-out deletes the tokens and keeps the profile (signOut.ts)
    const kv = memoryKV()
    await createProfileRepo(kv).save({
      id: 'p0123456789ab',
      restOrigin: ORIGIN,
      wsUrl: null,
      feedMode: 'polling',
      httpWarningAcked: false,
      serverVersion: '2.0.3.9',
      serverProduct: 'web',
      broker: null,
      createdAt: 1,
      lastFeedRetryAt: null,
    })
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
    await renderScreen(<ServerRoute />, fetch, undefined, kv)
    const field = await screen.findByTestId('server-url')
    expect(field.props.value).toBe(ORIGIN)
    expect(field.props.hasTVPreferredFocus).toBe(true)
    await fireEvent.press(screen.getByTestId('server-continue'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/device'))
    expect(fetch.calls[0]?.url).toBe(`${ORIGIN}${DISCOVERY_PATH}`)
  })

  test('a store that cannot be read leaves the field empty', async () => {
    const kv = memoryKV()
    kv.get = async () => {
      throw new Error('storage')
    }
    await renderScreen(<ServerRoute />, scriptedFetch({}), undefined, kv)
    expect((await screen.findByTestId('server-url')).props.value).toBe('')
  })

  test.each([['192.168.1.6:5000 '], ['http://192.168.1.6:5000/']])(
    'Select on Continue submits the normalized address from %j',
    async (typed) => {
      const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
      await renderScreen(<ServerRoute />, fetch)
      await fireEvent.changeText(screen.getByTestId('server-url'), typed)
      await fireEvent.press(screen.getByTestId('server-continue'))
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/device'))
      expect(fetch.calls.map((c) => c.url)).toEqual([
        `${ORIGIN}${DISCOVERY_PATH}`,
        `${ORIGIN}/auth/app-info`,
      ])
    },
  )

  test('the keyboard Done key submits too', async () => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
    await renderScreen(<ServerRoute />, fetch)
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent(screen.getByTestId('server-url'), 'submitEditing')
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/device'))
  })

  test('an address with nothing after it says so under the field and goes nowhere', async () => {
    const fetch = scriptedFetch({})
    await renderScreen(<ServerRoute />, fetch)
    await fireEvent.changeText(screen.getByTestId('server-url'), '')
    await fireEvent.press(screen.getByTestId('server-continue'))
    expect(await screen.findByTestId('server-error')).toBeTruthy()
    expect(mockPush).not.toHaveBeenCalled()
    expect(fetch.calls).toEqual([])
  })

  test('unreachable and not OpenAlgo show an error line; the field is still on screen', async () => {
    await renderScreen(<ServerRoute />, scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: 'throw' }))
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent.press(screen.getByTestId('server-continue'))
    expect((await screen.findByTestId('server-error')).props.children).toBe(COPY.unreachable)
    expect(screen.getByTestId('server-url')).toBeTruthy()
    expect(mockPush).not.toHaveBeenCalled()
  })

  test('typing clears the error line', async () => {
    await renderScreen(<ServerRoute />, scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: 'throw' }))
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent.press(screen.getByTestId('server-continue'))
    await screen.findByTestId('server-error')
    await fireEvent.changeText(screen.getByTestId('server-url'), `${ORIGIN}1`)
    expect(screen.queryByTestId('server-error')).toBeNull()
  })

  test.each([
    ['turned off', { device_sign_in: false, reason: 'turned_off' }, '/device-off'],
    ['not ready', { device_sign_in: false, reason: 'server_not_ready' }, '/not-ready'],
  ])('%s routes by discovery', async (_n, body, route) => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(body), ...APP_INFO })
    await renderScreen(<ServerRoute />, fetch)
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent.press(screen.getByTestId('server-continue'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(route))
  })

  test('Desktop by version goes to the not-yet screen', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({}, 404),
      'GET /auth/app-info': json({ version: '1.0.11' }),
    })
    await renderScreen(<ServerRoute />, fetch)
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent.press(screen.getByTestId('server-continue'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/desktop-not-yet'))
  })
})

const webOff: Partial<Draft> = {
  server: {
    url: ORIGIN,
    host: '192.168.1.6:5000',
    availability: { kind: 'off', reason: 'turned_off' },
    product: 'web',
    version: '2.0.3.8',
  },
}

describe('device-off screen', () => {
  test('names Admin, Device sign-in, with the address of its page, and Check again has first focus', async () => {
    await renderScreen(<DeviceOffRoute />, scriptedFetch({}), webOff)
    expect(screen.getByTestId('device-off-fix').props.children).toContain('Admin → Device sign-in')
    expect(screen.getByTestId('device-off-page').props.children).toContain(
      `${ORIGIN}/admin/device-sign-in`,
    )
    expect(screen.getByTestId('device-off-check').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('device-off-back').props.hasTVPreferredFocus).toBeFalsy()
  })

  test('on Desktop the page is /admin', async () => {
    await renderScreen(<DeviceOffRoute />, scriptedFetch({}), {
      server: { ...webOff.server!, product: 'desktop', version: '1.0.11' },
    })
    expect(screen.getByTestId('device-off-page').props.children).toContain(`${ORIGIN}/admin`)
    expect(screen.getByTestId('device-off-page').props.children).not.toContain('device-sign-in')
  })

  test('Check again asks again and replaces this screen when device sign-in is on', async () => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
    await renderScreen(<DeviceOffRoute />, fetch, webOff)
    await fireEvent.press(screen.getByTestId('device-off-check'))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/device'))
    expect(fetch.calls.map((c) => c.url)).toEqual([
      `${ORIGIN}${DISCOVERY_PATH}`,
      `${ORIGIN}/auth/app-info`,
    ])
  })

  test('Check again that finds it still off stays here', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({ device_sign_in: false, reason: 'turned_off' }),
      ...APP_INFO,
    })
    await renderScreen(<DeviceOffRoute />, fetch, webOff)
    await fireEvent.press(screen.getByTestId('device-off-check'))
    await waitFor(() => expect(fetch.calls.length).toBe(2))
    await screen.findByTestId('device-off-check')
    expect(mockReplace).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })

  test('Change server goes back to the server screen', async () => {
    await renderScreen(<DeviceOffRoute />, scriptedFetch({}), webOff)
    await fireEvent.press(screen.getByTestId('device-off-back'))
    expect(mockBack).toHaveBeenCalledWith('/server')
  })

  test('with no server in the draft it goes to the server screen', async () => {
    await renderScreen(<DeviceOffRoute />, scriptedFetch({}))
    expect(screen.getByTestId('redirect').props.children).toBe('/server')
  })
})

describe('desktop-not-yet screen', () => {
  const desktop: Partial<Draft> = {
    server: {
      url: ORIGIN,
      host: '192.168.1.6:5000',
      availability: { kind: 'absent' },
      product: 'desktop',
      version: '1.0.11',
    },
  }

  test('says Desktop has no device sign-in yet, with the version; Check again has first focus', async () => {
    await renderScreen(<DesktopNotYetRoute />, scriptedFetch({}), desktop)
    expect(screen.getByTestId('desktop-not-yet-reason').props.children).toBe(
      'OpenAlgo Desktop does not offer device sign-in yet',
    )
    expect(screen.getByTestId('desktop-not-yet-fix').props.children).toContain(
      'OpenAlgo Desktop 1.0.11',
    )
    expect(screen.getByTestId('desktop-not-yet-check').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('desktop-not-yet-back').props.hasTVPreferredFocus).toBeFalsy()
  })

  test('Check again goes on when Desktop offers it', async () => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
    await renderScreen(<DesktopNotYetRoute />, fetch, desktop)
    await fireEvent.press(screen.getByTestId('desktop-not-yet-check'))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/device'))
  })
})

describe('not-ready screen', () => {
  test('tells the admin what is wrong; Check again has first focus and Change server goes back', async () => {
    await renderScreen(<NotReadyRoute />, scriptedFetch({}), {
      server: { ...webOff.server!, availability: { kind: 'off', reason: 'server_not_ready' } },
    })
    expect(screen.getByTestId('not-ready-fix').props.children).toContain('API_KEY_PEPPER')
    expect(screen.getByTestId('not-ready-check').props.hasTVPreferredFocus).toBe(true)
    await fireEvent.press(screen.getByTestId('not-ready-back'))
    expect(mockBack).toHaveBeenCalledWith('/server')
  })
})

describe('update screen', () => {
  const old: Partial<Draft> = {
    server: {
      url: ORIGIN,
      host: '192.168.1.6:5000',
      availability: { kind: 'absent' },
      product: 'web',
      version: '2.0.3.6',
    },
  }

  test('names the floor, the version and the update steps; Check again has first focus', async () => {
    await renderScreen(<UpdateRoute />, scriptedFetch({}), old)
    expect(screen.getByTestId('update-reason').props.children).toBe(
      'Update OpenAlgo to 2.0.3.7 or later',
    )
    expect(screen.getByTestId('update-fix').props.children).toBe(
      'This server runs OpenAlgo 2.0.3.6.',
    )
    expect(screen.getByTestId('update-native').props.children).toContain('install/update.sh')
    expect(screen.getByTestId('update-docker').props.children).toContain('docker pull')
    expect(screen.getByTestId('update-check').props.hasTVPreferredFocus).toBe(true)
    await fireEvent.press(screen.getByTestId('update-back'))
    expect(mockBack).toHaveBeenCalledWith('/server')
  })

  test('the server screen sends an old web server here', async () => {
    const fetch = scriptedFetch({
      [`GET ${DISCOVERY_PATH}`]: json({}, 404),
      'GET /auth/app-info': json({ version: '2.0.2' }),
    })
    await renderScreen(<ServerRoute />, fetch)
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    await fireEvent.press(screen.getByTestId('server-continue'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/update'))
  })

  test('Check again goes on once the server offers device sign-in', async () => {
    const fetch = scriptedFetch({ [`GET ${DISCOVERY_PATH}`]: json(onDoc), ...APP_INFO })
    await renderScreen(<UpdateRoute />, fetch, old)
    await fireEvent.press(screen.getByTestId('update-check'))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/device'))
  })
})
