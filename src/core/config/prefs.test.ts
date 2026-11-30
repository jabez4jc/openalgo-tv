import { act, renderHook } from '@testing-library/react-native'
import { asyncStorageKV as kv } from './bindings'
import { PREFS_DEFAULTS, usePrefs, usePrefsHydrated } from './prefs'

// OpenAlgo TV: the phone's tests of the prefs the TV keeps; those of its one-tap trading, LIVE
// notice, app lock and Vol Surface prefs went with them (docs/shared-from-mobile.md).

beforeEach(async () => {
  for (const k of await kv.keys('oa.')) await kv.del(k)
  usePrefs.setState(PREFS_DEFAULTS)
})

test('defaults', () => {
  expect(PREFS_DEFAULTS).toEqual({
    theme: 'dark',
    hideContentAndroid: false,
    updateCheck: true,
    disclosureAck: false,
  })
})

test('the disclosure ack survives a prefs rehydration; a stored pref from before it loads as not acked', async () => {
  usePrefs.getState().setPrefs({ disclosureAck: true })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.disclosureAck).toBe(true)
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw)
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(true)
  // prefs stored without the field read as not acked: onboarding shows the disclosure
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(false)
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { disclosureAck: 'yes' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(false)
})

test('owner 2026-11-28: a stored confirmLiveWrites from an older install is dropped on read and never written back', async () => {
  await kv.set(
    'oa.prefs.v1',
    JSON.stringify({ state: { theme: 'dark', confirmLiveWrites: true }, version: 0 }),
  )
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().theme).toBe('dark')
  expect('confirmLiveWrites' in usePrefs.getState()).toBe(false)
  usePrefs.getState().setPrefs({ theme: 'light' })
  const stored = JSON.parse((await kv.get('oa.prefs.v1')) ?? '{}')
  expect(stored.state.theme).toBe('light')
  expect('confirmLiveWrites' in stored.state).toBe(false)
})

test("a stored 'system' theme from an older install reads as dark", async () => {
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'system' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().theme).toBe('dark')
})

test('a stored pref without updateCheck loads as on', async () => {
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().updateCheck).toBe(true)
})

test('setPrefs persists under oa.prefs.v1 and survives a reload', async () => {
  usePrefs.getState().setPrefs({ theme: 'dark', hideContentAndroid: true })
  const stored = JSON.parse((await kv.get('oa.prefs.v1')) ?? '{}')
  expect(stored.state).toMatchObject({ theme: 'dark', hideContentAndroid: true })
  expect(stored.state.setPrefs).toBeUndefined()

  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw) // setState above also persisted the defaults
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState()).toMatchObject({ theme: 'dark', hideContentAndroid: true })
})

test('invalid saved values load back as the defaults', async () => {
  await kv.set(
    'oa.prefs.v1',
    JSON.stringify({
      state: { theme: 'neon', updateCheck: 'yes', hideContentAndroid: true },
      version: 0,
    }),
  )
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState()).toMatchObject({
    theme: 'dark',
    updateCheck: true,
    hideContentAndroid: true,
  })
})

test('usePrefsHydrated is true once the stored prefs are read, and also when they cannot be', async () => {
  const { result } = await renderHook(() => usePrefsHydrated())
  await act(() => usePrefs.persist.rehydrate())
  expect(result.current).toBe(true)
  // corrupt JSON fails the read: the defaults apply and nothing waits for it forever
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  await kv.set('oa.prefs.v1', '{not json')
  await act(() => usePrefs.persist.rehydrate())
  expect(usePrefs.persist.hasHydrated()).toBe(false)
  expect(result.current).toBe(true)
  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining('the stored settings could not be read'),
  )
  warn.mockRestore()
})
