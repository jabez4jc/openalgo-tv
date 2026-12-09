import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { createContext, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, type AppStateStatus, BackHandler } from 'react-native'
import AppLayout from '~/app/(app)/_layout'
import ChartRoute from '~/app/(app)/index'
import OptionChainRoute from '~/app/(app)/optionchain'
import SettingsRoute from '~/app/(app)/settings'
import WatchlistRoute from '~/app/(app)/watchlist'
import { SIGNED_OUT_NOTICE_KEY } from '~/core/auth/notice'
import { createTokenStore } from '~/core/auth/tokenStore'
import { ChartSyncContext } from '~/core/chartsync/contract'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { createProfileRepo } from '~/core/config/profile'
import { PingSchema } from '~/core/http/schemas'
import { useConnection } from '~/core/services/connection'
import { PlatformProvider, type Services } from '~/core/services/services'
import type { DomHostProps } from '~/dom/bridge/DomHost'
import {
  type DomEvent,
  GRID_TOPICS,
  type GridDomProps,
  type GridReady,
  type NativeToDom,
} from '~/dom/bridge/protocol'
import { AccountProvider, SignedInProvider, useSignedInState } from '~/features/account/context'
import { SETTINGS_COPY, SETTINGS_HINT, SETTINGS_SIGNING_OUT } from '~/features/account/copy'
import { EMPTY_GRID, useGridStore } from '~/features/chart/gridStore'
import { TV_DESK_NAME } from '~/features/chart/tvDesk'
import * as focusRequest from '~/ui/tv/requestTVFocus'
import server2039 from './fixtures/openalgo-2.0.3.9/server.json'
import { chainReply } from './helpers/chains'
import { expectLog, keepExpectedLogs } from './helpers/consoleLogs'
import { type FakeChartSync, fakeChartSync } from './helpers/fakeChartSync'
import { AUTH_OK } from './helpers/fakeSocket'
import { DEVICE_NAME, seedSignedIn } from './helpers/signedIn'

/**
 * The routes the app group's stack has, bottom to top, for a case that follows them (ChartStack):
 * the router's push puts one on top, and back takes it off.
 */
const mockNav = {
  stack: ['/'] as readonly string[],
  subs: new Set<() => void>(),
  set(next: readonly string[]) {
    mockNav.stack = next
    for (const fn of Array.from(mockNav.subs)) fn()
  },
}
/** Whether the screen reading it is the one in front: each screen of a ChartStack has its own. */
const mockInFront = createContext(true)
const mockReplace = jest.fn()
const mockPush = jest.fn((href: unknown) => mockNav.set([...mockNav.stack, String(href)]))
const mockBack = jest.fn(() => mockNav.set(mockNav.stack.slice(0, -1)))
/** The services the app group's stack sees, each time it renders. */
const mockSeen: { services: Services[] } = { services: [] }
/** The screens the app group's stack shows; none: a marker. */
const mockStack: { screen: (() => ReactNode) | null } = { screen: null }
/** The query of the newest `/optionchain` route on the stack, as expo-router hands it (decoded). */
const mockOptionChainParams = (): Record<string, string> => {
  const href = [...mockNav.stack].reverse().find((r) => r.startsWith('/optionchain'))
  const query = href?.split('?')[1] ?? ''
  return Object.fromEntries(new URLSearchParams(query).entries())
}
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockOptionChainParams(),
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: mockBack,
    canGoBack: () => mockNav.stack.length > 1,
    dismissTo: jest.fn(),
  }),
  // In front, as the app group's first screen is; in a ChartStack, only the screen on top.
  useIsFocused: () => require('react').useContext(mockInFront),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native')
    return <Text testID="redirect">{href}</Text>
  },
  Stack: () => {
    const { Text } = require('react-native')
    const { useServices } = require('~/core/services/services')
    const s = useServices()
    if (!mockSeen.services.includes(s)) mockSeen.services.push(s)
    return mockStack.screen ? mockStack.screen() : <Text testID="stack">stack</Text>
  },
}))
// The grid page's own code runs in the dom project; here the chart's WebView entry renders nothing.
jest.mock('~/features/chart/entry', () => ({ GridDom: () => null }))
// Android TV offers no screen size (null); a test sets the Tizen build's choice here.
const mockScreen: { choice: { size: 'tv' | 'monitor'; switchTo: jest.Mock } | null } = {
  choice: null,
}
jest.mock('~/ui/tv/screenSize', () => ({ useScreenSize: () => mockScreen.choice }))
/** The chart's DOM host as the screen last gave it its props, so a case can play the page. */
const mockDomHost: { props: DomHostProps<GridDomProps> | null } = { props: null }
jest.mock('~/dom/bridge/DomHost', () => {
  const actual = jest.requireActual('~/dom/bridge/DomHost')
  const { createElement } = require('react')
  return {
    ...actual,
    DomHost: (p: DomHostProps<GridDomProps>) => {
      mockDomHost.props = p
      return createElement(actual.DomHost, p)
    },
  }
})

/** The chart with Settings pushed over it, as the app group's stack has them; Back pops Settings. */
const popSettings = { current: () => {} }
function ChartUnderSettings() {
  const [settings, setSettings] = useState(true)
  popSettings.current = () => setSettings(false)
  return (
    <>
      <ChartRoute />
      {settings ? <SettingsRoute /> : null}
    </>
  )
}

/**
 * The chart with the routes pushed over it (`mockNav`), as the app group's stack shows them: each
 * screen stays mounted under the ones over it, and only the top one is in front.
 */
function ChartStack() {
  const stack = useSyncExternalStore(
    (fn: () => void) => {
      mockNav.subs.add(fn)
      return () => {
        mockNav.subs.delete(fn)
      }
    },
    () => mockNav.stack,
  )
  const top = stack.at(-1)
  return (
    <>
      <mockInFront.Provider value={top === '/'}>
        <ChartRoute />
      </mockInFront.Provider>
      {stack.includes('/watchlist') ? (
        <mockInFront.Provider value={top === '/watchlist'}>
          <WatchlistRoute />
        </mockInFront.Provider>
      ) : null}
      {stack.some((r) => r.startsWith('/optionchain')) ? (
        <mockInFront.Provider value={top?.startsWith('/optionchain') === true}>
          <OptionChainRoute />
        </mockInFront.Provider>
      ) : null}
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
  mockBack.mockClear()
  mockNav.stack = ['/']
  mockSeen.services = []
  mockStack.screen = null
  useConnection.getState().reset()
  // the request, sign-in and feed lines (sign-out talks to the server; the app group runs a feed),
  // and the chart's: the fake OpenAlgo has no intervals or calendar, so the chart's defaults stand
  keepExpectedLogs({ info: /\[(http|ws|device|chart)\]/, debug: /\[ws\]/ })
  await AsyncStorage.clear()
  usePrefs.setState({ ...PREFS_DEFAULTS })
  useGridStore.setState({ ...EMPTY_GRID, pick: null })
})
afterEach(() => jest.restoreAllMocks())

/**
 * The app group as the root layout mounts it: the account's deps and the platform's (`fetch` in
 * place of the fake OpenAlgo's own, to hold or watch a request).
 */
const appGroup = (s: Seed, fetch?: typeof globalThis.fetch) => (
  <PlatformProvider value={fetch ? { ...s.platform, fetch } : s.platform}>
    <AccountProvider deps={accountDeps(s)}>
      <AppLayout />
    </AccountProvider>
  </PlatformProvider>
)

/**
 * `screens` inside the signed-in app group, as its stack shows them, once its services have
 * cold-started (the broker check is the last step).
 */
async function inAppGroup(s: Seed, screens: () => ReactNode, fetch?: typeof globalThis.fetch) {
  mockStack.screen = screens
  const app = await render(appGroup(s, fetch))
  await waitFor(() => expect(s.fake.stats.lastAuth.ping).toBe('bearer'))
  return app
}

describe('cold start (the app group)', () => {
  test('no profile opens /server', async () => {
    const s = await seedSignedIn()
    s.kv.data.clear()
    await render(appGroup(s))
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
    expect(mockSeen.services).toEqual([])
  })

  test('a profile whose tokens were deleted opens /server', async () => {
    const s = await seedSignedIn()
    await createTokenStore(s.secure, s.kv, s.profile.id).clear()
    await render(appGroup(s))
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
    expect(mockSeen.services).toEqual([])
  })

  test('a signed-in profile opens the app (the chart) inside its services', async () => {
    const s = await seedSignedIn()
    await render(appGroup(s))
    expect(await screen.findByTestId('stack')).toBeTruthy()
    expect(screen.queryByTestId('redirect')).toBeNull()
    expect(mockSeen.services).toHaveLength(1)
    // the cold start unlocked the stored sign-in and checked the broker with it
    await waitFor(() => expect(s.fake.stats.lastAuth.ping).toBe('bearer'))
    expect(mockSeen.services[0]?.session.has()).toBe(true)
  })
})

describe('the services (the app group)', () => {
  const WS_URL = 'ws://192.168.1.6:8765'

  test('built once: the cold start opens the live feed with the stored token; unmount closes it', async () => {
    const s = await seedSignedIn({ wsUrl: WS_URL })
    const app = await render(appGroup(s))
    await screen.findByTestId('stack')
    await waitFor(() => expect(s.ws.sockets).toHaveLength(1))
    const sock = s.ws.last()
    expect(sock.url).toBe(WS_URL)
    await act(async () => sock.serverOpen())
    expect(sock.frames()).toEqual([{ action: 'authenticate', access_token: s.tokens.accessToken }])
    await act(async () => sock.serverSend(AUTH_OK))
    expect(mockSeen.services[0]?.realtime.status().state).toBe('live')
    expect(mockSeen.services).toHaveLength(1)
    await app.unmount()
    expect(sock.closeCode).toBe(1000)
    expect(mockSeen.services[0]?.session.has()).toBe(false)
  })

  test('AppState changes reach the services; the listener goes with the group', async () => {
    let listeners: Array<(s: AppStateStatus) => void> = []
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
      listeners.push(h as (s: AppStateStatus) => void)
      return {
        remove: () => {
          listeners = listeners.filter((x) => x !== h)
        },
      }
    })
    const s = await seedSignedIn()
    const app = await render(appGroup(s))
    await screen.findByTestId('stack')
    const services = mockSeen.services[0]
    expect(listeners).toHaveLength(1)
    await act(async () => listeners[0]?.('background'))
    expect(services?.scheduler.stats().paused).toBe(true)
    await act(async () => listeners[0]?.('active'))
    expect(services?.scheduler.stats().paused).toBe(false)
    await app.unmount()
    expect(listeners).toEqual([])
  })

  test('the server ending the sign-in sends the TV to /server', async () => {
    const s = await seedSignedIn()
    await render(appGroup(s))
    await screen.findByTestId('stack')
    await waitFor(() => expect(s.fake.stats.lastAuth.ping).toBe('bearer'))
    const signedOut = expectLog('warn', /\[auth\] the server ended this sign-in/)
    s.fake.revokeAll()
    const e = await act(async () =>
      mockSeen.services[0]?.api.call('ping', {}, PingSchema).catch((x: unknown) => x),
    )
    expect(e).toMatchObject({ kind: 'SignedOut' })
    expect(mockReplace).toHaveBeenCalledTimes(1)
    expect(mockReplace).toHaveBeenCalledWith('/server')
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
    expect(signedOut).toHaveLength(1)
  })
})

describe('the chart (the landing screen)', () => {
  test('a signed-in profile opens the chart (`chart-screen`), and Settings is in its top bar', async () => {
    const s = await seedSignedIn()
    await inAppGroup(s, () => <ChartRoute />)
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    expect(screen.getByTestId('chart-dom')).toBeTruthy()
    expect(screen.queryByTestId('redirect')).toBeNull()
    // the M1 Home line is gone with Home
    expect(screen.queryByTestId('home-signed-in')).toBeNull()
    expect(screen.queryByText(/come in the next update/)).toBeNull()
    // the pane holds the first focus; Settings is one press up, in the top bar
    expect(screen.getByTestId('pane-overlay').props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('top-settings').props.hasTVPreferredFocus).toBeFalsy()
    await fireEvent.press(screen.getByTestId('top-settings'))
    expect(mockPush).toHaveBeenCalledWith('/settings')
  })

  test('Back on the chart, in the grid with nothing maximized, is not handled (Android leaves the app) and signs nothing out', async () => {
    const backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      backs.push(h as () => boolean)
      return { remove: () => {} }
    })
    const s = await seedSignedIn()
    await inAppGroup(s, () => <ChartRoute />)
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    // the chart's remote (task 8) listens, and passes Back on from the grid
    expect(backs).toHaveLength(1)
    let handled: boolean | undefined
    await act(async () => {
      handled = backs[0]?.()
    })
    expect(handled).toBe(false)
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(true)
    expect(s.fake.stats.revokes).toBe(0)
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test("the chart's Watchlist reaches /watchlist, and Back returns to the chart (Milestone 3, task 5)", async () => {
    // the app in the foreground, as the TV has it (jest's AppState never says so)
    const was = Object.getOwnPropertyDescriptor(AppState, 'currentState')
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    const backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      const back = h as () => boolean
      backs.push(back)
      return {
        remove: () => {
          const at = backs.indexOf(back)
          if (at !== -1) backs.splice(at, 1)
        },
      }
    })
    // the views asked for the focus as they are (task 9b), by testID
    const asks = jest.spyOn(focusRequest, 'requestTVFocus')
    const asked = () =>
      asks.mock.calls.map(([v]) => String((v as { props?: { testID?: string } })?.props?.testID))
    try {
      const s = await seedSignedIn()
      await inAppGroup(s, () => <ChartStack />)
      expect(screen.getByTestId('chart-screen')).toBeTruthy()
      // the bottom row's first button (ruling M3-R1), there while the chart loads
      const button = screen.getByTestId('tool-watchlist')
      await fireEvent.press(button)
      expect(mockPush).toHaveBeenCalledTimes(1)
      expect(mockPush).toHaveBeenCalledWith('/watchlist')
      expect(await screen.findByTestId('watchlist-screen')).toBeTruthy()
      // Android's Back: the newest listener first, until one handles it
      let handled = false
      await act(async () => {
        for (const back of [...backs].reverse()) {
          if (back()) {
            handled = true
            return
          }
        }
      })
      expect(handled).toBe(true)
      expect(mockBack).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(screen.queryByTestId('watchlist-screen')).toBeNull())
      // the chart again, its Watchlist button asked for the focus back as it is, never made again
      // (task 9b, from the owner's TV)
      expect(screen.getByTestId('chart-screen')).toBeTruthy()
      expect(screen.getByTestId('tool-watchlist')).toBe(button)
      expect(asked()).toContain('tool-watchlist')
      expect(button.props.hasTVPreferredFocus).toBeFalsy()
      expect(mockReplace).not.toHaveBeenCalled()
      expect(useGridStore.getState().pick).toBeNull()
    } finally {
      if (was) Object.defineProperty(AppState, 'currentState', was)
    }
  })

  test("the chart reaches the option chain, and a leg's pick shows in the active pane (Milestone 3, task 8)", async () => {
    const was = Object.getOwnPropertyDescriptor(AppState, 'currentState')
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(() => ({ remove: () => {} }))
    try {
      const s = await seedSignedIn({
        routes: {
          'POST /api/v1/expiry': {
            status: 200,
            body: { status: 'success', data: ['02-DEC-26', '09-DEC-26'] },
          },
          'POST /api/v1/optionchain': (req) => ({
            status: 200,
            body: chainReply({
              underlying: String((req.body as { underlying: string }).underlying),
              expiry: String((req.body as { expiry_date: string }).expiry_date),
              greeks: true,
            }),
          }),
          'POST /api/v1/multiquotes': { status: 200, body: { status: 'success', results: [] } },
        },
      })
      await inAppGroup(s, () => <ChartStack />)
      // the page loads and is ready, one pane: NIFTY
      const host = mockDomHost.props
      if (host === null) throw new Error('no chart page')
      const delivered: NativeToDom[] = []
      host.outbox.attach((batch) => {
        delivered.push(...batch)
        return true
      })
      const page = (e: Record<string, unknown>) =>
        act(async () => host.handlers.event?.({ v: 1, kind: 'event', ...e } as DomEvent))
      await page({ name: 'loaded' })
      const pane = {
        id: 'p0',
        symbol: 'NIFTY',
        exchange: 'NSE_INDEX',
        interval: '5m',
        chartType: 'candlestick',
        studies: [],
        status: 'ready',
      }
      const info: GridReady = {
        panes: [pane],
        active: 'p0',
        csp: true,
        indicators: 113,
        dropped: [],
        catalog: { chartTypes: [{ id: 'candlestick', name: 'Candles' }], studies: [] },
      } as GridReady
      await page({ name: 'ready', info })
      // the bottom row's Option chain, for the active pane's NIFTY
      await fireEvent.press(screen.getByTestId('tool-optionchain'))
      expect(mockPush).toHaveBeenCalledWith('/optionchain?exchange=NSE_INDEX&symbol=NIFTY')
      expect(await screen.findByTestId('oc-screen')).toBeTruthy()
      expect(screen.getByTestId('oc-underlying')).toBeTruthy()
      const leg = await screen.findByTestId('oc-ce-24550', {}, { timeout: 5_000 })
      // OK on the ATM call: back to the chart, which puts it in the active pane
      await fireEvent.press(leg)
      expect(mockBack).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(screen.queryByTestId('oc-screen')).toBeNull())
      const inst = { exchange: 'NFO', symbol: 'NIFTY02DEC2624550CE' }
      await waitFor(() =>
        expect(
          delivered.filter((m) => m.kind === 'push' && m.topic === GRID_TOPICS.command),
        ).toContainEqual(expect.objectContaining({ payload: { op: 'symbol', pane: 'p0', inst } })),
      )
      expect(useGridStore.getState().pick).toBeNull()
      // the pane takes the focus, in the grid: no Option chain button asks for it
      expect(screen.getByTestId('tool-optionchain').props.hasTVPreferredFocus).toBeFalsy()
    } finally {
      if (was) Object.defineProperty(AppState, 'currentState', was)
    }
  })

  test('a signed-out session never shows a blank chart: the route sends the TV to /server', async () => {
    const s = await seedSignedIn()
    await render(
      <AccountProvider deps={accountDeps(s)}>
        <SignedInProvider profile={s.profile}>
          <WipedThenChart />
        </SignedInProvider>
      </AccountProvider>,
    )
    expect(screen.getByTestId('redirect')).toHaveTextContent('/server')
    expect(screen.queryByTestId('chart-screen')).toBeNull()
  })
})

/** The app group's state after a sign-out (`wiped`), then the chart route. */
function WipedThenChart() {
  const { markWiped, wiped } = useSignedInState()
  useEffect(() => {
    if (!wiped) markWiped()
  }, [markWiped, wiped])
  return wiped ? <ChartRoute /> : null
}

describe('Settings', () => {
  async function settings(version: string | null = '2.0.3.7') {
    const s = await seedSignedIn({ version })
    await inAppGroup(s, () => <SettingsRoute />)
    return s
  }

  test('shows the server address, the OpenAlgo version, the app version and the theme', async () => {
    await settings()
    expect(screen.getByTestId('settings-server')).toHaveTextContent('http://192.168.1.6:5000')
    expect(screen.getByTestId('settings-openalgo')).toHaveTextContent('2.0.3.7')
    expect(screen.getByTestId('settings-app')).toHaveTextContent('0.1.2')
    expect(screen.getByTestId('settings-theme')).toHaveTextContent('Dark')
    expect(screen.getByTestId('settings-sign-out')).toBeTruthy()
  })

  test('an OpenAlgo that names no version, at the sign-in or now, reads as unknown', async () => {
    await settings(null)
    await waitFor(() =>
      expect(screen.getByTestId('settings-openalgo')).toHaveTextContent(SETTINGS_COPY.unknown),
    )
    expect(SETTINGS_COPY.unknown).toBe('Unknown')
  })

  // Task 11a, the owner's TV on 2026-12-01: "OpenAlgo version: Unknown" against OpenAlgo 2.0.3.9.
  // The sign-in had kept no version, and nothing asked the server again.
  test('OpenAlgo 2.0.3.9: Settings shows 2.0.3.9 though the sign-in kept no version, and keeps it', async () => {
    const s = await seedSignedIn({
      version: null,
      routes: { 'GET /auth/app-info': { status: 200, body: server2039.appInfo } },
    })
    await inAppGroup(s, () => <SettingsRoute />)
    await waitFor(() =>
      expect(screen.getByTestId('settings-openalgo')).toHaveTextContent('2.0.3.9'),
    )
    expect((await createProfileRepo(s.kv).load())?.serverVersion).toBe('2.0.3.9')
  })

  test('a server upgraded since the sign-in: Settings shows the version it runs now', async () => {
    const s = await seedSignedIn({
      version: '2.0.3.7',
      routes: { 'GET /auth/app-info': { status: 200, body: server2039.appInfo } },
    })
    await inAppGroup(s, () => <SettingsRoute />)
    await waitFor(() =>
      expect(screen.getByTestId('settings-openalgo')).toHaveTextContent('2.0.3.9'),
    )
  })

  test('while the server is asked, a TV that kept no version says it is checking, never Unknown', async () => {
    const s = await seedSignedIn({
      version: null,
      routes: { 'GET /auth/app-info': { status: 200, body: server2039.appInfo } },
    })
    let release = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/auth/app-info')) await held
      return s.fake.fetch(input, init)
    }) as typeof globalThis.fetch
    await inAppGroup(s, () => <SettingsRoute />, fetch)
    expect(screen.getByTestId('settings-openalgo')).toHaveTextContent(SETTINGS_COPY.checking)
    expect(SETTINGS_COPY.checking).toBe('Checking…')
    await act(async () => release())
    await waitFor(() =>
      expect(screen.getByTestId('settings-openalgo')).toHaveTextContent('2.0.3.9'),
    )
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

  test('Android TV offers no screen size: there is no Screen row', async () => {
    await settings()
    expect(screen.queryByTestId('settings-screen')).toBeNull()
  })

  // Tizen: TV lays the app out 960 wide, zoomed 2x; Monitor 1920 wide at 1x (screenSize.web.ts)
  test('on Tizen the Screen row shows the size, and OK switches it (the app restarts)', async () => {
    const switchTo = jest.fn()
    mockScreen.choice = { size: 'tv', switchTo }
    try {
      await settings()
      const row = screen.getByTestId('settings-screen')
      expect(row).toHaveTextContent('TV')
      await fireEvent(row, 'focus')
      expect(screen.getByTestId('settings-hint')).toHaveTextContent(SETTINGS_HINT.screen)
      expect(SETTINGS_HINT.screen).toBe(
        'OK: switch screen size, the app restarts · Up/Down: move · Back: return to chart',
      )
      await fireEvent.press(row)
      expect(switchTo).toHaveBeenCalledWith('monitor')
    } finally {
      mockScreen.choice = null
    }
  })

  test('on Monitor the row says so, and OK switches back to TV', async () => {
    const switchTo = jest.fn()
    mockScreen.choice = { size: 'monitor', switchTo }
    try {
      await settings()
      expect(screen.getByTestId('settings-screen')).toHaveTextContent('Monitor')
      await fireEvent.press(screen.getByTestId('settings-screen'))
      expect(switchTo).toHaveBeenCalledWith('tv')
    } finally {
      mockScreen.choice = null
    }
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

  // Final review (task 10 carry): the only destructive flow's hint said something false. With the
  // confirm open, Back cancels it wherever the focus is, yet the theme's hint said "Back: return to
  // chart". While the sign-out ran, the hint said "Back: stay signed in", Back left Settings, and
  // the sign-out went on to the server step (and, with OpenAlgo unreachable, its notice naming the
  // device to remove on the web never showed).
  test('with the confirm open, every hint says Back keeps the TV signed in (final review)', async () => {
    const s = await seedSignedIn()
    await inAppGroup(s, () => (
      <ChartSyncContext.Provider value={fakeChartSync()}>
        <SettingsRoute />
      </ChartSyncContext.Provider>
    ))
    const hint = () => screen.getByTestId('settings-hint')
    await fireEvent.press(screen.getByTestId('settings-sign-out'))
    await fireEvent(screen.getByTestId('settings-cancel'), 'focus')
    expect(hint()).toHaveTextContent(SETTINGS_HINT.cancel)
    await fireEvent(screen.getByTestId('settings-theme'), 'focus')
    expect(hint()).toHaveTextContent(SETTINGS_HINT.themeConfirming)
    expect(SETTINGS_HINT.themeConfirming).toBe(
      'OK: switch theme · Down: move · Back: stay signed in',
    )
    await fireEvent(screen.getByTestId('settings-sync-now'), 'focus')
    expect(hint()).toHaveTextContent(SETTINGS_HINT.syncNowConfirming)
    expect(SETTINGS_HINT.screenConfirming).toBe(
      'OK: switch screen size, the app restarts · Up/Down: move · Back: stay signed in',
    )
    expect(SETTINGS_HINT.syncNowConfirming).toBe(
      'OK: sync now · Up/Down: move · Back: stay signed in',
    )
    // cancelled: the hints say Back returns to the chart again
    await fireEvent.press(screen.getByTestId('settings-cancel'))
    await fireEvent(screen.getByTestId('settings-theme'), 'focus')
    expect(hint()).toHaveTextContent(SETTINGS_HINT.theme)
  })

  test('while the sign-out runs, the hint says so and Back waits for it: its result always shows (final review)', async () => {
    let backs: Array<() => boolean> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      backs.push(h as () => boolean)
      return {
        remove: () => {
          backs = backs.filter((x) => x !== h)
        },
      }
    })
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
    await inAppGroup(s, () => <SettingsRoute />, fetch)
    await signOutConfirmed()
    expect(screen.getByTestId('settings-confirm-sign-out')).toHaveTextContent(
      SETTINGS_COPY.signingOut,
    )
    expect(screen.getByTestId('settings-hint')).toHaveTextContent(SETTINGS_SIGNING_OUT)
    expect(SETTINGS_SIGNING_OUT).toBe('Signing out of this TV…')
    // Back is Settings' while it runs: nothing leaves, nothing is cancelled
    expect(backs).toHaveLength(1)
    let handled: boolean | undefined
    await act(async () => {
      handled = backs.at(-1)?.()
    })
    expect(handled).toBe(true)
    expect(screen.getByTestId('settings-confirm-sign-out')).toBeTruthy()
    await act(async () => release())
    // the result shows: the device's name to remove on the web
    expect(await screen.findByTestId('settings-unreachable')).toBeTruthy()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('Sign out revokes at the server, deletes the tokens and opens /server', async () => {
    const s = await settings()
    await signOutConfirmed()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    expect(mockReplace).toHaveBeenCalledTimes(1)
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

  test('Back on the unreachable notice goes to /server and the chart no longer shows', async () => {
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
    await inAppGroup(s, () => (
      <>
        <ChartRoute />
        <SettingsRoute />
      </>
    ))
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    s.fake.control.failNext.set('/oauth/device/revoke', 'throw')
    await signOutConfirmed()
    await screen.findByTestId('settings-unreachable')
    expect(screen.queryByTestId('chart-screen')).toBeNull()
    expect(screen.getByTestId('redirect')).toHaveTextContent('/server')
    const back = backs.at(-1)
    expect(back?.()).toBe(true)
    expect(mockReplace).toHaveBeenCalledWith('/server')
  })

  test('Settings gone while the sign-out is in flight (never by Back, which waits for it since the final review): once the tokens are gone the chart opens /server, not a blank screen', async () => {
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
    await inAppGroup(s, () => <ChartUnderSettings />, fetch)
    await signOutConfirmed()
    expect(screen.getByTestId('settings-confirm-sign-out')).toHaveTextContent(
      SETTINGS_COPY.signingOut,
    )
    // Settings goes while the revoke is out: the chart is on screen again
    await act(async () => popSettings.current())
    expect(screen.queryByTestId('settings-confirm-sign-out')).toBeNull()
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    await act(async () => release())
    await waitFor(async () =>
      expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false),
    )
    // nothing signed in shows, and the chart route sends the TV to the server step itself
    // (Settings, gone, could not show its notice or navigate)
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/server')
    expect(screen.queryByTestId('chart-screen')).toBeNull()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('with no refresh token nothing is sent and the unreachable sentence is not shown', async () => {
    const s = await seedSignedIn()
    // the cold start could not read the stored sign-in, and it is gone since
    jest.spyOn(s.secure, 'get').mockRejectedValueOnce(new Error('keystore'))
    const unread = expectLog('warn', /\[services\] could not read the stored sign-in/)
    mockStack.screen = () => <SettingsRoute />
    await render(appGroup(s))
    await screen.findByTestId('settings-sign-out')
    await waitFor(() => expect(unread).toHaveLength(1))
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

describe("Settings: the chart's setup from OpenAlgo web (task 10, ruling M2-R18)", () => {
  /** Settings in the app group, over a chart sync the test drives. */
  async function settingsOver(sync: FakeChartSync) {
    const s = await seedSignedIn()
    await inAppGroup(s, () => (
      <ChartSyncContext.Provider value={sync}>
        <SettingsRoute />
      </ChartSyncContext.Provider>
    ))
    return s
  }
  const textOf = (id: string) => {
    const walk = (n: unknown): string =>
      typeof n === 'string'
        ? n
        : ((n as { children?: unknown[] }).children ?? []).map(walk).join('')
    return walk(screen.getByTestId(id))
  }

  test('Chart setup says where the chart setup comes from and when it synced; Sync now calls syncNow and reads Syncing… until it settles', async () => {
    const at = Date.now() - 60_000
    const sync = fakeChartSync({ status: { kind: 'synced', asOf: null }, syncedAt: at })
    let release = () => {}
    sync.syncNow = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    await settingsOver(sync)
    expect(textOf('settings-chart-setup')).toBe('Chart setup comes from OpenAlgo web')
    expect(textOf('settings-chart-when')).toBe(SETTINGS_COPY.syncedAt(at, Date.now()))
    expect(textOf('settings-sync-now')).toBe('Sync now')
    // a pill, as the chart's buttons are
    const pill = Object.assign({}, ...[screen.getByTestId('settings-sync-now').props.style].flat(9))
    expect(pill).toMatchObject({ borderRadius: 999, borderWidth: 3 })
    await fireEvent.press(screen.getByTestId('settings-sync-now'))
    expect(sync.syncNow).toHaveBeenCalledTimes(1)
    expect(textOf('settings-sync-now')).toBe('Syncing…')
    expect(SETTINGS_COPY.syncing).toBe('Syncing\u2026')
    // a second press while it runs starts nothing more
    await fireEvent.press(screen.getByTestId('settings-sync-now'))
    expect(sync.syncNow).toHaveBeenCalledTimes(1)
    await act(async () => release())
    expect(textOf('settings-sync-now')).toBe('Sync now')
  })

  test('Sync now is absent when chart sync is off, and for a device without Charts', async () => {
    // the fake OpenAlgo names no chart sync: the real controller is off
    const s = await seedSignedIn()
    const app = await inAppGroup(s, () => <SettingsRoute />)
    expect(screen.queryByTestId('settings-sync-now')).toBeNull()
    expect(screen.queryByTestId('settings-chart-setup')).toBeNull()
    await app.unmount()
    const noScope = fakeChartSync({ status: { kind: 'no_scope', message: null } })
    await settingsOver(noScope)
    expect(textOf('settings-chart-setup')).toBe(
      'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
    )
    expect(screen.queryByTestId('settings-sync-now')).toBeNull()
  })

  test('Sync now is absent for an app too old for the web setup: nothing it could load (task 10 fix round 1, finding 2)', async () => {
    const sync = fakeChartSync({ status: { kind: 'update_app' } })
    await settingsOver(sync)
    expect(textOf('settings-chart-setup')).toBe(
      'Update the app to use your chart setup from OpenAlgo web',
    )
    expect(screen.queryByTestId('settings-sync-now')).toBeNull()
  })

  test("the left-out list shows rsi_div (could not be compiled) on p0 and 'Showing 4 of the 8 charts…', and the drawings that stayed on the web", async () => {
    useGridStore.setState({
      panes: {
        p0: {
          id: 'p0',
          symbol: 'NIFTY',
          exchange: 'NSE_INDEX',
          interval: '5m',
          chartType: 'candlestick',
          studies: [],
          status: 'ready',
        },
      },
      order: ['p0'],
      dropped: [{ id: 'rsi_div', reason: 'script_error', pane: 'p0' }],
    })
    const sync = fakeChartSync({
      report: { drawingsLeftOnWeb: 3, skippedModules: [], panesOnWeb: 8, panesShown: 4 },
    })
    await settingsOver(sync)
    expect(textOf('settings-left-out-title')).toBe('Left out on this TV')
    expect(
      screen.getAllByTestId(/^settings-left-out-\d+$/).map((n) => textOf(n.props.testID)),
    ).toEqual([
      'rsi_div (could not be compiled) on NIFTY',
      'Showing 4 of the 8 charts in your OpenAlgo web layout',
      'Drawings on 3 instruments stayed on OpenAlgo web.',
    ])
  })

  // Final review (task 10 carry): a layout the TV picked (ruling M2-R13, kept across app opens)
  // shows what it shows; the sentence about the web layout's charts belongs to the web's layout
  // only, as on the chart's sync line.
  test("over a layout the TV picked, the left-out list does not say 'Showing 4 of the 8 charts…' (final review)", async () => {
    useGridStore.setState({ tvLayout: '2x2' })
    const sync = fakeChartSync({
      report: { drawingsLeftOnWeb: 3, skippedModules: [], panesOnWeb: 8, panesShown: 4 },
    })
    await settingsOver(sync)
    expect(
      screen.getAllByTestId(/^settings-left-out-\d+$/).map((n) => textOf(n.props.testID)),
    ).toEqual(['Drawings on 3 instruments stayed on OpenAlgo web.'])
  })

  test("with the TV's changes on screen, Chart setup says what they were made over; a newer web setup says to Sync now", async () => {
    const at = Date.now() - 3_600_000
    const sync = fakeChartSync({
      status: { kind: 'changed' },
      syncedAt: Date.now(),
      tv: { revision: 7, storeId: 'store-1', at },
    })
    await settingsOver(sync)
    expect(textOf('settings-chart-setup')).toBe(
      'Chart setup changed on OpenAlgo web. Select Sync now to see it.',
    )
    expect(textOf('settings-chart-when')).toBe(SETTINGS_COPY.tvChanges(at, Date.now()))
    expect(screen.queryByTestId('settings-left-out-title')).toBeNull()
  })

  test('the hint line says what the keys do where the focus is', async () => {
    await settingsOver(fakeChartSync())
    expect(textOf('settings-hint')).toBe(SETTINGS_HINT.theme)
    await fireEvent(screen.getByTestId('settings-sync-now'), 'focus')
    expect(textOf('settings-hint')).toBe(SETTINGS_HINT.syncNow)
    await fireEvent(screen.getByTestId('settings-sign-out'), 'focus')
    expect(textOf('settings-hint')).toBe(SETTINGS_HINT.signOut)
    await fireEvent.press(screen.getByTestId('settings-sign-out'))
    await fireEvent(screen.getByTestId('settings-cancel'), 'focus')
    expect(textOf('settings-hint')).toBe(SETTINGS_HINT.cancel)
    await fireEvent(screen.getByTestId('settings-confirm-sign-out'), 'focus')
    expect(textOf('settings-hint')).toBe(SETTINGS_HINT.confirm)
    for (const line of Object.values(SETTINGS_HINT)) expect(line).toMatch(/Back: /)
  })

  test("Sign out deletes this profile's TV desk", async () => {
    const s = await seedSignedIn()
    const key = `oa.${s.profile.id}.${TV_DESK_NAME}`
    await s.kv.set(key, JSON.stringify({ v: 1, signIn: s.profile.auth.signedInAt }))
    await inAppGroup(s, () => <SettingsRoute />)
    await signOutConfirmed()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    expect(await s.kv.get(key)).toBeNull()
  })
})

describe('Sign out with the live feed on (ruling M2-R5)', () => {
  const WS_URL = 'ws://192.168.1.6:8765'
  const ROTATION = /(?:^|&)grant_type=refresh_token(?:&|$)/

  /** Lets what the server does after the revoke play out (its close, a refresh, a sign-out). */
  const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 30)))

  test("OpenAlgo's 4403 close during the revoke: exactly one replace('/server'), no signed-out notice, and the secure store empty after dispose", async () => {
    const s = await seedSignedIn({ wsUrl: WS_URL })
    // OpenAlgo closes a revoked device's socket with 4403 before it answers the revoke
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (String(input).endsWith('/oauth/device/revoke')) s.ws.last().serverClose(4403)
      return s.fake.fetch(input, init)
    }
    const app = await inAppGroup(s, () => <SettingsRoute />, fetch)
    await waitFor(() => expect(s.ws.sockets).toHaveLength(1))
    await act(async () => s.ws.last().serverOpen())
    await act(async () => s.ws.last().serverSend(AUTH_OK))
    expect(mockSeen.services[0]?.realtime.status().state).toBe('live')
    await signOutConfirmed()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    await settle()
    expect(mockReplace).toHaveBeenCalledTimes(1)
    expect(s.fake.stats.revokes).toBe(1)
    expect(s.fake.grants()[0]?.revoked).toBe(true)
    expect(s.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    // the services never asked the server about the close: their session was leaving
    expect(s.fake.stats.refreshes).toBe(0)
    await app.unmount()
    await settle()
    expect([...s.secure.data.keys()]).toEqual([])
    expect(await createTokenStore(s.secure, s.kv, s.profile.id).hasDevice()).toBe(false)
  })

  test('with a refresh in flight the revoke carries the newest refresh token', async () => {
    const s = await seedSignedIn()
    let hold = false
    let release = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    let rotated: string | null = null
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const refresh = ROTATION.test(String(init?.body))
      if (hold && refresh) await held
      const res = await s.fake.fetch(input, init)
      if (refresh && res.status === 200) rotated = JSON.parse(await res.text()).refresh_token
      return res
    }
    const app = await inAppGroup(s, () => <SettingsRoute />, fetch)
    // the access token lapses on the server: the next read's 401 starts a refresh, held
    hold = true
    s.fake.expireAccess()
    const read = mockSeen.services[0]?.api.call('ping', {}, PingSchema).catch((e: unknown) => e)
    await settle()
    await signOutConfirmed()
    await settle()
    expect(s.fake.stats.revokes).toBe(0)
    await act(async () => release())
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/server'))
    await read
    await settle()
    expect(rotated).not.toBeNull()
    expect(rotated).not.toBe(s.tokens.refreshToken)
    const revoke = s.fake.fetch.calls.find((c) => c.url.endsWith('/oauth/device/revoke'))
    expect(String(revoke?.body)).toContain(`token=${encodeURIComponent(rotated ?? '')}`)
    expect(s.fake.grants()[0]?.revoked).toBe(true)
    expect(mockReplace).toHaveBeenCalledTimes(1)
    expect(s.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    await app.unmount()
    await settle()
    // the rotation the refresh stored is gone with the rest
    expect([...s.secure.data.keys()]).toEqual([])
  })
})
