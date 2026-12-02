// The symbol search (task 9b; TV design 5.3; rulings M2-R16, M2-R21): `/search?pane=<id>`, from the
// top bar's symbol or the pane menu's Symbol. Typing searches after 400 ms and lists the rows; Select
// on a row picks it for the pane and goes back to the chart. In-app voice search was removed at the
// owner's request (2026-12-01, ruling M2-R21): the field has the first focus, and the TV keyboard's
// own dictation, if it has one, only fills the field. It runs over the real services container and
// a fake OpenAlgo, so the request the server gets is the one the app sends: the device token in its
// header, never a key in its body. Milestone 3, task 5: with nothing typed, the search offers the
// shown web watchlist's symbols (the screens' fake lists, driven by hand; loading unless a case
// gives lists).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler, TVEventHandler } from 'react-native'
import SearchRoute from '~/app/(app)/search'
import { ApiError, userMessage } from '~/core/http/errors'
import { useConnection } from '~/core/services/connection'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import {
  type WatchItem,
  WatchlistsContext,
  type WatchlistsView,
  type WebList,
} from '~/core/watchlists/contract'
import { type as textSize } from '~/ui/tokens'
import { CONTENT } from '~/ui/tv/box'
import type { Route, ScriptedRequest } from '../../../test/helpers/fakeFetch'
import { fakeKeyboard } from '../../../test/helpers/fakeKeyboard'
import { type FakeWatchlists, fakeWatchlists } from '../../../test/helpers/fakeWatchlists'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { textWidthAtMost } from '../../../test/helpers/textWidth'
import { SEARCH_COPY, SEARCH_HINT } from './copy'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { paneParam, SEARCH_DEBOUNCE_MS, SEARCH_MAX_ROWS, searchHref } from './SearchScreen'

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
const mockParams: { current: Record<string, string | undefined> } = { current: {} }
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams.current,
}))

const row = (symbol: string, exchange: string, name: string) => ({
  symbol,
  exchange,
  name,
  token: '1',
  instrumenttype: 'EQ',
})
const RELI = [
  row('RELIANCE', 'NSE', 'RELIANCE INDUSTRIES'),
  row('RELIANCE', 'BSE', 'RELIANCE INDUSTRIES'),
  row('RELINFRA', 'NSE', 'RELIANCE INFRASTRUCTURE'),
]
const TATA = [row('TATAMOTORS', 'NSE', 'TATA MOTORS'), row('TATASTEEL', 'NSE', 'TATA STEEL')]
const success = (data: unknown) => ({ status: 200, body: { status: 'success', data } })
/** OpenAlgo's search: what each query finds. */
const FOUND: Record<string, unknown[]> = { reli: RELI, RELIANCE: RELI, TATA, reliance: RELI }
const SEARCH: Route = (req) => success(FOUND[(req.body as { query: string }).query] ?? [])

let services: Services | null = null
let calls: ScriptedRequest[] = []
let backs: Array<() => boolean | null | undefined> = []

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
/** A request goes out and its reply lands (the read lane may wait a moment for its bucket). */
const answered = () => pass(1_000)

async function open(
  o: {
    routes?: Record<string, Route>
    params?: Record<string, string>
    /** The web's watchlists the search sees: still loading unless a case gives lists. */
    watchlists?: FakeWatchlists
  } = {},
) {
  const s = await seedSignedIn({ routes: { 'POST /api/v1/search': SEARCH, ...o.routes } })
  calls = s.fake.fetch.calls
  const svc = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
  services = svc
  const started = svc.lifecycle.coldStart()
  await pass(10)
  await started
  mockParams.current = { pane: 'p1', ...o.params }
  await render(
    <ServicesProvider value={svc}>
      <WatchlistsContext.Provider value={o.watchlists ?? fakeWatchlists()}>
        <SearchRoute />
      </WatchlistsContext.Provider>
    </ServicesProvider>,
  )
  await pass(10)
}
const searches = () =>
  calls
    .filter((c) => c.url.endsWith('/api/v1/search'))
    .map((c) => c.body as Record<string, unknown>)
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const rows = () => screen.queryAllByTestId(/^search-row-/).map((n) => String(n.props.testID))
const type = async (value: string) => {
  await fireEvent.changeText(screen.getByTestId('search-field'), value)
  await pass(20)
}
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const focus = async (id: string) => {
  await fireEvent(screen.getByTestId(id), 'focus')
  await pass(20)
}
const preferred = (id: string) => screen.getByTestId(id).props.hasTVPreferredFocus === true
const hint = () => text('search-hint')

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 4, 0) })
  useConnection.getState().reset()
  useGridStore.setState({ ...EMPTY_GRID, pick: null })
  mockRouter.back.mockClear()
  backs = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    const back = h as () => boolean
    backs.push(back)
    return {
      remove: () => {
        const at = backs.indexOf(back)
        if (at !== -1) backs.splice(at, 1)
      },
    }
  })
})
afterEach(async () => {
  await cleanup()
  if (services) disposeServices(services)
  services = null
  jest.restoreAllMocks()
  jest.useRealTimers()
})

test("typing 'reli' sends one search with {query:'reli'} after 400 ms and lists the rows", async () => {
  await open()
  for (const value of ['r', 're', 'rel', 'reli']) {
    await type(value)
    await pass(100)
  }
  expect(SEARCH_DEBOUNCE_MS).toBe(400)
  // 399 ms after the last key: nothing yet; at 400 ms the one search goes
  await pass(SEARCH_DEBOUNCE_MS - 121)
  expect(searches()).toEqual([])
  await pass(1)
  await answered()
  expect(searches()).toEqual([{ query: 'reli' }])
  expect(rows()).toEqual([
    'search-row-NSE-RELIANCE',
    'search-row-BSE-RELIANCE',
    'search-row-NSE-RELINFRA',
  ])
  expect(text('search-row-NSE-RELIANCE')).toBe('RELIANCE · NSE · RELIANCE INDUSTRIES')
  // typing on: the old rows stay until the new ones come, and an empty field clears them
  await type('')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(rows()).toEqual([])
  expect(searches()).toHaveLength(1)
  // at most 50 rows
  FOUND.many = Array.from({ length: 80 }, (_, i) => row(`S${i}`, 'NSE', `Stock ${i}`))
  await type('many')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(rows()).toHaveLength(50)
  // the list's hint
  await focus('search-row-NSE-S0')
  expect(hint()).toBe(SEARCH_HINT.list)
  expect(SEARCH_HINT.list).toBe('OK: open chart · Back: return to chart')
})

test('Select on RELIANCE NSE stores the pick for the pane and goes back', async () => {
  await open({ params: { pane: 'p2' } })
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  await press('search-row-NSE-RELIANCE')
  expect(useGridStore.getState().pick).toEqual({
    inst: { exchange: 'NSE', symbol: 'RELIANCE' },
    pane: 'p2',
  })
  expect(mockRouter.back).toHaveBeenCalledTimes(1)
})

test('an API error shows its sentence and Retry; Retry searches again', async () => {
  let fail = true
  await open({
    routes: {
      'POST /api/v1/search': (req) =>
        fail ? { status: 500, body: { status: 'error', message: 'boom' } } : SEARCH(req),
    },
  })
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(text('search-error')).toBe(
    userMessage(new ApiError({ kind: 'Server', status: 500, endpoint: 'search' })),
  )
  expect(text('search-error')).toBe('The server ran into a problem. Try again in a moment.')
  expect(text('search-retry')).toBe(SEARCH_COPY.retry)
  expect(rows()).toEqual([])
  await focus('search-retry')
  expect(hint()).toBe(SEARCH_HINT.retry)
  fail = false
  await press('search-retry')
  await answered()
  expect(searches()).toEqual([{ query: 'reli' }, { query: 'reli' }])
  expect(screen.queryByTestId('search-error')).toBeNull()
  expect(rows()).toHaveLength(3)
})

// The keyboard's Done: before task 8 it always searched the field's words again at once; moving
// the search into useSymbolSearch left it sending only words still waiting, so Done after a failed
// search did nothing (task 8b). It searches again at once whenever the field has words whose last
// answer failed or is not theirs yet; a fresh answer for them is not asked for again.
test("the keyboard's Done searches again at once after a failed search, and sends words still waiting; a fresh answer is not asked for again", async () => {
  let fail = true
  await open({
    routes: {
      'POST /api/v1/search': (req) =>
        fail ? { status: 500, body: { status: 'error', message: 'boom' } } : SEARCH(req),
    },
  })
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(screen.getByTestId('search-retry')).toBeTruthy()
  fail = false
  await fireEvent(screen.getByTestId('search-field'), 'submitEditing')
  await answered()
  expect(searches()).toEqual([{ query: 'reli' }, { query: 'reli' }])
  expect(screen.queryByTestId('search-error')).toBeNull()
  expect(rows()).toHaveLength(3)
  // the words have their answer: Done sends nothing more
  await fireEvent(screen.getByTestId('search-field'), 'submitEditing')
  await answered()
  expect(searches()).toHaveLength(2)
  // newer words still waiting: Done sends them now, not 400 ms after the last key
  await type('TATA')
  await fireEvent(screen.getByTestId('search-field'), 'submitEditing')
  await pass(100)
  expect(searches()).toEqual([{ query: 'reli' }, { query: 'reli' }, { query: 'TATA' }])
  await answered()
  expect(rows()).toHaveLength(2)
  // an empty field: Done searches nothing
  await type('  ')
  await fireEvent(screen.getByTestId('search-field'), 'submitEditing')
  await answered()
  expect(searches()).toHaveLength(3)
})

test('a search that finds nothing says so', async () => {
  await open()
  await type('zzz')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(text('search-empty')).toBe('No symbols match zzz')
  expect(SEARCH_COPY.empty('zzz')).toBe('No symbols match zzz')
})

test('the request has no apikey field: the device token is in its header, put there by the client', async () => {
  await open()
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  const sent = calls.filter((c) => c.url.endsWith('/api/v1/search'))
  expect(sent).toHaveLength(1)
  const [one] = sent
  expect(Object.keys(one?.body as object)).toEqual(['query'])
  expect(one?.url).not.toMatch(/api_?key/i)
  expect(JSON.stringify(one?.body)).not.toMatch(/api_?key/i)
  expect(one?.headers.authorization).toMatch(/^Bearer /)
})

test('the field has the first focus and its hint; there is no microphone, and a route that still asks for voice starts nothing (ruling M2-R21)', async () => {
  // what an older chart's search key built: `voice=1` is not read any more
  await open({ params: { pane: 'p1', voice: '1' } })
  expect(screen.queryByTestId('search-mic')).toBeNull()
  expect(screen.queryByTestId('search-voice-line')).toBeNull()
  expect(preferred('search-field')).toBe(true)
  // nothing found yet: Down goes nowhere, so the hint does not offer it (task 10, C11)
  expect(hint()).toBe(SEARCH_HINT.field)
  expect(SEARCH_HINT.field).toBe('OK: type · Back: return to chart')
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(hint()).toBe(SEARCH_HINT.fieldResults)
  expect(SEARCH_HINT.fieldResults).toBe('OK: type · Down: results')
  await type('zzz')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(hint()).toBe(SEARCH_HINT.field)
  expect(searches()).toEqual([{ query: 'reli' }, { query: 'zzz' }])
})

// The field is a plain one: its TextInput takes the screen's first focus with the TV keyboard down,
// and OK raises it (task 11c). While it is up, Down moves among its keys and Back hides it, then
// returns to the chart, so the hint says what the keyboard's keys do; Back hides it and leaves the
// focus in the field (no blur on Android), and the field's own hint comes back once the app hears
// the keyboard go (keyboardDidHide, where a TV sends it), or at the next D-pad key or OK (task 9a).
test("while the TV keyboard is up the hint says 'Done: search · Back: hide the keyboard then return to chart'; once the app hears it go, though the field keeps the focus, the field's hint again", async () => {
  const keyboard = fakeKeyboard()
  const keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void> = []
  jest.spyOn(TVEventHandler, 'addListener').mockImplementation((cb) => {
    const key = cb as (typeof keys)[number]
    keys.push(key)
    return {
      remove: () => {
        const at = keys.indexOf(key)
        if (at !== -1) keys.splice(at, 1)
      },
    } as ReturnType<typeof TVEventHandler.addListener>
  })
  /** A press of a remote key: its key down, then its key up. */
  const pressKey = (eventType: string) =>
    act(() => {
      for (const action of [0, 1])
        for (const key of [...keys]) key({ eventType, eventKeyAction: action })
    })
  await open()
  // the first focus: the keyboard is down, so the field's hint
  await focus('search-field')
  expect(hint()).toBe(SEARCH_HINT.field)
  // OK raises the keyboard
  await pressKey('select')
  expect(hint()).toBe(SEARCH_HINT.fieldTyping)
  expect(SEARCH_HINT.fieldTyping).toBe(
    'Done: search · Back: hide the keyboard then return to chart',
  )
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(hint()).toBe(SEARCH_HINT.fieldTyping)
  // Back: the keyboard goes, the focus stays in the field; Down reaches the rows now
  await act(() => keyboard.emit('keyboardDidHide'))
  expect(hint()).toBe(SEARCH_HINT.fieldResults)
  // OK raises it again; Back with no keyboardDidHide, then Down reaches the app: down
  await pressKey('select')
  expect(hint()).toBe(SEARCH_HINT.fieldTyping)
  await pressKey('down')
  expect(hint()).toBe(SEARCH_HINT.fieldResults)
  // OK, then Done: it searches, and closes the keyboard
  await pressKey('select')
  await fireEvent(screen.getByTestId('search-field'), 'submitEditing')
  expect(hint()).toBe(SEARCH_HINT.fieldResults)
  // OK, then Down to the rows: the blur, and the rows' hint
  await pressKey('select')
  expect(hint()).toBe(SEARCH_HINT.fieldTyping)
  await fireEvent(screen.getByTestId('search-field'), 'blur')
  await focus(rows()[0] as string)
  expect(hint()).toBe(SEARCH_HINT.list)
})

// The owner's TV (task 9a's device facts, build 08ffe70): Gboard for TV floats over the app, so
// keyboardDidShow and keyboardDidHide never come, and the keyboard takes the first Back. Until the
// next D-pad key or OK the typing hint stays up, so it names both of Back's steps: true with the
// keyboard up and after Back has hidden it (task 9a fix round 1).
test('with no keyboardDidHide (the owner\'s TV), the hint after the Back that hid the keyboard is still true: "Done: search · Back: hide the keyboard then return to chart", and the next Back is the navigator\'s (no screen handler takes it), back to the chart', async () => {
  fakeKeyboard()
  const keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void> = []
  jest.spyOn(TVEventHandler, 'addListener').mockImplementation((cb) => {
    const key = cb as (typeof keys)[number]
    keys.push(key)
    return {
      remove: () => {
        const at = keys.indexOf(key)
        if (at !== -1) keys.splice(at, 1)
      },
    } as ReturnType<typeof TVEventHandler.addListener>
  })
  await open()
  await focus('search-field')
  // OK raises the keyboard (its key down, then its key up)
  await act(() => {
    for (const action of [0, 1])
      for (const key of [...keys]) key({ eventType: 'select', eventKeyAction: action })
  })
  expect(hint()).toBe(SEARCH_HINT.fieldTyping)
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  // Back: the keyboard takes it and hides; the app hears nothing, and the field keeps the focus
  await pass(20)
  expect(hint()).toBe('Done: search · Back: hide the keyboard then return to chart')
  // the next Back reaches the app: nothing on the screen takes it, so it is the navigator's, back to
  // the chart, as the hint said
  expect(backs.some((back) => back() === true)).toBe(false)
  // the hint line is one line on the 864 dp content box, at its caption size
  expect(textWidthAtMost(SEARCH_HINT.fieldTyping, textSize.caption)).toBeLessThanOrEqual(
    CONTENT.width,
  )
})

test('the search says nothing about speaking: its words and hints are for typing only (ruling M2-R21)', () => {
  expect(Object.keys(SEARCH_HINT).sort()).toEqual([
    'field',
    'fieldResults',
    'fieldTyping',
    'fieldWatchlist',
    'list',
    'retry',
  ])
  expect(Object.keys(SEARCH_COPY).sort()).toEqual([
    'empty',
    'failed',
    'field',
    'fromWatchlist',
    'retry',
  ])
  const words = [
    ...Object.values(SEARCH_HINT),
    SEARCH_COPY.field,
    SEARCH_COPY.retry,
    SEARCH_COPY.failed,
    SEARCH_COPY.empty('RELIANCE'),
    SEARCH_COPY.fromWatchlist('Banks'),
  ]
  for (const w of words) expect(w).not.toMatch(/speak|say|voice|heard|microphone|google/i)
})

test('a typed search that names one symbol exactly still lists it: the focus stays in the field, and Select opens it (ruling M2-R21)', async () => {
  await open()
  await focus('search-field')
  await type('RELIANCE')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(searches()).toEqual([{ query: 'RELIANCE' }])
  // RELIANCE on NSE and BSE: a list to pick from, never a pick made for the trader
  expect(rows()).toEqual([
    'search-row-NSE-RELIANCE',
    'search-row-BSE-RELIANCE',
    'search-row-NSE-RELINFRA',
  ])
  expect(preferred('search-row-NSE-RELIANCE')).toBe(false)
  expect(useGridStore.getState().pick).toBeNull()
  expect(mockRouter.back).not.toHaveBeenCalled()
  await focus('search-row-BSE-RELIANCE')
  await press('search-row-BSE-RELIANCE')
  expect(useGridStore.getState().pick).toEqual({
    inst: { exchange: 'BSE', symbol: 'RELIANCE' },
    pane: 'p1',
  })
  expect(mockRouter.back).toHaveBeenCalledTimes(1)
})

test('the pane in the route is decoded once, by expo-router; the chart builds it encoded (task 10, C8)', async () => {
  expect(searchHref('p1')).toBe('/search?pane=p1')
  expect(searchHref('a b&c')).toBe('/search?pane=a%20b%26c')
  // expo-router hands the route its parameters decoded: they are used as they come
  expect(paneParam('a b&c')).toBe('a b&c')
  expect(paneParam('p%41')).toBe('p%41')
  expect(paneParam(['p1', 'p2'])).toBe('p1')
  expect(paneParam(undefined)).toBeNull()
  expect(paneParam('')).toBeNull()
  for (const pane of ['a b&c', 'p%41']) {
    useGridStore.setState({ pick: null })
    // what expo-router gives the route for searchHref(pane)
    await open({ params: { pane } })
    await type('reli')
    await pass(SEARCH_DEBOUNCE_MS)
    await answered()
    await press('search-row-NSE-RELIANCE')
    expect(useGridStore.getState().pick?.pane).toBe(pane)
    await cleanup()
    if (services) disposeServices(services)
    services = null
  }
})

test('after Retry the focus goes to the first result, or to the field when nothing is found (task 10, C1)', async () => {
  let fail = true
  await open({
    routes: {
      'POST /api/v1/search': (req) =>
        fail ? { status: 500, body: { status: 'error', message: 'boom' } } : SEARCH(req),
    },
  })
  await focus('search-field')
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  await focus('search-retry')
  fail = false
  await press('search-retry')
  await answered()
  // Retry is gone: the first row takes the focus it had
  expect(rows()).toHaveLength(3)
  expect(preferred('search-row-NSE-RELIANCE')).toBe(true)
  expect(preferred('search-row-BSE-RELIANCE')).toBe(false)
  // a search typed again in the field keeps the focus in the field: no row asks for it
  await focus('search-field')
  await type('TATA')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(rows()).toEqual(['search-row-NSE-TATAMOTORS', 'search-row-NSE-TATASTEEL'])
  expect(preferred('search-row-NSE-TATAMOTORS')).toBe(false)

  // Retry that finds nothing: the field takes the focus back
  fail = true
  await type('zzz')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  await focus('search-retry')
  const field = screen.getByTestId('search-field')
  fail = false
  await press('search-retry')
  await answered()
  expect(text('search-empty')).toBe('No symbols match zzz')
  expect(screen.getByTestId('search-field')).not.toBe(field)
  expect(preferred('search-field')).toBe(true)
  expect(screen.getByTestId('search-field').props.value).toBe('zzz')
})

describe('the watchlist in the search (Milestone 3, task 5; TV design 5.3)', () => {
  const at = (exchange: string, symbol: string): WatchItem => ({ exchange, symbol })
  const list = (id: string, name: string, items: WatchItem[]): WebList => ({ id, name, items })
  const BANKS = list('banks', 'Banks', [
    at('NSE', 'HDFCBANK'),
    at('NSE', 'ICICIBANK'),
    at('NSE', 'SBIN'),
    at('NFO', 'NIFTY02DEC2626000CE'),
  ])
  const NIFTY50 = list('n50', 'Nifty 50', [at('NSE', 'RELIANCE'), at('NSE', 'INFY')])
  const LATER = list('later', 'Later', [])
  const BIG = list(
    'big',
    'All',
    Array.from({ length: 250 }, (_, i) => at('NSE', `S${String(i).padStart(3, '0')}`)),
  )
  const web = (lists: WebList[]): WatchlistsView => ({
    kind: 'lists',
    source: 'web',
    lists,
    note: null,
  })
  const heading = () => screen.queryByTestId('search-watchlist')

  test("with the field empty, the shown list's symbols are rows under 'From your watchlist: Banks', and the field's hint is 'OK: type · Down: your watchlist'", async () => {
    await open({ watchlists: fakeWatchlists(web([NIFTY50, BANKS]), 'banks') })
    expect(text('search-watchlist')).toBe('From your watchlist: Banks')
    expect(SEARCH_COPY.fromWatchlist('Banks')).toBe('From your watchlist: Banks')
    // drawn as the rows found are, in the list's order
    expect(rows()).toEqual([
      'search-row-NSE-HDFCBANK',
      'search-row-NSE-ICICIBANK',
      'search-row-NSE-SBIN',
      'search-row-NFO-NIFTY02DEC2626000CE',
    ])
    expect(text('search-row-NSE-HDFCBANK')).toBe('HDFCBANK · NSE')
    // the field keeps the first focus, and no row asks for it
    expect(preferred('search-field')).toBe(true)
    expect(rows().filter(preferred)).toEqual([])
    expect(hint()).toBe(SEARCH_HINT.fieldWatchlist)
    expect(SEARCH_HINT.fieldWatchlist).toBe('OK: type · Down: your watchlist')
    // on a row: the list's hint
    await focus('search-row-NSE-SBIN')
    expect(hint()).toBe(SEARCH_HINT.list)
    // nothing was searched for them
    expect(searches()).toEqual([])
  })

  test('with no list shown (none chosen yet) the first list is offered; while the lists load, nothing is', async () => {
    const fake = fakeWatchlists()
    await open({ watchlists: fake })
    expect(heading()).toBeNull()
    expect(rows()).toEqual([])
    expect(hint()).toBe(SEARCH_HINT.field)
    await act(async () => fake.set(web([NIFTY50, BANKS])))
    await pass(20)
    expect(text('search-watchlist')).toBe('From your watchlist: Nifty 50')
    expect(rows()).toEqual(['search-row-NSE-RELIANCE', 'search-row-NSE-INFY'])
    expect(hint()).toBe(SEARCH_HINT.fieldWatchlist)
    // the trader shows another list on the watchlist: the search follows it
    await act(async () => fake.setShown('banks'))
    await pass(20)
    expect(text('search-watchlist')).toBe('From your watchlist: Banks')
  })

  test("with the shown list empty: no 'From your watchlist' heading, and the hint is 'OK: type · Back: return to chart'", async () => {
    await open({ watchlists: fakeWatchlists(web([NIFTY50, LATER]), 'later') })
    expect(heading()).toBeNull()
    expect(rows()).toEqual([])
    expect(hint()).toBe(SEARCH_HINT.field)
    expect(SEARCH_HINT.field).toBe('OK: type · Back: return to chart')
  })

  test('a 250-symbol list offers its first 50 rows, and no more are mounted', async () => {
    await open({ watchlists: fakeWatchlists(web([BIG]), 'big') })
    expect(SEARCH_MAX_ROWS).toBe(50)
    expect(rows()).toHaveLength(SEARCH_MAX_ROWS)
    expect(rows()[0]).toBe('search-row-NSE-S000')
    expect(rows().at(-1)).toBe('search-row-NSE-S049')
    expect(screen.queryByTestId('search-row-NSE-S050')).toBeNull()
    expect(text('search-watchlist')).toBe('From your watchlist: All')
  })

  test('a watchlist row picks for that pane', async () => {
    await open({
      params: { pane: 'p3' },
      watchlists: fakeWatchlists(web([BANKS]), 'banks'),
    })
    await focus('search-row-NFO-NIFTY02DEC2626000CE')
    await fireEvent.press(screen.getByTestId('search-row-NFO-NIFTY02DEC2626000CE'))
    await fireEvent.press(screen.getByTestId('search-row-NFO-NIFTY02DEC2626000CE'))
    await pass(20)
    expect(useGridStore.getState().pick).toEqual({
      inst: { exchange: 'NFO', symbol: 'NIFTY02DEC2626000CE' },
      pane: 'p3',
    })
    // once, as a found row
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(searches()).toEqual([])
  })

  test('typing replaces the rows; clearing the field brings them back', async () => {
    await open({ watchlists: fakeWatchlists(web([BANKS]), 'banks') })
    expect(rows()).toHaveLength(4)
    await focus('search-field')
    await type('reli')
    // typed words: the watchlist goes at once, and the rows found take its place
    expect(heading()).toBeNull()
    expect(rows()).toEqual([])
    expect(hint()).toBe(SEARCH_HINT.field)
    await pass(SEARCH_DEBOUNCE_MS)
    await answered()
    expect(rows()).toEqual([
      'search-row-NSE-RELIANCE',
      'search-row-BSE-RELIANCE',
      'search-row-NSE-RELINFRA',
    ])
    expect(heading()).toBeNull()
    expect(hint()).toBe(SEARCH_HINT.fieldResults)
    // words that find nothing: no watchlist under the sentence
    await type('zzz')
    await pass(SEARCH_DEBOUNCE_MS)
    await answered()
    expect(text('search-empty')).toBe('No symbols match zzz')
    expect(rows()).toEqual([])
    // the field cleared: the watchlist is back at once, and nothing more is searched
    await type('')
    expect(text('search-watchlist')).toBe('From your watchlist: Banks')
    expect(rows()).toHaveLength(4)
    expect(screen.queryByTestId('search-empty')).toBeNull()
    expect(hint()).toBe(SEARCH_HINT.fieldWatchlist)
    await pass(SEARCH_DEBOUNCE_MS)
    await answered()
    expect(rows()).toHaveLength(4)
    expect(searches()).toEqual([{ query: 'reli' }, { query: 'zzz' }])
    // spaces only are nothing typed
    await type('   ')
    expect(rows()).toHaveLength(4)
  })
})
