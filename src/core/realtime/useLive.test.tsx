// The phone's useLiveQuote case (openalgo-mobile 77b8a83; its useLiveDepth case is left out with the
// hook), and the TV's (Milestone 3, task 3a): a throttled quote, and a quote with no polling
// consumer for a screen that polls its own way.
import { act, render } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createPollingEngine } from './polling'
import { createSubscriptionManager } from './subscriptions'
import { createTickStore } from './tickStore'
import { LIVE_EVERY_MS, LiveContext, type LiveServices, useLiveQuote } from './useLive'
import { useScreenActive } from './useScreenActive'

jest.mock('./useScreenActive', () => ({ useScreenActive: jest.fn() }))
const screenActive = useScreenActive as jest.Mock

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

const setup = () => {
  let pending: (() => void) | null = null
  const store = createTickStore((fn) => {
    pending = fn
  })
  const flush = () =>
    act(() => {
      const f = pending
      pending = null
      f?.()
    })
  const manager = createSubscriptionManager({ send: () => {}, setTimer: () => () => {} })
  const acquire = jest.fn(manager.acquire)
  const release = jest.fn()
  const realtime = {
    acquire: (r: Parameters<typeof manager.acquire>[0]) => {
      const rel = acquire(r)
      return () => {
        release()
        rel()
      }
    },
    confirmedDepth: manager.confirmedDepth,
  }
  const polling = createPollingEngine({
    api: { call: jest.fn(async () => []) } as never,
    store,
    isLive: () => false,
    network: () => 'home',
    now: Date.now,
    isExchangeOpen: () => true,
  })
  const register = jest.spyOn(polling, 'register')
  const live = { realtime, polling, store } as unknown as LiveServices
  return { polling, flush, store, manager, acquire, release, register, live }
}

const Q = () => {
  const q = useLiveQuote('NSE', 'A')
  return <Text testID="v">{q?.ltp ?? 'none'}</Text>
}
/** A tile: mode 2, at most four renders a second; `n` is a prop its parent changes. */
const Throttled = ({ n }: { n: number }) => {
  const q = useLiveQuote('NSE', 'A', 2, 250)
  return <Text testID="v">{`${n} ${q?.ltp ?? 'none'}`}</Text>
}
/** A leg: mode 1, throttled, and no polling consumer (its screen polls its own way). */
const Unpolled = () => {
  const q = useLiveQuote('NSE', 'A', 1, 250, false)
  return <Text testID="v">{q?.ltp ?? 'none'}</Text>
}

describe('live hooks', () => {
  test('B7 useLiveQuote acquires mode 2 and registers while active, releases on blur', async () => {
    const h = setup()
    screenActive.mockReturnValue(true)
    const ui = () => (
      <LiveContext.Provider value={h.live}>
        <Q />
      </LiveContext.Provider>
    )
    const r = await render(ui())
    expect(h.acquire).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'A', mode: 2 })
    expect(h.register).toHaveBeenCalledTimes(1)
    await act(() => h.store.put('NSE:A', { ltp: 5 }, 'ws'))
    await h.flush()
    expect(r.getByTestId('v').props.children).toBe(5)
    screenActive.mockReturnValue(false)
    await r.rerender(ui())
    expect(h.release).toHaveBeenCalledTimes(1)
    expect(h.polling.stats().consumers).toBe(0)
  })
})

describe('the TV: a throttled quote (task 3a)', () => {
  test('both screens render a tile or the panel at most four times a second', () => {
    expect(LIVE_EVERY_MS).toBe(250)
  })

  test('useLiveQuote(…, 2, 250) acquires mode 2 once and releases on unmount', async () => {
    const h = setup()
    screenActive.mockReturnValue(true)
    const ui = (n: number) => (
      <LiveContext.Provider value={h.live}>
        <Throttled n={n} />
      </LiveContext.Provider>
    )
    const r = await render(ui(1))
    await act(() => h.store.put('NSE:A', { ltp: 7 }, 'ws'))
    await h.flush()
    expect(r.getByTestId('v').props.children).toBe('1 7')
    // a re-render from above acquires nothing more
    await r.rerender(ui(2))
    expect(h.acquire).toHaveBeenCalledTimes(1)
    expect(h.acquire).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'A', mode: 2 })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.release).not.toHaveBeenCalled()
    await r.unmount()
    expect(h.release).toHaveBeenCalledTimes(1)
    expect(h.polling.stats().consumers).toBe(0)
  })

  test('useLiveQuote(…, 1, 250, false) acquires mode 1 and registers no quotes consumer', async () => {
    const h = setup()
    screenActive.mockReturnValue(true)
    const r = await render(
      <LiveContext.Provider value={h.live}>
        <Unpolled />
      </LiveContext.Provider>,
    )
    expect(h.acquire).toHaveBeenCalledTimes(1)
    expect(h.acquire).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'A', mode: 1 })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.polling.stats().consumers).toBe(0)
    // the quote still shows what the store holds (a seed, a tick or the screen's own poll)
    await act(() => h.store.put('NSE:A', { ltp: 9 }, 'poll'))
    await h.flush()
    expect(r.getByTestId('v').props.children).toBe(9)
    await r.unmount()
    expect(h.release).toHaveBeenCalledTimes(1)
  })
})
