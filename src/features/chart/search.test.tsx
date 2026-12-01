// The symbol search (task 9b; TV design 5.3; rulings M2-R16, M2-R21): `/search?pane=<id>`, from the
// top bar's symbol or the pane menu's Symbol. Typing searches after 400 ms and lists the rows; Select
// on a row picks it for the pane and goes back to the chart. In-app voice search was removed at the
// owner's request (2026-12-01, ruling M2-R21): the field has the first focus, and the TV keyboard's
// own dictation, if it has one, only fills the field. It runs over the real services container and
// a fake OpenAlgo, so the request the server gets is the one the app sends: the device token in its
// header, never a key in its body.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler } from 'react-native'
import SearchRoute from '~/app/(app)/search'
import { ApiError, userMessage } from '~/core/http/errors'
import { useConnection } from '~/core/services/connection'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import type { Route, ScriptedRequest } from '../../../test/helpers/fakeFetch'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { SEARCH_COPY, SEARCH_HINT } from './copy'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { paneParam, SEARCH_DEBOUNCE_MS, searchHref } from './SearchScreen'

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

async function open(o: { routes?: Record<string, Route>; params?: Record<string, string> } = {}) {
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
      <SearchRoute />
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
  expect(SEARCH_HINT.field).toBe('Type a symbol · Back: return to chart')
  await type('reli')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(hint()).toBe(SEARCH_HINT.fieldResults)
  expect(SEARCH_HINT.fieldResults).toBe('Type a symbol · Down: results')
  await type('zzz')
  await pass(SEARCH_DEBOUNCE_MS)
  await answered()
  expect(hint()).toBe(SEARCH_HINT.field)
  expect(searches()).toEqual([{ query: 'reli' }, { query: 'zzz' }])
})

test('the search says nothing about speaking: its words and hints are for typing only (ruling M2-R21)', () => {
  expect(Object.keys(SEARCH_HINT).sort()).toEqual(['field', 'fieldResults', 'list', 'retry'])
  expect(Object.keys(SEARCH_COPY).sort()).toEqual(['empty', 'failed', 'field', 'retry'])
  const words = [
    ...Object.values(SEARCH_HINT),
    SEARCH_COPY.field,
    SEARCH_COPY.retry,
    SEARCH_COPY.failed,
    SEARCH_COPY.empty('RELIANCE'),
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
