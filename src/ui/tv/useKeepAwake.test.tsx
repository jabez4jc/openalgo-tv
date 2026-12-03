// A screen kept awake while it is in front (Milestone 3, task 3c; TV design 5.3.1): "Milestone 3
// adds Watchlist and Option chain to the screens that keep it", each with its own tag, so one
// screen's release never lets the screensaver over another.
import { act, cleanup, render } from '@testing-library/react-native'
import { useKeepAwake } from './useKeepAwake'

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

function Screen({ tag, on }: { tag: string; on: boolean }) {
  useKeepAwake(tag, on)
  return null
}

const settle = () => act(async () => {})

beforeEach(() => {
  mockAwake.on.clear()
  mockAwake.calls = []
})
afterEach(async () => {
  await cleanup()
  jest.restoreAllMocks()
})

test('on activates the tag, and off or unmount deactivates it', async () => {
  const r = await render(<Screen tag="openalgo-tv-watchlist" on={true} />)
  await settle()
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-watchlist']))
  await r.rerender(<Screen tag="openalgo-tv-watchlist" on={false} />)
  await settle()
  expect(mockAwake.on).toEqual(new Set())
  await r.rerender(<Screen tag="openalgo-tv-watchlist" on={true} />)
  await settle()
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-watchlist']))
  await r.unmount()
  await settle()
  expect(mockAwake.on).toEqual(new Set())
  expect(mockAwake.calls).toEqual([
    'on:openalgo-tv-watchlist',
    'off:openalgo-tv-watchlist',
    'on:openalgo-tv-watchlist',
    'off:openalgo-tv-watchlist',
  ])
})

test('off from the start activates nothing', async () => {
  await render(<Screen tag="openalgo-tv-option-chain" on={false} />)
  await settle()
  expect(mockAwake.calls).toEqual([])
})

test('openalgo-tv-watchlist stays active when openalgo-tv-chart is released', async () => {
  const ui = (chart: boolean) => (
    <>
      <Screen tag="openalgo-tv-chart" on={chart} />
      <Screen tag="openalgo-tv-watchlist" on={true} />
    </>
  )
  const r = await render(ui(true))
  await settle()
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart', 'openalgo-tv-watchlist']))
  // the watchlist over the chart: the chart lets go of its own tag only
  await r.rerender(ui(false))
  await settle()
  expect(mockAwake.on).toEqual(new Set(['openalgo-tv-watchlist']))
  expect(mockAwake.calls).not.toContain('off:openalgo-tv-watchlist')
})

test("a keep-awake the platform refuses is only logged, under the screen's name", async () => {
  const awake = jest.requireMock('expo-keep-awake') as { activateKeepAwakeAsync: jest.Mock }
  const original = awake.activateKeepAwakeAsync
  awake.activateKeepAwakeAsync = jest.fn(async () => {
    throw new Error('no activity')
  })
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await render(<Screen tag="openalgo-tv-watchlist" on={true} />)
    await settle()
    expect(warn.mock.calls.flat().join(' ')).toMatch(
      /\[watchlist\] the screen could not be kept awake/,
    )
  } finally {
    awake.activateKeepAwakeAsync = original
  }
})
