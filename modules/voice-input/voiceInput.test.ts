// Google's voice input through the app's local module (TV design 5.6, ruling M2-R9), with the
// native side played by the test: whether a recognizer exists, the words it heard, the distinct
// ways it can end without words, and the remote's search key. Where the native module is missing
// (a test, the web, an APK built before it) the app sees no voice input and nothing breaks.
type Native = {
  isAvailable: jest.Mock
  start: jest.Mock
  addListener: jest.Mock
}
const mockNative: { current: Native | null } = { current: null }
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (name: string) =>
    name === 'VoiceInput' ? mockNative.current : null,
}))

type Voice = typeof import('./index')
/** The module as the app loads it, over the native side the test has set. */
function load(native: Native | null): Voice {
  mockNative.current = native
  let voice: Voice | null = null
  jest.isolateModules(() => {
    voice = require('./index') as Voice
  })
  return voice as unknown as Voice
}
const native = (o: Partial<Native> = {}): Native => ({
  isAvailable: jest.fn(() => true),
  start: jest.fn(async () => ['reliance']),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
  ...o,
})
/** A native rejection, as Expo's CodedException reaches JavaScript: an Error with its code. */
const coded = (code: string) => Object.assign(new Error(code), { code })

test('with no native module: no voice input, start says so, and the search key is never heard', async () => {
  const voice = load(null)
  expect(voice.isAvailable()).toBe(false)
  await expect(voice.start('Say a symbol')).rejects.toMatchObject({ reason: 'unavailable' })
  const off = voice.onSearchKey(() => {})
  expect(() => off()).not.toThrow()
})

test('isAvailable is the native answer (a recognizer resolves), and a native error is no voice input', () => {
  expect(load(native()).isAvailable()).toBe(true)
  expect(load(native({ isAvailable: jest.fn(() => false) })).isAvailable()).toBe(false)
  const throws = jest.fn(() => {
    throw new Error('no package manager')
  })
  expect(load(native({ isAvailable: throws })).isAvailable()).toBe(false)
})

test('start asks for the prompt in Indian English and gives the words heard, best first, blanks dropped', async () => {
  const n = native({ start: jest.fn(async () => ['reliance', '', '  ', 'reliance industries']) })
  const voice = load(n)
  expect(voice.VOICE_LANGUAGE).toBe('en-IN')
  await expect(voice.start('Say a symbol')).resolves.toEqual(['reliance', 'reliance industries'])
  expect(n.start).toHaveBeenCalledWith('Say a symbol', 'en-IN')
})

test('a cancel, nothing heard, a busy recognizer and a failure are each their own reason; no words at all is nothing heard', async () => {
  const cases: Array<[unknown, string]> = [
    [coded('E_VOICE_CANCELLED'), 'cancelled'],
    [coded('E_VOICE_NO_MATCH'), 'noMatch'],
    [coded('E_VOICE_BUSY'), 'busy'],
    [coded('E_VOICE_UNAVAILABLE'), 'unavailable'],
    [coded('E_VOICE_FAILED'), 'failed'],
    [new Error('something else'), 'failed'],
  ]
  for (const [thrown, reason] of cases) {
    const voice = load(native({ start: jest.fn(async () => Promise.reject(thrown)) }))
    await expect(voice.start('Say a symbol')).rejects.toMatchObject({ reason })
  }
  for (const empty of [[], [''], null, 'reliance']) {
    const voice = load(native({ start: jest.fn(async () => empty) }))
    await expect(voice.start('Say a symbol')).rejects.toMatchObject({ reason: 'noMatch' })
  }
  expect(load(null).VOICE_ERRORS).toEqual({
    cancelled: 'E_VOICE_CANCELLED',
    noMatch: 'E_VOICE_NO_MATCH',
    busy: 'E_VOICE_BUSY',
    unavailable: 'E_VOICE_UNAVAILABLE',
    failed: 'E_VOICE_FAILED',
  })
})

test("the remote's search key: a listener on onSearchKey while subscribed, removed with its off", () => {
  const remove = jest.fn()
  const n = native({ addListener: jest.fn(() => ({ remove })) })
  const voice = load(n)
  const heard = jest.fn()
  const off = voice.onSearchKey(heard)
  expect(n.addListener).toHaveBeenCalledWith('onSearchKey', expect.any(Function))
  const fire = n.addListener.mock.calls[0]?.[1] as () => void
  fire()
  expect(heard).toHaveBeenCalledTimes(1)
  off()
  expect(remove).toHaveBeenCalledTimes(1)
  // a native side that cannot listen is a key that never arrives
  const broken = load(
    native({
      addListener: jest.fn(() => {
        throw new Error('no events')
      }),
    }),
  )
  expect(() => broken.onSearchKey(heard)()).not.toThrow()
})
