// The screensaver on Tizen (Tizen plan T2, task 5): useKeepAwake's web form turns Samsung's
// screensaver off while any screen holds its tag, and on again when the last lets go.
import { act, cleanup, render } from '@testing-library/react-native'
import { log } from '~/core/log/logger'
import { useKeepAwake } from './useKeepAwake.web'

const OFF = 0
const ON = 1
let states: number[] = []
const g = globalThis as { webapis?: unknown }

function Screen({ tag, on }: { tag: string; on: boolean }) {
  useKeepAwake(tag, on)
  return null
}

const settle = () => act(async () => {})

beforeEach(() => {
  states = []
  g.webapis = {
    appcommon: {
      AppCommonScreenSaverState: { SCREEN_SAVER_OFF: OFF, SCREEN_SAVER_ON: ON },
      setScreenSaver: (state: number) => states.push(state),
    },
  }
})
afterEach(async () => {
  await cleanup()
  delete g.webapis
  jest.restoreAllMocks()
})

test('a screen in front turns the screensaver off, and on again when it goes', async () => {
  const r = await render(<Screen tag="openalgo-tv-chart" on={true} />)
  await settle()
  expect(states).toEqual([OFF])
  await r.rerender(<Screen tag="openalgo-tv-chart" on={false} />)
  await settle()
  expect(states).toEqual([OFF, ON])
})

test("one screen's release leaves the screensaver off while another holds it", async () => {
  const r = await render(
    <>
      <Screen tag="openalgo-tv-watchlist" on={true} />
      <Screen tag="openalgo-tv-chart" on={true} />
    </>,
  )
  await settle()
  await r.rerender(
    <>
      <Screen tag="openalgo-tv-watchlist" on={true} />
      <Screen tag="openalgo-tv-chart" on={false} />
    </>,
  )
  await settle()
  expect(states).toEqual([OFF])
  await r.unmount()
  expect(states).toEqual([OFF, ON])
})

test('a browser with no Samsung API keeps the screen as it is, and says nothing', async () => {
  delete g.webapis
  const warn = jest.spyOn(log, 'warn')
  const r = await render(<Screen tag="openalgo-tv-chart" on={true} />)
  await settle()
  await r.unmount()
  expect(warn).not.toHaveBeenCalled()
})

test('a TV that refuses costs only the screensaver: logged under the screen, the screen goes on', async () => {
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {})
  ;(g.webapis as { appcommon: { setScreenSaver: unknown } }).appcommon.setScreenSaver = () => {
    throw new Error('not allowed')
  }
  const r = await render(<Screen tag="openalgo-tv-option-chain" on={true} />)
  await settle()
  expect(warn).toHaveBeenCalledWith(
    'option-chain',
    'the screensaver could not be turned off',
    expect.any(Error),
  )
  await r.unmount()
})
