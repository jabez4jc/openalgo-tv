import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { CHART_SYNC_PATHS, DEVICE_PATHS } from '~/core/auth/contract'
import { CHART_NATIVE_PATHS, DROPPED_REASONS } from '~/dom/bridge/protocol'
import {
  CHART_SYNC_VERSION,
  type ChartSync,
  ChartSyncContext,
  type ChartSyncState,
  FETCH_IDLE_MS,
  FETCH_TOTAL_MS,
  LONG_BACKGROUND_MS,
  OPEN_WAIT_MS,
  TV_MAX_PANES,
  useChartSync,
  useChartSyncState,
} from './contract'

const STATE: ChartSyncState = {
  status: { kind: 'off' },
  report: { drawingsLeftOnWeb: 0, skippedModules: [], panesOnWeb: 0, panesShown: 0 },
  epoch: 0,
  syncedAt: null,
  tv: null,
}

/** A ChartSync whose state the test sets; every action rejects. */
function fakeSync(initial: ChartSyncState) {
  let state = initial
  const listeners = new Set<() => void>()
  const no = () => Promise.reject(new Error('not in this test'))
  const sync: ChartSync = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    prepareGrid: no,
    chartMounted: () => () => {},
    markTvChange: () => {},
    clearTvChange: () => {},
    syncNow: no,
    readModule: no,
    instrumentFacts: no,
  }
  return {
    sync,
    set(next: ChartSyncState) {
      state = next
      for (const fn of [...listeners]) fn()
    },
  }
}

test("chart sync's routes are its own: none is a device sign-in, Remote MCP or /api/v1 path", () => {
  const paths = Object.values(CHART_SYNC_PATHS)
  for (const p of paths) {
    expect(p.startsWith('/chart-sync/api/')).toBe(true)
    expect(Object.values(DEVICE_PATHS)).not.toContain(p)
  }
  for (const p of Object.values(CHART_NATIVE_PATHS))
    expect(p.startsWith('/native/chart-')).toBe(true)
})

test('the numbers the TV shares agree with each other', () => {
  expect(CHART_SYNC_VERSION).toBe(1)
  expect(FETCH_IDLE_MS).toBeLessThan(FETCH_TOTAL_MS)
  expect(OPEN_WAIT_MS).toBe(3_000)
  expect(LONG_BACKGROUND_MS).toBe(120_000)
  expect(new Set(DROPPED_REASONS).size).toBe(DROPPED_REASONS.length)
})

test('the grid shows up to four panes, provisionally until the TV measures them (Global Constraints, ruling M2-R4)', () => {
  expect(TV_MAX_PANES).toBe(4)
})

test('without a provider the seams answer null, so the grid opens on its fallback', async () => {
  expect((await renderHook(() => useChartSync())).result.current).toBeNull()
  expect((await renderHook(() => useChartSyncState())).result.current).toBeNull()
})

test('useChartSyncState follows the snapshots', async () => {
  const f = fakeSync(STATE)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ChartSyncContext.Provider value={f.sync}>{children}</ChartSyncContext.Provider>
  )
  const { result } = await renderHook(() => useChartSyncState(), { wrapper })
  expect(result.current?.status.kind).toBe('off')
  const next: ChartSyncState = {
    ...STATE,
    status: { kind: 'synced', asOf: null },
    report: { ...STATE.report, panesOnWeb: 8, panesShown: 1 },
    epoch: 1,
  }
  await act(() => f.set(next))
  expect(result.current).toBe(next)
  expect((await renderHook(() => useChartSync(), { wrapper })).result.current).toBe(f.sync)
})
