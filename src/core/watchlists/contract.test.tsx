// The watchlists contract (design 5.2, 8; Milestone 3 plan, task 2): the default list, the names
// and limits, and the React seam a screen reads them through, driven by the fake screens use.
import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { USER_CONTENT } from '~/core/config/storage'
import { fakeWatchlists } from '../../../test/helpers/fakeWatchlists'
import {
  DEFAULT_LIST,
  EMPTY_WEB_LIST,
  MAX_ITEM_CHARS,
  MAX_LISTS_CHARS,
  useWatchlists,
  WATCHLIST_LIMITS,
  WatchlistsContext,
  WEB_WATCHLISTS_NAME,
} from './contract'

test("the default list: the phone's widened to three rows of three, in order (design 5.2)", () => {
  expect(DEFAULT_LIST.id).toBe('default')
  expect(DEFAULT_LIST.name).toBe('Default list')
  expect(DEFAULT_LIST.items.map((i) => `${i.exchange}:${i.symbol}`)).toEqual([
    'NSE_INDEX:NIFTY',
    'NSE_INDEX:BANKNIFTY',
    'BSE_INDEX:SENSEX',
    'NSE:RELIANCE',
    'NSE:HDFCBANK',
    'NSE:INFY',
    'NSE:TCS',
    'NSE:ICICIBANK',
    'NSE:SBIN',
  ])
})

test("the names and limits: the copy is not the user's own content, which 'clear data' keeps", () => {
  expect(EMPTY_WEB_LIST).toEqual({ id: 'none', name: 'Watchlist', items: [] })
  expect(WEB_WATCHLISTS_NAME).toBe('webWatchlists')
  expect(USER_CONTENT as readonly string[]).not.toContain(WEB_WATCHLISTS_NAME)
  expect(USER_CONTENT as readonly string[]).toContain('watchlists')
  expect(WATCHLIST_LIMITS).toEqual({ lists: 50, items: 250 })
  expect(MAX_LISTS_CHARS).toBe(1_000_000)
  expect(MAX_ITEM_CHARS).toBe(64)
})

describe('useWatchlists', () => {
  test('without a provider it says so', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    await expect(renderHook(() => useWatchlists())).rejects.toThrow('WatchlistsContext is missing')
    jest.restoreAllMocks()
  })

  test('the state, re-rendered on each change; setShown and retry reach the source', async () => {
    const fake = fakeWatchlists()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <WatchlistsContext.Provider value={fake}>{children}</WatchlistsContext.Provider>
    )
    const { result } = await renderHook(() => useWatchlists(), { wrapper })
    expect(result.current.view).toEqual({ kind: 'loading' })
    expect(result.current.shown).toBeNull()
    const lists = { kind: 'lists', source: 'default', lists: [DEFAULT_LIST], note: 'old_server' }
    await act(async () => fake.set(lists as never))
    expect(result.current.view).toEqual(lists)
    await act(async () => result.current.setShown('default'))
    expect(result.current.shown).toBe('default')
    // a set without a list keeps the one shown
    await act(async () => fake.set({ kind: 'loading' }))
    expect(result.current.shown).toBe('default')
    const { retry } = result.current
    retry()
    retry()
    expect(fake.retries).toBe(2)
  })
})
