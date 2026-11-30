import { CHART_SYNC_PATHS, DEVICE_PATHS } from '~/core/auth/contract'
import {
  CHART_SYNC_BUDGET,
  CHART_SYNC_VERSION,
  CUSTOM_JS_PLATFORMS,
  FETCH_IDLE_MS,
  FETCH_TOTAL_MS,
  OPEN_WAIT_MS,
  PROJECTION_MAX_BYTES,
} from './contract'

// OpenAlgo TV, milestone 1: the phone's tests of this contract without those that need src/dom
// (CHART_NATIVE_PATHS, DROPPED_REASONS, MAX_VALUE) or the React seams this copy leaves out; they
// come back with the phone's whole file in milestone 2 (docs/shared-from-mobile.md).

test("chart sync's routes are its own: none is a device sign-in, Remote MCP or /api/v1 path", () => {
  const paths = Object.values(CHART_SYNC_PATHS)
  for (const p of paths) {
    expect(p.startsWith('/chart-sync/api/')).toBe(true)
    expect(Object.values(DEVICE_PATHS)).not.toContain(p)
  }
})

test('the numbers the tracks share agree with each other', () => {
  expect(CHART_SYNC_VERSION).toBe(1)
  expect(PROJECTION_MAX_BYTES).toBeLessThanOrEqual(CHART_SYNC_BUDGET)
  expect(FETCH_IDLE_MS).toBeLessThan(FETCH_TOTAL_MS)
  expect(OPEN_WAIT_MS).toBe(3_000)
})

test('custom JavaScript indicators start off on both platforms (the device test turns one on)', () => {
  expect(CUSTOM_JS_PLATFORMS).toEqual({ android: false, ios: false })
  expect(Object.isFrozen(CUSTOM_JS_PLATFORMS)).toBe(true)
})
