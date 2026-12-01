// A TV left on all day (task 10, TV design 5.3.1): while the chart is in front and the app is
// active, the screen stays awake (`expo-keep-awake`, tag `openalgo-tv-chart`), so the TV's
// screensaver never covers live prices; Settings over it, the app in the background, or the chart
// gone let the screensaver run again.
import { act, cleanup, render } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { KEEP_AWAKE_TAG, useChartKeepAwake } from './useChartKeepAwake'

const mockFocus = { on: true, subs: new Set<() => void>() }
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = require('react')
  return {
    useIsFocused: (): boolean =>
      useSyncExternalStore(
        (fn: () => void) => {
          mockFocus.subs.add(fn)
          return () => {
            mockFocus.subs.delete(fn)
          }
        },
        () => mockFocus.on,
      ),
  }
})
const mockAwake = { on: new Set<string>(), calls: [] as string[] }
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async (tag: string) => {
    mockAwake.on.add(tag)
    mockAwake.calls.push(`on:${tag}`)
  },
  deactivateKeepAwake: async (tag: string) => {
    mockAwake.on.delete(tag)
    mockAwake.calls.push(`off:${tag}`)
  },
}))

let changes: Array<(s: AppStateStatus) => void> = []
/** jest's React Native preset leaves AppState.currentState a mock function: the app is active. */
const realCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')

function Chart() {
  useChartKeepAwake(useScreenActive())
  return null
}

const settle = () => act(async () => {})
async function focus(on: boolean) {
  await act(async () => {
    mockFocus.on = on
    for (const fn of [...mockFocus.subs]) fn()
  })
  await settle()
}
async function app(next: AppStateStatus) {
  await act(async () => {
    for (const fn of [...changes]) fn(next)
  })
  await settle()
}

beforeEach(() => {
  mockFocus.on = true
  mockAwake.on.clear()
  mockAwake.calls = []
  changes = []
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    const fn = h as (s: AppStateStatus) => void
    changes.push(fn)
    return { remove: () => changes.splice(changes.indexOf(fn), 1) }
  })
})
afterEach(async () => {
  await cleanup()
  jest.restoreAllMocks()
  if (realCurrentState) Object.defineProperty(AppState, 'currentState', realCurrentState)
})

test('activates with the tag while the chart is focused and active; deactivates when Settings covers it and when the app goes to the background', async () => {
  expect(KEEP_AWAKE_TAG).toBe('openalgo-tv-chart')
  const view = await render(<Chart />)
  await settle()
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
  // Settings over the chart
  await focus(false)
  expect(mockAwake.on).toEqual(new Set())
  await focus(true)
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
  // the app in the background (the Home button, another app)
  await app('background')
  expect(mockAwake.on).toEqual(new Set())
  await app('active')
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
  // the chart gone (sign-out)
  await view.unmount()
  await settle()
  expect(mockAwake.on).toEqual(new Set())
  expect(mockAwake.calls).toEqual([
    'on:openalgo-tv-chart',
    'off:openalgo-tv-chart',
    'on:openalgo-tv-chart',
    'off:openalgo-tv-chart',
    'on:openalgo-tv-chart',
    'off:openalgo-tv-chart',
  ])
})

test('a keep-awake the platform refuses is only logged: the chart goes on', async () => {
  const awake = jest.requireMock('expo-keep-awake') as { activateKeepAwakeAsync: jest.Mock }
  const original = awake.activateKeepAwakeAsync
  awake.activateKeepAwakeAsync = jest.fn(async () => {
    throw new Error('no activity')
  })
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await render(<Chart />)
    await settle()
    expect(warn.mock.calls.flat().join(' ')).toMatch(/\[chart\] the screen could not be kept awake/)
  } finally {
    awake.activateKeepAwakeAsync = original
  }
})
