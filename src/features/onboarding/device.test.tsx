import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler } from 'react-native'
import DeviceRoute from '~/app/(onboarding)/device'
import {
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceKit,
  DeviceKitContext,
} from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { asyncStorageKV } from '~/core/config/bindings'
import { createProfileRepo } from '~/core/config/profile'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type Draft, OnboardingProvider } from './context'

const mockQrValues: string[] = []
jest.mock('~/ui/QrCode', () => ({
  QrCode: ({ value, testID }: { value: string; testID?: string }) => {
    const { Text } = require('react-native')
    mockQrValues.push(value)
    return <Text testID={testID}>{value}</Text>
  },
}))
const mockReplace = jest.fn()
const mockDismissTo = jest.fn()
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, dismissTo: mockDismissTo, push: jest.fn() }),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native')
    return <Text testID="redirect">{href}</Text>
  },
}))

const ORIGIN = 'http://192.168.1.6:5000'
const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:charts'],
  websocket: { url: null, reachableFromNetwork: true },
}
const on: DeviceAvailability = { kind: 'on', endpoints: ENDPOINTS }
const DRAFT: Draft = {
  server: {
    url: ORIGIN,
    host: '192.168.1.6:5000',
    availability: on,
    product: 'web',
    version: '2.0.3.7',
  },
}

function setup(o: { secure?: ReturnType<typeof memoryKV> } = {}) {
  const fake = fakeDeviceAuth({ origin: ORIGIN })
  const secure = o.secure ?? memoryKV()
  const kit = createDeviceKit({
    fetch: fake.fetch,
    secureKV: secure,
    kv: asyncStorageKV,
    now: () => Date.now(),
    WebSocketImpl: fakeSockets().WebSocketImpl,
    allowDevHosts: false,
    openBrowser: jest.fn(async () => {}),
    openURL: jest.fn(async () => {}),
    modelName: () => 'Pixel 8',
  })
  return { fake, kit, secure }
}

async function show(kit: DeviceKit, draft: Draft = DRAFT) {
  const deps = {
    fetch: jest.fn() as never,
    allowDevHosts: false,
    kv: asyncStorageKV,
    uuid: () => 'u-1234',
  }
  return render(
    <DeviceKitContext.Provider value={kit}>
      <OnboardingProvider deps={deps} initial={draft}>
        <DeviceRoute />
      </OnboardingProvider>
    </DeviceKitContext.Provider>,
  )
}

/** Lets the code request and its first poll timer settle. */
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(0)
  })
const tick = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

let backHandlers: Array<() => boolean> = []
beforeEach(async () => {
  jest.useFakeTimers({ now: Date.UTC(2026, 10, 30, 10, 0) })
  mockReplace.mockClear()
  mockDismissTo.mockClear()
  backHandlers = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    backHandlers.push(h as () => boolean)
    return {
      remove: () => {
        backHandlers = backHandlers.filter((x) => x !== h)
      },
    }
  })
  await AsyncStorage.clear()
  jest.spyOn(console, 'info').mockImplementation(() => {})
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('shows the grouped code, the verification address, the QR of the complete link and what it asks', async () => {
  const { kit } = setup()
  await show(kit)
  await settle()
  const code = screen.getByTestId('device-code').props.children as string
  expect(code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/)
  expect(screen.getByTestId('device-link').props.children).toContain(`${ORIGIN}/device`)
  const qr = screen.getByTestId('device-qr')
  expect(qr).toBeTruthy()
  expect(screen.getByText('This TV asks to: see market data, see your chart setup.')).toBeTruthy()
  expect(screen.getByTestId('device-expiry').props.children).toBe('Code expires in 10:00')
})

test('the QR value is verification_uri_complete', async () => {
  const { kit } = setup()
  const start = jest.spyOn(kit, 'start')
  await show(kit)
  await settle()
  const r = await start.mock.results[0]?.value
  const { verificationUriComplete, verificationUri, userCode } = r.authorization
  expect(verificationUriComplete).not.toBe(verificationUri)
  expect(verificationUriComplete).not.toBe(userCode)
  expect(mockQrValues.at(-1)).toBe(verificationUriComplete)
  expect(screen.getByTestId('device-qr').props.children).toBe(verificationUriComplete)
})

test('the code is grouped XXXX-XXXX whatever the server sends', async () => {
  const { kit } = setup()
  const real = kit.start.bind(kit)
  jest.spyOn(kit, 'start').mockImplementation(async (e, o) => {
    const r = await real(e, o)
    if (r.kind !== 'ok') return r
    const code = r.authorization.userCode.replace('-', '')
    const uri = r.authorization.verificationUri
    return {
      kind: 'ok',
      authorization: {
        ...r.authorization,
        userCode: code,
        verificationUriComplete: `${uri}?user_code=${code}`,
      },
    }
  })
  await show(kit)
  await settle()
  expect(screen.getByTestId('device-code').props.children).toMatch(/^[A-Z]{4}-[A-Z]{4}$/)
})

test('Back and Change server do nothing while the approval is being saved; the save then navigates', async () => {
  const { kit, fake } = setup()
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const realSave = kit.save.bind(kit)
  jest.spyOn(kit, 'save').mockImplementation(async (pid, s) => {
    await gate
    await realSave(pid, s)
  })
  jest.spyOn(kit, 'revoke')
  await show(kit)
  await settle()
  fake.approve()
  await tick(5_000)
  expect(screen.getByTestId('device-status').props.children).toBe('Approved. Signing in…')
  let handled = false
  await act(async () => {
    handled = backHandlers[0]?.() ?? false
  })
  expect(handled).toBe(true)
  await fireEvent.press(screen.getByTestId('device-change-server'))
  expect(mockDismissTo).not.toHaveBeenCalled()
  expect(kit.revoke).not.toHaveBeenCalled()
  expect(mockReplace).not.toHaveBeenCalled()
  await act(async () => {
    release()
    await jest.advanceTimersByTimeAsync(0)
  })
  expect(mockReplace).toHaveBeenCalledWith('/(app)')
  expect(kit.revoke).not.toHaveBeenCalled()
})

test('the countdown runs from expires_in', async () => {
  const { kit } = setup()
  await show(kit)
  await settle()
  await tick(61_000)
  expect(screen.getByTestId('device-expiry').props.children).toBe('Code expires in 8:59')
})

test('on expiry the code is replaced, Get a new code has focus, and the old poll stops', async () => {
  const { kit, fake } = setup()
  await show(kit)
  await settle()
  await tick(5_000)
  const polls = fake.stats.polls
  expect(polls).toBeGreaterThan(0)
  await tick(600_000)
  expect(screen.getByText('Code expired')).toBeTruthy()
  expect(screen.queryByTestId('device-code')).toBeNull()
  expect(screen.queryByTestId('device-qr')).toBeNull()
  expect(screen.getByTestId('device-restart').props.hasTVPreferredFocus).toBe(true)
  const after = fake.stats.polls
  await tick(60_000)
  expect(fake.stats.polls).toBe(after)
  // the button asks for a new code
  await fireEvent.press(screen.getByTestId('device-restart'))
  await settle()
  expect(fake.stats.codeRequests).toBe(2)
  expect(screen.getByTestId('device-code')).toBeTruthy()
})

test('approval stores the tokens in the secure store, never in AsyncStorage, and replaces to /(app)', async () => {
  const { kit, fake, secure } = setup()
  await show(kit)
  await settle()
  fake.approve()
  await tick(5_000)
  await settle()
  expect(mockReplace).toHaveBeenCalledWith('/(app)')
  const stored = [...secure.data.values()].join('|')
  expect(stored).toContain('oadr_')
  const keys = await AsyncStorage.getAllKeys()
  const values = (await AsyncStorage.multiGet(keys)).map(([, v]) => v).join('|')
  expect(values).not.toContain('oadr_')
  const profile = await createProfileRepo(asyncStorageKV).load()
  expect(profile?.restOrigin).toBe(ORIGIN)
  expect(profile?.auth?.scopes).toEqual(['read:market', 'read:charts'])
  // no token in what is on screen
  expect(JSON.stringify(screen.toJSON())).not.toContain('oadr_')
})

test('Back stops polling and returns to /server', async () => {
  const { kit, fake } = setup()
  await show(kit)
  await settle()
  await tick(5_000)
  expect(backHandlers).toHaveLength(1)
  let handled = false
  await act(async () => {
    handled = backHandlers[0]?.() ?? false
  })
  expect(handled).toBe(true)
  expect(mockDismissTo).toHaveBeenCalledWith('/server')
  const polls = fake.stats.polls
  await tick(30_000)
  expect(fake.stats.polls).toBe(polls)
})

test('Change server stops polling and returns to /server', async () => {
  const { kit, fake } = setup()
  await show(kit)
  await settle()
  await tick(5_000)
  await fireEvent.press(screen.getByTestId('device-change-server'))
  expect(mockDismissTo).toHaveBeenCalledWith('/server')
  const polls = fake.stats.polls
  await tick(30_000)
  expect(fake.stats.polls).toBe(polls)
})

test('unmounting stops the poll', async () => {
  const { kit, fake } = setup()
  const view = await show(kit)
  await settle()
  await tick(5_000)
  await view.unmount()
  const polls = fake.stats.polls
  await tick(30_000)
  expect(fake.stats.polls).toBe(polls)
})

test('denied offers a new code', async () => {
  const { kit, fake } = setup()
  await show(kit)
  await settle()
  fake.deny()
  await tick(5_000)
  expect(screen.getByText('Sign-in was denied on the OpenAlgo web.')).toBeTruthy()
  expect(screen.getByTestId('device-restart')).toBeTruthy()
})

test('without a server in the draft it goes to /server', async () => {
  const { kit } = setup()
  await show(kit, {})
  expect(screen.getByTestId('redirect').props.children).toBe('/server')
})

test('a sign-in that cannot be saved is revoked and a new code is asked for', async () => {
  const { kit, fake } = setup()
  jest.spyOn(kit, 'save').mockRejectedValue(new Error('disk full'))
  jest.spyOn(kit, 'revoke')
  await show(kit)
  await settle()
  fake.approve()
  await tick(5_000)
  await settle()
  expect(mockReplace).not.toHaveBeenCalled()
  expect(kit.revoke).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('device-error')).toBeTruthy()
  expect(fake.stats.codeRequests).toBe(2)
})
