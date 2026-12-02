import type { HostInstance } from 'react-native'
import { requestTVFocus } from './requestTVFocus'

test("a view's own requestTVFocus is called once (react-native-tvos gives each View's instance one)", () => {
  const calls: unknown[] = []
  const view = {
    requestTVFocus() {
      calls.push(this)
    },
  } as unknown as HostInstance
  expect(requestTVFocus(view)).toBe(true)
  expect(calls).toEqual([view])
})

test('no view, or a view with no such call (the test renderer), asks for nothing', () => {
  expect(requestTVFocus(null)).toBe(false)
  expect(requestTVFocus(undefined)).toBe(false)
  expect(requestTVFocus({} as HostInstance)).toBe(false)
})
