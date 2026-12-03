// The pane menu (TV design 5.3; rulings M2-R14, M2-R16, M2-R18): OK inside a pane, or the top bar's
// value buttons, open it. Seven items, Back one step at a time, and every change of what the pane
// shows is the TV's own (markTvChange) once the page shows it. The page is played by the test: it
// answers a command with the pane as it is after it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler, TextInput, TVEventHandler } from 'react-native'
import { ChartSyncContext, type ChartSyncStatus } from '~/core/chartsync/contract'
import { usePrefs } from '~/core/config/prefs'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { GridCommand, PaneInfo, PaneStudy } from '~/dom/bridge/protocol'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { focus as FOCUS, outline, spacing, type as textSize } from '~/ui/tokens'
import { CONTENT } from '~/ui/tv/box'
import { type FakeChartSync, fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { fakeKeyboard } from '../../../test/helpers/fakeKeyboard'
import { flexRow, textWidth, textWidthAtMost } from '../../../test/helpers/textWidth'
import { type GridControls, GridControlsContext } from './controls'
import { HINT_COPY, intervalName, MENU_COPY, NAMED_COLOURS } from './copy'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { PAGE_ROWS, PANE_MENU_WIDTH, PaneMenu, type PanePanel, ROW_INSET } from './PaneMenu'

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }))
// A focus guide's destinations go to Android by a command on a TV (react-native-tvos), never as a
// prop: the guide here is the real one, and it also carries them as `testOnlyDestinations`.
jest.mock('react-native/Libraries/Components/TV/TVFocusGuideView', () => {
  const { createElement } = require('react')
  const Real = jest.requireActual('react-native/Libraries/Components/TV/TVFocusGuideView').default
  return {
    __esModule: true,
    default: (props: { destinations?: unknown }) =>
      createElement(Real, { ...props, testOnlyDestinations: props.destinations }),
  }
})

const HALFTREND: PaneStudy = {
  instanceId: 'h1',
  indicatorId: 'halftrend',
  name: 'HalfTrend',
  inputs: [
    { key: 'amplitude', label: 'Amplitude', kind: 'number', value: 2, min: 1, max: 100, step: 1 },
    {
      key: 'channelDeviation',
      label: 'Channel Deviation',
      kind: 'number',
      value: 2,
      min: 0,
      max: 20,
      step: 0.1,
    },
    { key: 'showLabels', label: 'Show Buy/Sell Labels', kind: 'boolean', value: true },
    {
      key: 'source',
      label: 'Source',
      kind: 'choice',
      value: 'close',
      options: [
        { label: 'Close', value: 'close' },
        { label: 'Open', value: 'open' },
        { label: 'High', value: 'high' },
      ],
    },
    { key: 'upColor', label: 'Uptrend', kind: 'color', value: '#2962ff' },
  ],
}
const SMA: PaneStudy = { instanceId: 'j1', indicatorId: 'sma', name: 'SMA', inputs: [] }
const pane = (o: Partial<PaneInfo> & { id: string }): PaneInfo => ({
  symbol: 'NIFTY',
  exchange: 'NSE_INDEX',
  interval: '5m',
  chartType: 'candlestick',
  studies: [],
  status: 'ready',
  ...o,
})
const P1 = pane({
  id: 'p1',
  symbol: 'INFY',
  exchange: 'NSE',
  interval: '15m',
  chartType: 'line',
  studies: [SMA, HALFTREND],
})

let chartSync: FakeChartSync
let posted: GridCommand[]
let controls: GridControls & { post: jest.Mock }
let onClose: jest.Mock
let onHint: jest.Mock
let syncNow: jest.Mock
let backs: Array<() => boolean | null | undefined>
let keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void>

/** Two panes, p1 active, with the catalog and the intervals the page and the web gave. */
function seed(over: Partial<ReturnType<typeof useGridStore.getState>> = {}) {
  useGridStore.setState({
    ...EMPTY_GRID,
    panes: { p0: pane({ id: 'p0' }), p1: P1 },
    order: ['p0', 'p1'],
    active: 'p1',
    catalog: {
      chartTypes: [
        { id: 'candlestick', name: 'Candles' },
        { id: 'line', name: 'Line' },
        { id: 'heikin-ashi', name: 'Heikin Ashi' },
      ],
      studies: [
        { id: 'sma', name: 'SMA', category: 'Trend' },
        { id: 'halftrend', name: 'HalfTrend', category: 'Trend' },
        { id: 'rsi', name: 'RSI', category: 'Momentum' },
        { id: 'macd', name: 'MACD', category: 'Momentum' },
        { id: 'obv', name: 'OBV', category: 'Volume' },
        { id: 'openscript:rsi_div', name: 'RSI Divergence', category: 'OpenScript' },
      ],
    },
    intervals: ['1m', '3m', '5m', '15m', '30m', '1h', 'D', 'W'],
    favorites: ['1m', '5m', '15m', '1h', 'D'],
    ...over,
  })
}

/** The page: a command lands, and the pane it changed is said a moment later. */
function page(c: GridCommand) {
  posted.push(c)
  if (!('pane' in c) || c.pane === null) return
  const id = c.pane
  const was = useGridStore.getState().panes[id]
  if (was === undefined) return
  let next: PaneInfo | null = null
  if (c.op === 'interval') next = { ...was, interval: c.interval }
  if (c.op === 'chartType') next = { ...was, chartType: c.chartType }
  if (c.op === 'addStudy') {
    next = {
      ...was,
      studies: [...was.studies, { instanceId: 'n1', indicatorId: c.indicatorId, name: 'x' }],
    }
  }
  if (c.op === 'removeStudy') {
    next = { ...was, studies: was.studies.filter((s) => s.instanceId !== c.instanceId) }
  }
  if (c.op === 'studySettings') {
    next = {
      ...was,
      studies: was.studies.map((s) =>
        s.instanceId !== c.instanceId
          ? s
          : {
              ...s,
              inputs: (s.inputs ?? []).map((i) =>
                Object.hasOwn(c.settings, i.key)
                  ? ({ ...i, value: c.settings[i.key] } as never)
                  : i,
              ),
            },
      ),
    }
  }
  const shown = next
  if (shown === null) return
  void Promise.resolve().then(() =>
    useGridStore.getState().fromEvent({ v: 1, kind: 'event', name: 'pane', pane: shown }),
  )
}

async function open(start: PanePanel = 'root', id = 'p1') {
  const services = { chartSync } as unknown as Services
  await render(
    <ThemeProvider>
      <ServicesProvider value={services}>
        <ChartSyncContext.Provider value={chartSync}>
          <GridControlsContext.Provider value={controls}>
            <PaneMenu pane={id} start={start} onClose={onClose} onHint={onHint} />
          </GridControlsContext.Provider>
        </ChartSyncContext.Provider>
      </ServicesProvider>
    </ThemeProvider>,
  )
  await flush()
}
const flush = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(50)
  })
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await flush()
}
const focus = async (id: string) => {
  await fireEvent(screen.getByTestId(id), 'focus')
  await flush()
}
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
/** The items a panel lists, by testID, in order. */
const items = (prefix: string) =>
  screen
    .queryAllByTestId(new RegExp(`^${prefix}`))
    .map((n) => String(n.props.testID))
    .filter((id) => !id.endsWith('-value'))
/** Android's Back: the newest listener first, until one handles it. */
async function pressBack(): Promise<boolean> {
  let handled = false
  await act(async () => {
    for (const back of [...backs].reverse()) {
      if (back()) {
        handled = true
        return
      }
    }
  })
  await flush()
  return handled
}
/** A key on the remote (its key down). */
async function tv(eventType: string) {
  await act(async () => {
    for (const key of [...keys]) key({ eventType, eventKeyAction: 0 })
  })
  await flush()
}
const lastHint = () => onHint.mock.calls.at(-1)?.[0]

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 0) })
  chartSync = fakeChartSync()
  syncNow = jest.fn(() => Promise.resolve())
  chartSync.syncNow = syncNow
  posted = []
  controls = {
    post: jest.fn(page),
    reload: jest.fn(),
    redraw: jest.fn(),
    ready: true,
    markTvChange: () => chartSync.markTvChange(),
    syncNow: () => chartSync.syncNow(),
    webLayout: jest.fn(),
  }
  onClose = jest.fn()
  onHint = jest.fn()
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
  keys = []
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
  mockRouter.push.mockClear()
  seed()
})
afterEach(async () => {
  await cleanup()
  useGridStore.setState({ ...EMPTY_GRID, pick: null })
  jest.restoreAllMocks()
  jest.useRealTimers()
})

const ROOT = [
  'pane-menu-symbol',
  'pane-menu-interval',
  'pane-menu-charttype',
  'pane-menu-indicators',
  'pane-menu-fullscreen',
  'pane-menu-reset',
  'pane-menu-sync',
]

test('the menu lists the seven items with Symbol focused, each saying what it is now', async () => {
  await open()
  expect(items('pane-menu-(symbol|interval|charttype|indicators|fullscreen|reset|sync)$')).toEqual(
    ROOT,
  )
  expect(ROOT.map((id) => screen.getByTestId(id).props.hasTVPreferredFocus === true)).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
    false,
  ])
  expect(text('pane-menu-symbol')).toBe('SymbolINFY')
  expect(text('pane-menu-interval')).toBe('Interval15 minutes')
  expect(text('pane-menu-charttype')).toBe('Chart typeLine')
  expect(text('pane-menu-indicators')).toBe('Indicators2')
  expect(text('pane-menu-fullscreen')).toBe('Full screen')
  expect(text('pane-menu-reset')).toBe('Reset view')
  expect(text('pane-menu-sync')).toBe('Sync now')
  // a side panel the focus cannot leave
  expect(screen.getByTestId('pane-menu-trap').props).toMatchObject({
    trapFocusUp: true,
    trapFocusDown: true,
    trapFocusLeft: true,
    trapFocusRight: true,
  })
  expect(lastHint()).toBe(HINT_COPY.menu)
  expect(HINT_COPY.menu).toBe('OK: pick · Back: close')
})

test('a maximized pane offers Exit full screen; a grid of one has no Full screen at all', async () => {
  seed({ maximized: 'p1' })
  await open()
  expect(text('pane-menu-fullscreen')).toBe('Exit full screen')
  await cleanup()
  seed({ panes: { p0: pane({ id: 'p0' }) }, order: ['p0'], active: 'p0' })
  await open('root', 'p0')
  expect(screen.queryByTestId('pane-menu-fullscreen')).toBeNull()
  expect(items('pane-menu-(symbol|interval|charttype|indicators|fullscreen|reset|sync)$')).toEqual(
    ROOT.filter((id) => id !== 'pane-menu-fullscreen'),
  )
})

test('Symbol goes to the search for this pane and closes the menu', async () => {
  await open()
  await press('pane-menu-symbol')
  expect(mockRouter.push).toHaveBeenCalledWith('/search?pane=p1')
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(posted).toEqual([])
  expect(chartSync.tvChanges).toBe(0)
})

test("Interval lists 1m, 5m, 15m, 1h, D first, then the server's others, by name; the current one is marked and focused", async () => {
  await open()
  await press('pane-menu-interval')
  const codes = items('pane-menu-interval-').map((id) => id.replace('pane-menu-interval-', ''))
  expect(codes).toEqual(['1m', '5m', '15m', '1h', 'D', '3m', '30m', 'W'])
  expect(codes.map((c) => text(`pane-menu-interval-${c}`))).toEqual([
    '1 minute',
    '5 minutes',
    `15 minutes${MENU_COPY.current}`,
    '1 hour',
    '1 day',
    '3 minutes',
    '30 minutes',
    '1 week',
  ])
  expect(screen.getByTestId('pane-menu-interval-15m').props.hasTVPreferredFocus).toBe(true)
  expect(lastHint()).toBe(HINT_COPY.submenu)
  expect(HINT_COPY.submenu).toBe('OK: pick · Back: go back')

  // a pick: posted, the menu closes, and it is the TV's change once the page shows it
  await press('pane-menu-interval-1h')
  expect(posted).toEqual([{ op: 'interval', pane: 'p1', interval: '1h' }])
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(useGridStore.getState().panes.p1?.interval).toBe('1h')
  expect(chartSync.tvChanges).toBe(1)
})

test('picking what the pane already shows changes nothing; a page that never shows a change makes no TV change', async () => {
  await open()
  await press('pane-menu-interval')
  await press('pane-menu-interval-15m')
  expect(posted).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
  await cleanup()
  // the page refuses: nothing comes back, and after the wait it is still not the TV's change
  controls.post = jest.fn((c: GridCommand) => {
    posted.push(c)
  })
  await open()
  await press('pane-menu-charttype')
  await press('pane-menu-charttype-heikin-ashi')
  expect(posted).toEqual([{ op: 'chartType', pane: 'p1', chartType: 'heikin-ashi' }])
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10_000)
  })
  expect(chartSync.tvChanges).toBe(0)
})

test('Chart type lists every chart type the page offers, by name; a pick posts chartType', async () => {
  await open('chartType')
  expect(items('pane-menu-charttype-')).toEqual([
    'pane-menu-charttype-candlestick',
    'pane-menu-charttype-line',
    'pane-menu-charttype-heikin-ashi',
  ])
  expect(text('pane-menu-charttype-line')).toBe(`Line${MENU_COPY.current}`)
  expect(screen.getByTestId('pane-menu-charttype-line').props.hasTVPreferredFocus).toBe(true)
  await press('pane-menu-charttype-heikin-ashi')
  expect(posted).toEqual([{ op: 'chartType', pane: 'p1', chartType: 'heikin-ashi' }])
  expect(chartSync.tvChanges).toBe(1)
})

test('Indicators -> Add indicator -> Momentum -> RSI posts addStudy p1 rsi and closes', async () => {
  await open()
  await press('pane-menu-indicators')
  expect(items('pane-menu-(add|remove|settings)$')).toEqual([
    'pane-menu-add',
    'pane-menu-remove',
    'pane-menu-settings',
  ])
  expect(screen.getByTestId('pane-menu-add').props.hasTVPreferredFocus).toBe(true)
  await press('pane-menu-add')
  // the library's groups, most used first, then the trader's OpenScript studies
  expect(items('pane-menu-category-')).toEqual([
    'pane-menu-category-Trend',
    'pane-menu-category-Momentum',
    'pane-menu-category-Volume',
    'pane-menu-category-OpenScript',
  ])
  await press('pane-menu-category-Momentum')
  expect(items('pane-menu-study-')).toEqual(['pane-menu-study-macd', 'pane-menu-study-rsi'])
  await press('pane-menu-study-rsi')
  expect(posted).toEqual([{ op: 'addStudy', pane: 'p1', indicatorId: 'rsi' }])
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(chartSync.tvChanges).toBe(1)
})

test("Remove indicator lists p1's studies; a pick posts removeStudy", async () => {
  await open('indicators')
  await press('pane-menu-remove')
  expect(items('pane-menu-remove-')).toEqual(['pane-menu-remove-j1', 'pane-menu-remove-h1'])
  expect(text('pane-menu-remove-h1')).toBe('HalfTrend')
  await press('pane-menu-remove-h1')
  expect(posted).toEqual([{ op: 'removeStudy', pane: 'p1', instanceId: 'h1' }])
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(chartSync.tvChanges).toBe(1)
})

test('a pane with no studies offers Add indicator only', async () => {
  await open('indicators', 'p0')
  expect(items('pane-menu-(add|remove|settings)$')).toEqual(['pane-menu-add'])
})

test('Indicator settings on HalfTrend: Amplitude 2 -> Right -> 3, Apply posts studySettings with amplitude 3', async () => {
  await open('indicators')
  await press('pane-menu-settings')
  expect(items('pane-menu-settings-')).toEqual(['pane-menu-settings-j1', 'pane-menu-settings-h1'])
  await press('pane-menu-settings-h1')
  // one row per setting, then Apply and Back
  expect(items('study-input-')).toEqual([
    'study-input-amplitude',
    'study-input-channelDeviation',
    'study-input-showLabels',
    'study-input-source',
    'study-input-upColor',
  ])
  expect(screen.getByTestId('study-input-amplitude').props.hasTVPreferredFocus).toBe(true)
  expect(text('study-input-amplitude-value')).toBe('2')
  await focus('study-input-amplitude')
  // nothing to apply yet: OK does nothing here, and the hint does not offer it (task 10, C3)
  expect(lastHint()).toBe(HINT_COPY.stepper)
  expect(HINT_COPY.stepper).toBe('Left/Right: change · Back: go back')
  await tv('right')
  expect(text('study-input-amplitude-value')).toBe('3')
  expect(lastHint()).toBe(HINT_COPY.stepperApply)
  // once something changed, Back lets it go, and the hint says so (final review, finding 1)
  expect(HINT_COPY.stepperApply).toBe('Left/Right: change · OK: apply · Back: cancel changes')
  // Left at the lowest value stays there
  await tv('left')
  await tv('left')
  await tv('left')
  expect(text('study-input-amplitude-value')).toBe('1')
  await tv('right')
  await tv('right')
  expect(text('study-input-amplitude-value')).toBe('3')
  // a step of 0.1 counts in tenths, never 2.3000000000000003
  await focus('study-input-channelDeviation')
  await tv('right')
  await tv('right')
  await tv('right')
  expect(text('study-input-channelDeviation-value')).toBe('2.3')
  await tv('left')
  await tv('left')
  await tv('left')
  expect(text('study-input-channelDeviation-value')).toBe('2')
  // nothing is posted until Apply
  expect(posted).toEqual([])
  await focus('study-apply')
  expect(lastHint()).toBe(HINT_COPY.applyChanged)
  await press('study-apply')
  expect(posted).toEqual([
    { op: 'studySettings', pane: 'p1', instanceId: 'h1', settings: { amplitude: 3 } },
  ])
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(chartSync.tvChanges).toBe(1)
})

test('a held key steps once for each key down, even before the screen draws again', async () => {
  await open('indicators')
  await press('pane-menu-settings')
  await press('pane-menu-settings-h1')
  await focus('study-input-amplitude')
  await act(async () => {
    for (let n = 0; n < 4; n++) for (const key of [...keys]) key({ eventType: 'right' })
  })
  await flush()
  expect(text('study-input-amplitude-value')).toBe('6')
})

test('a switch turns with OK, a choice cycles with Left and Right, a colour is picked from named colours; OK on a number applies', async () => {
  await open('indicators')
  await press('pane-menu-settings')
  await press('pane-menu-settings-h1')
  await focus('study-input-showLabels')
  expect(lastHint()).toBe(HINT_COPY.toggle)
  expect(text('study-input-showLabels-value')).toBe('On')
  await press('study-input-showLabels')
  expect(text('study-input-showLabels-value')).toBe('Off')
  await focus('study-input-source')
  // the switch turned: there is something to apply
  expect(lastHint()).toBe(HINT_COPY.stepperApply)
  expect(text('study-input-source-value')).toBe('Close')
  await tv('right')
  expect(text('study-input-source-value')).toBe('Open')
  await tv('left')
  await tv('left')
  // around the end
  expect(text('study-input-source-value')).toBe('High')
  await focus('study-input-upColor')
  // the switch turned: Back would let that go
  expect(lastHint()).toBe(HINT_COPY.colourChanged)
  expect(text('study-input-upColor-value')).toBe('Blue')
  await press('study-input-upColor')
  expect(items('study-colour-').map((id) => text(id))).toEqual(NAMED_COLOURS.map((c) => c.name))
  expect(NAMED_COLOURS.map((c) => c.name)).toEqual([
    'Blue',
    'Red',
    'Green',
    'Orange',
    'Purple',
    'Teal',
    'Grey',
    'Black',
    'White',
  ])
  // the colour it has is focused
  expect(screen.getByTestId('study-colour-Blue').props.hasTVPreferredFocus).toBe(true)
  await press('study-colour-Teal')
  // back on the settings, with the colour picked
  expect(text('study-input-upColor-value')).toBe('Teal')
  expect(posted).toEqual([])
  // OK on a number applies everything changed
  await focus('study-input-amplitude')
  await press('study-input-amplitude')
  const teal = NAMED_COLOURS.find((c) => c.name === 'Teal')?.hex
  expect(posted).toEqual([
    {
      op: 'studySettings',
      pane: 'p1',
      instanceId: 'h1',
      settings: { showLabels: false, source: 'high', upColor: teal },
    },
  ])
})

test('Apply with nothing changed posts nothing; Back on the settings drops the changes', async () => {
  await open('indicators')
  await press('pane-menu-settings')
  await press('pane-menu-settings-h1')
  await focus('study-input-amplitude')
  await tv('right')
  expect(await pressBack()).toBe(true)
  expect(items('pane-menu-settings-')).toEqual(['pane-menu-settings-j1', 'pane-menu-settings-h1'])
  await press('pane-menu-settings-h1')
  expect(text('study-input-amplitude-value')).toBe('2')
  await press('study-back')
  expect(items('pane-menu-settings-')).toHaveLength(2)
  await press('pane-menu-settings-h1')
  await press('study-apply')
  expect(posted).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('Sync now calls syncNow and closes', async () => {
  await open()
  await press('pane-menu-sync')
  expect(syncNow).toHaveBeenCalledTimes(1)
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(posted).toEqual([])
})

test.each<[string, ChartSyncStatus]>([
  ['chart sync is off (an older server)', { kind: 'off' }],
  ['a device without Charts', { kind: 'no_scope', message: null }],
  ['an app too old for the web setup', { kind: 'update_app' }],
])(
  'no Sync now where it has no web setup to bring (%s): the other six items (task 10 fix round 1, finding 2)',
  async (_, status) => {
    chartSync.set({ status })
    await open()
    expect(
      items('pane-menu-(symbol|interval|charttype|indicators|fullscreen|reset|sync)$'),
    ).toEqual(ROOT.filter((id) => id !== 'pane-menu-sync'))
    expect(screen.getByTestId('pane-menu-symbol').props.hasTVPreferredFocus).toBe(true)
  },
)

test('a status that changes while the menu is open never takes Sync now away under the focus', async () => {
  await open()
  await focus('pane-menu-sync')
  await act(async () => chartSync.set({ status: { kind: 'off' } }))
  await flush()
  expect(text('pane-menu-sync')).toBe('Sync now')
})

test('Sync now is offered while the web setup is waited for, and where nothing is saved there yet: it looks again', async () => {
  for (const status of [{ kind: 'waiting', failed: true }, { kind: 'empty' }] as const) {
    chartSync.set({ status })
    await open()
    expect(text('pane-menu-sync')).toBe('Sync now')
    await cleanup()
  }
})

test('Back steps out one level', async () => {
  await open()
  await press('pane-menu-indicators')
  await press('pane-menu-add')
  await press('pane-menu-category-Momentum')
  expect(items('pane-menu-study-')).toHaveLength(2)
  expect(await pressBack()).toBe(true)
  expect(items('pane-menu-category-')).toHaveLength(4)
  // the item it came from has the focus again
  expect(screen.getByTestId('pane-menu-category-Momentum').props.hasTVPreferredFocus).toBe(true)
  expect(await pressBack()).toBe(true)
  expect(screen.getByTestId('pane-menu-add').props.hasTVPreferredFocus).toBe(true)
  expect(await pressBack()).toBe(true)
  expect(items('pane-menu-(symbol|interval|charttype|indicators|fullscreen|reset|sync)$')).toEqual(
    ROOT,
  )
  expect(screen.getByTestId('pane-menu-indicators').props.hasTVPreferredFocus).toBe(true)
  expect(lastHint()).toBe(HINT_COPY.menu)
  expect(onClose).not.toHaveBeenCalled()
  expect(await pressBack()).toBe(true)
  expect(onClose).toHaveBeenCalledTimes(1)
  await cleanup()
  // opened at a panel of its own (the top bar's Interval): Back there closes it
  onClose.mockClear()
  await open('interval')
  expect(await pressBack()).toBe(true)
  expect(onClose).toHaveBeenCalledTimes(1)
})

// Task 9a fix round 1 (finding 3): a panel that changes takes the focused row away. On the TV,
// Android then gives the focus to the first focusable on screen (the top bar's symbol) unless a
// focus guide above the removed view parks it (react-native-tvos's recoverFocus: only for a guide
// with autoFocus or destinations). So the trap is such a guide, and each panel is one plain view
// of its own, never flattened away, made again for each panel; the new panel's preferred view then
// takes the focus (it must be a View: task 11c, below).
test('the focus stays in the menu as a panel changes: the trap parks it (autoFocus) and each panel is one view of its own, made again for each panel', async () => {
  await open()
  const trap = screen.getByTestId('pane-menu-trap')
  expect(trap.props.autoFocus).toBe(true)
  const body = () => screen.getByTestId('pane-menu-panel')
  /** The nearest native view above a view (components in between are not views). */
  const hostParent = (el: ReturnType<typeof body>) => {
    let p = el.parent
    while (p !== null && typeof p.type !== 'string') p = p.parent
    return p
  }
  /** The panel's view is the trap's own child, and kept as a native view. */
  const inTrap = () => {
    expect(body().props.collapsable).toBe(false)
    expect(hostParent(body())?.props.testID).toBe('pane-menu-trap')
  }
  inTrap()
  const root = body()
  await press('pane-menu-interval')
  inTrap()
  expect(body()).not.toBe(root)
  expect(screen.getByTestId('pane-menu-interval-15m').props.hasTVPreferredFocus).toBe(true)
  const interval = body()
  expect(await pressBack()).toBe(true)
  expect(body()).not.toBe(interval)
  // a study's settings and its colours: the same
  await press('pane-menu-indicators')
  await press('pane-menu-settings')
  await press('pane-menu-settings-h1')
  inTrap()
  const settings = body()
  await press('study-input-upColor')
  inTrap()
  expect(body()).not.toBe(settings)
})

test('a study change calls markTvChange; Reset view and Full screen do not', async () => {
  await open()
  await press('pane-menu-reset')
  expect(posted).toEqual([{ op: 'fit', pane: 'p1' }])
  expect(onClose).toHaveBeenCalledTimes(1)
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10_000)
  })
  expect(chartSync.tvChanges).toBe(0)
  await cleanup()
  await open()
  await press('pane-menu-fullscreen')
  expect(posted.at(-1)).toEqual({ op: 'maximize', pane: 'p1' })
  expect(chartSync.tvChanges).toBe(0)
  await cleanup()
  seed({ maximized: 'p1' })
  await open()
  await press('pane-menu-fullscreen')
  expect(posted.at(-1)).toEqual({ op: 'maximize', pane: null })
  await cleanup()
  await open('indicators')
  await press('pane-menu-remove')
  await press('pane-menu-remove-j1')
  expect(chartSync.tvChanges).toBe(1)
})

test('until the chart is ready a pick changes nothing', async () => {
  controls.ready = false
  await open('interval')
  await press('pane-menu-interval-1h')
  expect(posted).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('intervals in plain words', () => {
  expect(
    ['1s', '30s', '1m', '3m', '1h', '4h', 'D', 'W', 'M', '3M', '2W', '7x'].map(intervalName),
  ).toEqual([
    '1 second',
    '30 seconds',
    '1 minute',
    '3 minutes',
    '1 hour',
    '4 hours',
    '1 day',
    '1 week',
    '1 month',
    '3 months',
    '2 weeks',
    '7x',
  ])
})

// ── task 9b: carried from task 9a's review (design 5.0) ─────────────────────────────────────────

/** A view's style, flattened. */
const look = (id: string) =>
  Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
const openSettings = async (instanceId = 'h1') => {
  await open('indicators')
  await press('pane-menu-settings')
  await press(`pane-menu-settings-${instanceId}`)
}

test('each settings row looks like its control: a number and a choice have Left and Right arrows drawn as shapes (dimmed at a bound), a switch its track and knob, a colour its swatch (task 9b, C3)', async () => {
  await openSettings()
  for (const key of ['amplitude', 'channelDeviation', 'source']) {
    for (const side of ['less', 'more']) {
      const id = `study-${side}-${key}`
      // a shape, not a glyph in the text
      expect([id, textOf(screen.getByTestId(id))]).toEqual([id, ''])
    }
  }
  // the value sits between its arrows
  const row = screen.getByTestId('study-input-amplitude')
  const order = (n: unknown): string[] => {
    const node = n as { props?: { testID?: string }; children?: unknown[] }
    const own = node.props?.testID ? [node.props.testID] : []
    return [...own, ...(node.children ?? []).flatMap(order)]
  }
  const parts = order(row).filter((id) => /^study-.*amplitude/.test(id))
  expect(parts.filter((id) => id !== 'study-input-amplitude')).toEqual([
    'study-less-amplitude',
    'study-input-amplitude-value',
    'study-more-amplitude',
  ])
  // at its lowest the Left arrow is dimmed: Left can go no further
  await focus('study-input-amplitude')
  await tv('left')
  expect(text('study-input-amplitude-value')).toBe('1')
  expect(look('study-less-amplitude').opacity as number).toBeLessThan(1)
  expect(look('study-more-amplitude').opacity ?? 1).toBe(1)
  // a choice wraps around, so neither arrow is ever dimmed
  expect(look('study-less-source').opacity ?? 1).toBe(1)
  // a switch: its words, a track and a knob that moves with it
  expect(text('study-input-showLabels-value')).toBe('On')
  expect(look('study-knob-showLabels').alignSelf).toBe('flex-end')
  const onTrack = look('study-switch-showLabels').backgroundColor
  await press('study-input-showLabels')
  expect(text('study-input-showLabels-value')).toBe('Off')
  expect(look('study-knob-showLabels').alignSelf).toBe('flex-start')
  expect(look('study-switch-showLabels').backgroundColor).not.toBe(onTrack)
  // a colour: its swatch beside its name
  expect(look('study-swatch-upColor')).toMatchObject({ backgroundColor: '#2962ff' })
  expect(text('study-input-upColor-value')).toBe('Blue')
})

test('OK on a number or a choice that has not changed keeps the menu and posts nothing; once something changed, OK applies (task 9b, C3)', async () => {
  await openSettings()
  await focus('study-input-amplitude')
  await press('study-input-amplitude')
  await focus('study-input-source')
  await press('study-input-source')
  expect(onClose).not.toHaveBeenCalled()
  expect(posted).toEqual([])
  expect(screen.getByTestId('study-input-source')).toBeTruthy()
  // a step there and back is no change either
  await tv('right')
  await tv('left')
  await press('study-input-source')
  expect(onClose).not.toHaveBeenCalled()
  await tv('right')
  await press('study-input-source')
  expect(posted).toEqual([
    { op: 'studySettings', pane: 'p1', instanceId: 'h1', settings: { source: 'open' } },
  ])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test("a row's focus grow fits inside the panel: each list insets its rows by at least what 1.05 adds, so the ring is never cut (task 9b, C6)", async () => {
  const fits = (id: string) => {
    const pad = Object.assign(
      {},
      ...[screen.getByTestId(id).props.contentContainerStyle].flat(9),
    ) as Record<string, number>
    const inset = pad.paddingHorizontal ?? 0
    const width = PANE_MENU_WIDTH - 2 * spacing.md - 2 * inset
    // half of what the grow adds to the row's width, on each side, and as much for its height
    expect([id, inset >= (width * (FOCUS.scale - 1)) / 2]).toEqual([id, true])
    expect([id, (pad.paddingVertical ?? 0) >= (56 * (FOCUS.scale - 1)) / 2]).toEqual([id, true])
  }
  await open()
  fits('pane-menu-list')
  await press('pane-menu-indicators')
  await press('pane-menu-settings')
  await press('pane-menu-settings-h1')
  fits('study-list')
})

// Final review, finding 1. Inside the menu's trap Android's FocusFinder searches the trap's
// children only (ReactViewGroup.focusSearch). The rows sit inset by ROW_INSET; Apply and Back sat
// at the panel's left edge in a row of their own, so FOCUS_LEFT from any row found Apply (its left
// and right edges are both left of the row's: FocusFinder.isCandidate), and Down from the last row
// found Back (its centre is nearer the row's). Left on a number stepped it and also moved the focus
// to Apply; Down then OK threw the change away. Now Apply and Back sit in one focus guide across the
// panel's width, inset as the rows are, whose destination is Apply. From a row Android sees the
// guide alone (react-native-tvos adds a guide with destinations as one focusable while the focus is
// outside it): its rect spans the panel, so it is never left or right of a row, and Down from the
// last row enters it at Apply. Inside it, Left and Right move between Apply and Back.
test('Apply and Back are one focus guide across the panel, inset as the rows are, entered at Apply: Left and Right stay on a row, Down from the last row enters at Apply (final review, finding 1)', async () => {
  await openSettings()
  const guide = screen.getByTestId('study-buttons')
  // its destination is Apply (react-native-tvos sends it by a command; the test sees the prop)
  const to = (guide.props.testOnlyDestinations ?? []) as Array<{ props?: { testID?: string } }>
  expect(to.map((d) => d.props?.testID)).toEqual(['study-apply'])
  // across the panel's width, its buttons inset as the rows are
  expect(look('study-buttons')).toMatchObject({
    alignSelf: 'stretch',
    paddingHorizontal: ROW_INSET,
  })
  const rows = Object.assign(
    {},
    ...[screen.getByTestId('study-list').props.contentContainerStyle].flat(9),
  ) as Record<string, number>
  expect(rows.paddingHorizontal).toBe(ROW_INSET)
  // Apply and Back are inside it, Apply first
  const inGuide = (id: string) => {
    let p = screen.getByTestId(id).parent
    while (p !== null && p.props.testID !== 'study-buttons') p = p.parent
    return p !== null
  }
  expect([inGuide('study-apply'), inGuide('study-back')]).toEqual([true, true])
  // FocusFinder's rule for Left and Right (isCandidate) over the rects the styles give, in the
  // trap's width: a row spans [ROW_INSET, W - ROW_INSET], the guide [0, W]
  const W = PANE_MENU_WIDTH - 1 - 2 * spacing.md
  const row = { left: ROW_INSET, right: W - ROW_INSET }
  const buttons = { left: 0, right: W }
  const leftOf = (src: typeof row, dest: typeof row) =>
    (src.right > dest.right || src.left >= dest.right) && src.left > dest.left
  const rightOf = (src: typeof row, dest: typeof row) =>
    (src.left < dest.left || src.right <= dest.left) && src.right < dest.right
  expect([leftOf(row, buttons), rightOf(row, buttons)]).toEqual([false, false])
})

// Task 11a (the final review's re-review): react-native-tvos sends a guide's destinations to Android
// by a command each time it is handed a new array. Stepping a value renders the panel again; the
// guide keeps the array it had, so no command goes for a destination that did not change.
test('the guide is handed the same destinations on every render: stepping a value sends Android nothing new (task 11a)', async () => {
  await openSettings()
  const before = screen.getByTestId('study-buttons').props.testOnlyDestinations as unknown[]
  expect(before).toHaveLength(1)
  await focus('study-input-amplitude')
  await tv('right')
  await tv('right')
  expect(lastHint()).toBe(HINT_COPY.stepperApply)
  // compared by identity (printing a host view on a mismatch would never end)
  const same = screen.getByTestId('study-buttons').props.testOnlyDestinations === before
  expect(same).toBe(true)
})

test('once a setting changed, the hint says Back cancels the changes, on a row and on Back (final review, finding 1)', async () => {
  await openSettings()
  await focus('study-input-amplitude')
  expect(lastHint()).toBe(HINT_COPY.stepper)
  await focus('study-back')
  expect(lastHint()).toBe(HINT_COPY.back)
  expect(HINT_COPY.back).toBe('OK: go back')
  await focus('study-input-amplitude')
  await tv('right')
  expect(lastHint()).toBe(HINT_COPY.stepperApply)
  expect(HINT_COPY.stepperApply).toBe('Left/Right: change · OK: apply · Back: cancel changes')
  await focus('study-input-showLabels')
  expect(lastHint()).toBe(HINT_COPY.toggleChanged)
  expect(HINT_COPY.toggleChanged).toBe('OK: switch · Back: cancel changes')
  await focus('study-input-upColor')
  expect(lastHint()).toBe(HINT_COPY.colourChanged)
  await focus('study-apply')
  expect(lastHint()).toBe(HINT_COPY.applyChanged)
  expect(HINT_COPY.applyChanged).toBe('OK: apply · Back: cancel changes')
  await focus('study-back')
  expect(lastHint()).toBe(HINT_COPY.backChanged)
  expect(HINT_COPY.backChanged).toBe('OK: cancel changes')
  // OK there lets the change go, as the hint said
  await press('study-back')
  await press('pane-menu-settings-h1')
  expect(text('study-input-amplitude-value')).toBe('2')
  expect(posted).toEqual([])
})

const LABELS: PaneStudy = {
  instanceId: 'o1',
  indicatorId: 'openscript:labels',
  name: 'Labels',
  inputs: [
    { key: 'showLabels', label: 'Show labels', kind: 'boolean', value: false },
    {
      key: 'labelColor',
      label: 'Label colour',
      kind: 'color',
      value: '#2962ff',
      active: false,
      when: { key: 'showLabels', is: true },
    },
    {
      key: 'size',
      label: 'Size',
      kind: 'number',
      value: 2,
      min: 1,
      max: 5,
      active: false,
      // a setting the TV does not show decides it: the page's word stands
      when: { key: 'style', is: 'big' },
    },
  ],
}

test('a setting whose condition is false shows as disabled: dimmed, OK and Left/Right change nothing, the hint says why; turning its switch on in the draft enables it (task 9b, C7)', async () => {
  seed({ panes: { p0: pane({ id: 'p0' }), p1: { ...P1, studies: [LABELS] } } })
  await openSettings('o1')
  // what the row says is dimmed (task 10, C4: never its focus ring)
  expect(look('content-study-input-labelColor').opacity as number).toBeLessThan(1)
  expect(look('content-study-input-size').opacity as number).toBeLessThan(1)
  expect(look('content-study-input-showLabels').opacity ?? 1).toBe(1)
  await focus('study-input-labelColor')
  expect(lastHint()).toBe(HINT_COPY.inactive)
  expect(HINT_COPY.inactive).toBe('Off with these settings · Back: go back')
  await press('study-input-labelColor')
  expect(screen.queryByTestId('study-colour-Blue')).toBeNull()
  await focus('study-input-size')
  await tv('right')
  expect(text('study-input-size-value')).toBe('2')
  // Show labels on: the colour can be changed now, before Apply
  await focus('study-input-showLabels')
  await press('study-input-showLabels')
  expect(look('content-study-input-labelColor').opacity ?? 1).toBe(1)
  await focus('study-input-labelColor')
  // the switch turned: Back would let that go
  expect(lastHint()).toBe(HINT_COPY.colourChanged)
  await press('study-input-labelColor')
  expect(screen.getByTestId('study-colour-Blue')).toBeTruthy()
  await press('study-colour-Red')
  // the size still waits for a setting the TV cannot change
  expect(look('content-study-input-size').opacity as number).toBeLessThan(1)
  await press('study-apply')
  expect(posted).toEqual([
    {
      op: 'studySettings',
      pane: 'p1',
      instanceId: 'o1',
      settings: { showLabels: true, labelColor: NAMED_COLOURS[1]?.hex },
    },
  ])
})

test("a change the page refuses says so on one line, 'Could not change the interval' and the like; a pane error with no change waiting says nothing (task 9b, C5)", async () => {
  /** The page: it refuses every change, as an error of that pane. */
  const refusing = (c: GridCommand) => {
    posted.push(c)
    if (!('pane' in c) || c.pane === null) return
    const pane = c.pane
    void Promise.resolve().then(() =>
      useGridStore
        .getState()
        .fromEvent({ v: 1, kind: 'event', name: 'error', message: 'No.', pane }),
    )
  }
  controls.post.mockImplementation(refusing)
  const said = () => useGridStore.getState().said?.line ?? null
  // a pane's error that no change waits for (older history that did not load)
  useGridStore
    .getState()
    .fromEvent({ v: 1, kind: 'event', name: 'error', message: 'Could not load', pane: 'p1' })
  expect(said()).toBeNull()
  const cases: Array<[PanePanel, string, string]> = [
    ['interval', 'pane-menu-interval-1h', 'Could not change the interval'],
    ['chartType', 'pane-menu-charttype-heikin-ashi', 'Could not change the chart type'],
  ]
  for (const [start, id, line] of cases) {
    await open(start)
    await press(id)
    expect([id, said()]).toEqual([id, line])
    await cleanup()
  }
  await open('indicators')
  await press('pane-menu-add')
  await press('pane-menu-category-Momentum')
  await press('pane-menu-study-rsi')
  expect(said()).toBe('Could not change the indicators')
  await cleanup()
  await openSettings()
  await focus('study-input-amplitude')
  await tv('right')
  await press('study-apply')
  expect(said()).toBe('Could not change the HalfTrend settings')
  // none of them was the TV's change
  expect(chartSync.tvChanges).toBe(0)
})

// ── task 10: carried from task 9b's review (design 5.0) ─────────────────────────────────────

test('an option or a future never looks like another: the title keeps its strike, side and expiry whole on up to two lines (task 10, C2)', async () => {
  seed({
    panes: {
      p0: pane({ id: 'p0' }),
      p1: { ...P1, symbol: 'BANKNIFTY30DEC2656000CE', exchange: 'NFO' },
    },
  })
  await open()
  expect(text('pane-menu-symbol')).toBe('SymbolBANKNIFTY 56000 CE 30 Dec')
  expect(text('pane-menu-title')).toBe('BANKNIFTY 56000 CE 30 Dec · 15m · Line')
  expect(screen.getByTestId('pane-menu-title').props.numberOfLines).toBe(2)
})

// Task 9b, from the owner's TV (08ffe70): with NATURALGAS 325 CE 23 Dec the Symbol row's label read
// "Sym..." and its value took two lines. A row's label is never cut; its value gives way, on one
// line, its words ending in an ellipsis (the title above names the contract whole).
test('measured in Roboto, a row with a value keeps its label whole beside the longest options the app can show; the value takes one line and ends in an ellipsis (task 9b, from the owner’s TV)', async () => {
  const LONG = [
    ['MIDCPNIFTY30DEC2613250PE', 'NFO', 'MIDCPNIFTY 13250 PE 30 Dec'],
    ['NIFTYNXT5030DEC2672500CE', 'NFO', 'NIFTYNXT50 72500 CE 30 Dec'],
    ['NATURALGAS23DEC26325CE', 'MCX', 'NATURALGAS 325 CE 23 Dec'],
  ] as const
  for (const [symbol, exchange, label] of LONG) {
    await cleanup()
    seed({ panes: { p0: pane({ id: 'p0' }), p1: { ...P1, symbol, exchange } } })
    await open()
    expect(text('pane-menu-symbol-value')).toBe(label)
    const value = screen.getByTestId('pane-menu-symbol-value')
    expect([symbol, value.props.numberOfLines]).toEqual([symbol, 1])
    expect(value.props.ellipsizeMode ?? 'tail').toBe('tail')
    const words = screen.getByText(MENU_COPY.symbol)
    expect(words.props.numberOfLines).toBe(1)
    // the row's room: the panel less its padding and edge, the list's inset, the ring, the row's
    // padding and the gap between the label and the value
    const panel = look('pane-menu')
    const row = Object.assign(
      {},
      ...[screen.getByTestId('pane-menu-symbol').children[0]]
        .map((c) => (c as { props: { style?: unknown } }).props.style)
        .flat(9),
    ) as Record<string, number>
    const room =
      PANE_MENU_WIDTH -
      2 * Number(panel.padding) -
      Number(panel.borderLeftWidth ?? 0) -
      2 * ROW_INSET -
      2 * FOCUS.ringWidth -
      2 * Number(row.paddingHorizontal) -
      Number(row.gap)
    const styleOf = (n: { props: { style?: unknown } }) =>
      Object.assign({}, ...[n.props.style].flat(9)) as Record<string, unknown>
    const labelStyle = styleOf(words)
    const valueStyle = styleOf(value)
    const widths = flexRow(
      [
        {
          basis: textWidth(MENU_COPY.symbol, textSize.body),
          shrink: Number(labelStyle.flexShrink ?? (labelStyle.flex === undefined ? 0 : 1)),
          min: Number(labelStyle.minWidth ?? 0),
        },
        {
          basis: textWidth(label, textSize.body),
          shrink: Number(valueStyle.flexShrink ?? (valueStyle.flex === undefined ? 0 : 1)),
          min: Number(valueStyle.minWidth ?? 0),
        },
      ],
      room,
    )
    // the label whole; it never shrinks, so words wider than Roboto's (the TV's) cut only the value
    expect([symbol, (widths[0] ?? 0) >= textWidth(MENU_COPY.symbol, textSize.body) - 0.01]).toEqual(
      [symbol, true],
    )
    expect([symbol, Number(labelStyle.flexShrink ?? 1)]).toEqual([symbol, 0])
    expect([symbol, (widths[0] ?? 0) + (widths[1] ?? 0) <= room + 0.01]).toEqual([symbol, true])
  }
})

test('an inactive setting dims what it says, never its focus ring (task 10, C4)', async () => {
  seed({ panes: { p0: pane({ id: 'p0' }), p1: { ...P1, studies: [LABELS] } } })
  await openSettings('o1')
  // the row itself keeps full strength: the ring drawn on it is the app's large ring
  expect(look('study-input-labelColor').opacity ?? 1).toBe(1)
  expect(look('content-study-input-labelColor').opacity as number).toBeLessThan(1)
  expect(look('content-study-input-showLabels').opacity ?? 1).toBe(1)
  await focus('study-input-labelColor')
  expect(look('study-input-labelColor')).toMatchObject({ borderWidth: FOCUS.ringWidth })
  expect(look('study-input-labelColor').opacity ?? 1).toBe(1)
})

test.each(['dark', 'light'] as const)(
  'in the %s theme Black and White have an outline that reads at 3 m, in the list and on the row (task 10, C7)',
  async (scheme) => {
    usePrefs.setState({ theme: scheme })
    const { c } = buildTheme(scheme)
    try {
      await openSettings()
      const swatch = look('study-swatch-upColor')
      expect(swatch).toMatchObject({ borderWidth: 2, borderColor: c.mutedForeground })
      await press('study-input-upColor')
      for (const name of ['Black', 'White']) {
        const s = Object.assign(
          {},
          ...[screen.getByTestId(`swatch-study-colour-${name}`).props.style].flat(9),
        )
        expect([name, s.borderWidth, s.borderColor]).toEqual([name, 2, c.mutedForeground])
      }
    } finally {
      await cleanup()
      usePrefs.setState({ theme: 'dark' })
    }
  },
)

// ── long lists (task 11b, ruling M2-R23: Trend has about 41 studies, Momentum about 30) ─────────

/** A catalog like the library's: many studies in Trend and Momentum. */
function longCatalog() {
  const trend = Array.from({ length: 41 }, (_, i) => ({
    id: `t${String(i).padStart(2, '0')}`,
    name: `Trend study ${String(i).padStart(2, '0')}`,
    category: 'Trend',
  }))
  return {
    chartTypes: [{ id: 'candlestick', name: 'Candles' }],
    studies: [
      ...trend,
      { id: 'supertrend', name: 'Supertrend', category: 'Trend' },
      { id: 'rsi', name: 'RSI', category: 'Momentum' },
      { id: 'stochrsi', name: 'Stochastic RSI', category: 'Momentum' },
      { id: 'obv', name: 'OBV', category: 'Volume' },
    ],
  }
}

test('Add indicator has a Type to find field at the top, first in focus; the groups stay under it', async () => {
  await open('indicators')
  await press('pane-menu-add')
  const field = screen.getByTestId('pane-menu-find')
  expect(field.props.hasTVPreferredFocus).toBe(true)
  expect(screen.getByTestId('pane-menu-find-input').props.accessibilityLabel).toBe(MENU_COPY.find)
  expect(MENU_COPY.find).toBe('Type to find')
  expect(items('pane-menu-category-')).toEqual([
    'pane-menu-category-Trend',
    'pane-menu-category-Momentum',
    'pane-menu-category-Volume',
    'pane-menu-category-OpenScript',
  ])
  expect(screen.getByTestId('pane-menu-category-Trend').props.hasTVPreferredFocus).toBe(false)
  await focus('pane-menu-find')
  expect(lastHint()).toBe(HINT_COPY.findGroups)
  // the box has the focus and nothing types until OK: the hint says so (task 6b)
  expect(HINT_COPY.findGroups).toBe('OK: type · Down: groups')
})

test('typing finds studies by name across every group, whatever the case; Down goes into the results, OK adds one', async () => {
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'rsi')
  await flush()
  // RSI (Momentum) and Stochastic RSI, by name; the groups make way for them
  expect(items('pane-menu-study-')).toEqual(['pane-menu-study-rsi', 'pane-menu-study-stochrsi'])
  expect(items('pane-menu-category-')).toEqual([])
  expect(lastHint()).toBe(HINT_COPY.find)
  expect(HINT_COPY.find).toBe('OK: type · Down: results')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'SUPER')
  await flush()
  expect(items('pane-menu-study-')).toEqual(['pane-menu-study-supertrend'])
  await focus('pane-menu-study-supertrend')
  expect(lastHint()).toBe(HINT_COPY.submenu)
  await press('pane-menu-study-supertrend')
  expect(posted).toEqual([{ op: 'addStudy', pane: 'p1', indicatorId: 'supertrend' }])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('words that find nothing say so, and the groups come back once the field is empty', async () => {
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'zzz')
  await flush()
  expect(items('pane-menu-study-')).toEqual([])
  expect(text('pane-menu-find-none')).toBe('No indicators match zzz')
  expect(lastHint()).toBe(HINT_COPY.findEmpty)
  expect(HINT_COPY.findEmpty).toBe('OK: type · Back: go back')
  // the TV keyboard up: Down moves among its keys, and Back hides it, then goes back, so the hint
  // says so (final review (g); task 9a fix round 1); it closes: the box's hint again
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'focus')
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  expect(HINT_COPY.findTyping).toBe('Back: hide the keyboard then go back')
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'blur')
  expect(lastHint()).toBe(HINT_COPY.findEmpty)
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), '')
  await flush()
  expect(items('pane-menu-category-')).toHaveLength(4)
  // Back (once the TV keyboard has closed itself) goes back to Indicators
  expect(await pressBack()).toBe(true)
  expect(screen.getByTestId('pane-menu-add').props.hasTVPreferredFocus).toBe(true)
})

// Back hides the TV keyboard and leaves the focus in the field's TextInput (no blur on Android): the
// hint is the box's again once the app hears the keyboard go (keyboardDidHide), or, where that never
// comes, the next D-pad key or OK that reaches the app; OK there raises the keyboard again (task 9a).
test("Back that closes the TV keyboard gives Type to find the box's hint again, though the field keeps the focus: from keyboardDidHide, or from the next key", async () => {
  const keyboard = fakeKeyboard()
  /** A press of a remote key: its key down, then its key up. */
  const pressKey = async (eventType: string) => {
    await act(async () => {
      for (const action of [0, 1])
        for (const key of [...keys]) key({ eventType, eventKeyAction: action })
    })
    await flush()
  }
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await press('pane-menu-find')
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-find-input')
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  // Back: the keyboard goes, the focus stays in the field
  await act(async () => keyboard.emit('keyboardDidHide'))
  await flush()
  expect(lastHint()).toBe(HINT_COPY.findGroups)
  // OK on the field raises it again
  await pressKey('select')
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  // Back, and no keyboardDidHide: Down reaches the app, so the keyboard is down
  await tv('down')
  expect(lastHint()).toBe(HINT_COPY.findGroups)
  // OK again, then Down into the groups: the blur says it too
  await pressKey('select')
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'blur')
  await flush()
  expect(lastHint()).toBe(HINT_COPY.findGroups)
})

// The owner's TV (task 9a's device facts, build 08ffe70): its keyboard, Gboard for TV, floats over
// the app and leaves the root's insets alone, so keyboardDidShow and keyboardDidHide never come,
// and the keyboard takes the first Back. The app learns the keyboard went only at the next D-pad key
// or OK, so until then the typing hint is still up: it names both of Back's steps, which is true
// with the keyboard up and after Back has hidden it (task 9a fix round 1).
test('with no keyboardDidHide (the owner\'s TV), the hint after the Back that hid the keyboard is still true: "Back: hide the keyboard then go back", and the next Back goes back', async () => {
  fakeKeyboard()
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await press('pane-menu-find')
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-find-input')
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  expect(HINT_COPY.findTyping).toBe('Back: hide the keyboard then go back')
  // Back: the keyboard takes it and hides; the app hears nothing, and the field keeps the focus
  await flush()
  expect(lastHint()).toBe('Back: hide the keyboard then go back')
  // the next Back reaches the app and goes back, to Indicators, as the hint said
  expect(onClose).not.toHaveBeenCalled()
  expect(await pressBack()).toBe(true)
  expect(screen.getByTestId('pane-menu-add').props.hasTVPreferredFocus).toBe(true)
  expect(screen.queryByTestId('pane-menu-find')).toBeNull()
  // the hint line is one line on the 864 dp content box, at its caption size
  expect(textWidthAtMost(HINT_COPY.findTyping, textSize.caption)).toBeLessThanOrEqual(CONTENT.width)
})

test('Page Down and Page Up (the channel keys) jump a page of rows in a long list', async () => {
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  await press('pane-menu-category-Trend')
  const rows = items('pane-menu-study-')
  expect(rows).toHaveLength(42)
  expect(screen.getByTestId(rows[0] as string).props.hasTVPreferredFocus).toBe(true)
  await focus(rows[0] as string)
  await tv('channelDown')
  // the row a page on takes the focus (made again as the preferred one)
  expect(screen.getByTestId(rows[PAGE_ROWS] as string).props.hasTVPreferredFocus).toBe(true)
  await focus(rows[PAGE_ROWS] as string)
  await tv('channelDown')
  expect(screen.getByTestId(rows[2 * PAGE_ROWS] as string).props.hasTVPreferredFocus).toBe(true)
  await focus(rows[2 * PAGE_ROWS] as string)
  await tv('channelUp')
  expect(screen.getByTestId(rows[PAGE_ROWS] as string).props.hasTVPreferredFocus).toBe(true)
  // near the end, Page Down stops at the last row
  await focus(rows[40] as string)
  await tv('channelDown')
  expect(screen.getByTestId(rows[41] as string).props.hasTVPreferredFocus).toBe(true)
  await focus(rows[41] as string)
  const n = screen.getByTestId(rows[41] as string)
  await tv('channelDown')
  // already the last: nothing is made again
  expect(screen.getByTestId(rows[41] as string)).toBe(n)
  expect(posted).toEqual([])
  // Back still steps out one level, to the groups, with Trend in focus
  expect(await pressBack()).toBe(true)
  expect(screen.getByTestId('pane-menu-category-Trend').props.hasTVPreferredFocus).toBe(true)
})

// ── Type to find keeps the focus (task 11b fix round 1, finding 2; design 5.0 item 3) ───────────

/** The rows of `ids` made as the preferred one: each would take the focus as it is made. */
const preferredOf = (ids: string[]) =>
  ids.filter((id) => screen.getByTestId(id).props.hasTVPreferredFocus === true)

test('a group the panel gave the focus back to never takes it from Type to find: Back from Trend, Up to the field, a typo cleared', async () => {
  await open('indicators')
  await press('pane-menu-add')
  await press('pane-menu-category-Trend')
  expect(await pressBack()).toBe(true)
  // back on Add indicator, Trend has the focus again
  expect(screen.getByTestId('pane-menu-category-Trend').props.hasTVPreferredFocus).toBe(true)
  await focus('pane-menu-category-Trend')
  // Up to the field: words that find nothing, then the field cleared to see the groups again
  await focus('pane-menu-find')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'zzz')
  await flush()
  expect(items('pane-menu-category-')).toEqual([])
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), '')
  await flush()
  // the groups are made again, none of them as the preferred one: the focus stays in the field
  const groups = items('pane-menu-category-')
  expect(groups).toHaveLength(4)
  expect(preferredOf(groups)).toEqual([])
  expect(lastHint()).toBe(HINT_COPY.findGroups)
})

test('the row Page Down went to never takes the focus from Type to find as the words change', async () => {
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'trend')
  await flush()
  // the 41 Trend studies and Supertrend
  const rows = items('pane-menu-study-')
  expect(rows).toHaveLength(42)
  await focus(rows[0] as string)
  await tv('channelDown')
  const target = rows[PAGE_ROWS] as string
  expect(screen.getByTestId(target).props.hasTVPreferredFocus).toBe(true)
  await focus(target)
  // Up to the field: a typo takes every result away, and fixing it brings them back
  await focus('pane-menu-find')
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'trendz')
  await flush()
  expect(items('pane-menu-study-')).toEqual([])
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'trend')
  await flush()
  expect(items('pane-menu-study-')).toEqual(rows)
  expect(preferredOf(rows)).toEqual([])
  // words that drop the row and keep others: none made while the field has the focus is preferred
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'super')
  await flush()
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), 'trend s')
  await flush()
  const again = items('pane-menu-study-')
  expect(again).toContain(target)
  expect(preferredOf(again)).toEqual([])
})

// ── Add indicator opens with the focus in Type to find (task 11c; ruling M2-R23, design 5.0 item 3) ─
// On the owner's TV (215d7b6) Add indicator opened with the focus on the top bar's symbol, out of
// the menu. A new panel takes the focused row away: react-native-tvos 0.88.1
// (ReactViewGroup.recoverFocus) parks the focus on the trap until a view of the new panel made as
// the preferred one takes it as it is put on screen. It applies hasTVPreferredFocus only to a View
// (ReactViewManager.setTVPreferredFocus); ReactTextInputManager has no such prop, so the field, a
// TextInput marked preferred, took nothing. The library then looks for a first focusable only
// under the view the row was taken from (the old list, emptied by the same change), finds none,
// lets the trap go, and Android gives the focus to the first focusable on screen: the top bar.

/** The views made as the preferred one that Android TV gives the focus to: Views, by testID. */
const takesFocus = () =>
  screen
    .queryAllByTestId(/./)
    .filter((n) => n.type === 'View' && n.props.hasTVPreferredFocus === true)
    .map((n) => String(n.props.testID))
/** The nearest native view above a view (components in between are not views). */
const hostAbove = (el: ReturnType<typeof screen.getByTestId>) => {
  let p = el.parent
  while (p !== null && typeof p.type !== 'string') p = p.parent
  return p
}
/** What the remote types into Type to find (once OK gave the focus to its TextInput). */
const type = async (words: string) => {
  await fireEvent.changeText(screen.getByTestId('pane-menu-find-input'), words)
  await flush()
}
// The mocked TextInput's focus is one jest.fn for the whole file: a case counts its own calls only.
const keyboardFocus = () =>
  jest.spyOn(TextInput.prototype as unknown as { focus: () => void }, 'focus').mockClear()

test('Add indicator opens with the focus in Type to find: its box, a View, is the one view made as the preferred one, and no row is (task 11c)', async () => {
  const keyboard = keyboardFocus()
  await open('indicators')
  await press('pane-menu-add')
  expect(takesFocus()).toEqual(['pane-menu-find'])
  expect(preferredOf(items('pane-menu-category-'))).toEqual([])
  // the TextInput is inside the box: the D-pad stops at the box
  const input = screen.getByTestId('pane-menu-find-input')
  expect(input.type).toBe('TextInput')
  expect(hostAbove(input)?.props.testID).toBe('pane-menu-find')
  // the focus arriving opens no keyboard; the hint is the field's
  await focus('pane-menu-find')
  expect(keyboard).not.toHaveBeenCalled()
  expect(lastHint()).toBe(HINT_COPY.findGroups)
  // Down: the first group, and its hint
  await focus('pane-menu-category-Trend')
  expect(lastHint()).toBe(HINT_COPY.submenu)
  // Up from it: the field again
  await focus('pane-menu-find')
  expect(lastHint()).toBe(HINT_COPY.findGroups)
  expect(keyboard).not.toHaveBeenCalled()
})

test('OK on Type to find opens the TV keyboard: the box gives the focus to its TextInput; typing keeps the ring and makes no row preferred (task 11c)', async () => {
  const keyboard = keyboardFocus()
  const { focus: ringColour, c } = buildTheme('dark')
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  await focus('pane-menu-find')
  await press('pane-menu-find')
  expect(keyboard).toHaveBeenCalledTimes(1)
  expect((keyboard.mock.contexts[0] as { props: { testID?: string } }).props.testID).toBe(
    'pane-menu-find-input',
  )
  // OK there opens nothing else and closes nothing
  expect(onClose).not.toHaveBeenCalled()
  expect(posted).toEqual([])
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-find-input')
  expect(look('pane-menu-find').borderColor).toBe(ringColour)
  // the TV keyboard is up: Down moves among its keys, Back closes it (final review (g))
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  await type('super')
  expect(items('pane-menu-study-')).toEqual(['pane-menu-study-supertrend'])
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  // only the box, made as the preferred one as the panel opened; no row the words made
  expect(takesFocus()).toEqual(['pane-menu-find'])
  await type('trend')
  expect(preferredOf(items('pane-menu-study-'))).toEqual([])
  // Down into the results: the ring goes from the field
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'blur')
  await focus('pane-menu-study-supertrend')
  // at rest (task 6b): the ring's place clear, and the thin edge in the outline token inside it,
  // 3:1 against the card and against the focus ring
  expect(look('pane-menu-find').borderColor).toBe('transparent')
  expect(look('pane-menu-find-edge')).toMatchObject({ borderWidth: 1, borderColor: outline.dark })
  expect(outline.dark).toBe(c.ring)
  expect(lastHint()).toBe(HINT_COPY.submenu)
})

test('back on Add indicator from a group, that group takes the focus again, not Type to find; so does the row Page Down went to (task 11c, with task 11b)', async () => {
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  expect(takesFocus()).toEqual(['pane-menu-find'])
  await focus('pane-menu-category-Trend')
  await press('pane-menu-category-Trend')
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-category-Trend'])
  // Up to the field, OK, words: nothing preferred is made while the field has the focus
  await focus('pane-menu-find')
  await press('pane-menu-find')
  await focus('pane-menu-find-input')
  await type('trend')
  const rows = items('pane-menu-study-')
  expect(rows).toHaveLength(42)
  expect(takesFocus()).toEqual([])
  // Down, Page Down: the row a page on takes the focus, never the field
  await focus(rows[0] as string)
  await tv('channelDown')
  expect(takesFocus()).toEqual([rows[PAGE_ROWS]])
  expect(screen.getByTestId('pane-menu-find-input').props.value).toBe('trend')
})

test('every panel of the menu makes exactly one view, a View, the preferred one: the view that takes the focus as the panel changes (task 11c)', async () => {
  await open()
  expect(takesFocus()).toEqual(['pane-menu-symbol'])
  await press('pane-menu-interval')
  expect(takesFocus()).toEqual(['pane-menu-interval-15m'])
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-interval'])
  await press('pane-menu-charttype')
  expect(takesFocus()).toEqual(['pane-menu-charttype-line'])
  expect(await pressBack()).toBe(true)
  await press('pane-menu-indicators')
  expect(takesFocus()).toEqual(['pane-menu-add'])
  await press('pane-menu-add')
  expect(takesFocus()).toEqual(['pane-menu-find'])
  await press('pane-menu-category-Trend')
  expect(takesFocus()).toEqual(['pane-menu-study-halftrend'])
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-category-Trend'])
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-add'])
  await press('pane-menu-remove')
  expect(takesFocus()).toEqual(['pane-menu-remove-j1'])
  expect(await pressBack()).toBe(true)
  await press('pane-menu-settings')
  expect(takesFocus()).toEqual(['pane-menu-settings-j1'])
  await press('pane-menu-settings-h1')
  expect(takesFocus()).toEqual(['study-input-amplitude'])
  await press('study-input-upColor')
  expect(takesFocus()).toEqual(['study-colour-Blue'])
  // the trap stays a plain trap with autoFocus: no destinations anywhere
  expect(screen.getByTestId('pane-menu-trap').props.testOnlyDestinations).toBeUndefined()
})

// ── Done on the TV keyboard keeps the focus in the menu (task 11c fix round 1, findings 2 and 3) ──
// A single-line field blurs as it submits (blurAndSubmit): ReactTextInputManager's editor action
// calls clearFocusAndMaybeRefocus, and Android's View.clearFocus gives the focus to the first
// focusable on screen, the top bar's symbol, while the menu is open. The screen ignores that report,
// so the hint would stay the field's with the focus out of the menu. Type to find's box is made
// again as the preferred view instead, and takes the focus back; the TV keyboard has closed.

test("Done on the TV keyboard closes it and gives the focus back to Type to find: its box is made again as the one preferred view, no row is, and the hint stays the field's (task 11c fix round 1)", async () => {
  const { focus: ringColour } = buildTheme('dark')
  seed({ catalog: longCatalog() })
  await open('indicators')
  await press('pane-menu-add')
  // back from a group: that group takes the focus, so the box is not made as the preferred view
  await focus('pane-menu-category-Trend')
  await press('pane-menu-category-Trend')
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-category-Trend'])
  // Up to the field, OK, words
  await focus('pane-menu-find')
  await press('pane-menu-find')
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-find-input')
  await type('super')
  expect(items('pane-menu-study-')).toEqual(['pane-menu-study-supertrend'])
  expect(lastHint()).toBe(HINT_COPY.findTyping)
  // Done: the field blurs as it submits (the TV keyboard closes) ...
  expect(screen.getByTestId('pane-menu-find-input').props.submitBehavior).toBe('blurAndSubmit')
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'submitEditing')
  await flush()
  // ... and the box, made again as the preferred view, takes the focus back; no row does
  expect(takesFocus()).toEqual(['pane-menu-find'])
  expect(lastHint()).toBe(HINT_COPY.find)
  expect(onClose).not.toHaveBeenCalled()
  expect(posted).toEqual([])
  expect(screen.getByTestId('pane-menu-find-input').props.value).toBe('super')
  await focus('pane-menu-find')
  expect(look('pane-menu-find').borderColor).toBe(ringColour)
  expect(lastHint()).toBe(HINT_COPY.find)
  // Down to the result: the box's ring goes with the focus (none left behind), the row's hint
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-study-supertrend')
  expect(look('pane-menu-find').borderColor).not.toBe(ringColour)
  expect(lastHint()).toBe(HINT_COPY.submenu)
  // Back: Indicators, with Add indicator focused (11b's step back)
  expect(await pressBack()).toBe(true)
  expect(takesFocus()).toEqual(['pane-menu-add'])
})

test('Done as Add indicator first opened: the box is made again (a new view, as its flag is already true), the only preferred one (task 11c fix round 1)', async () => {
  await open('indicators')
  await press('pane-menu-add')
  const box = screen.getByTestId('pane-menu-find')
  expect(takesFocus()).toEqual(['pane-menu-find'])
  await focus('pane-menu-find')
  await press('pane-menu-find')
  await fireEvent(screen.getByTestId('pane-menu-find'), 'blur')
  await focus('pane-menu-find-input')
  await type('rsi')
  await fireEvent(screen.getByTestId('pane-menu-find-input'), 'submitEditing')
  await flush()
  expect(screen.getByTestId('pane-menu-find')).not.toBe(box)
  expect(takesFocus()).toEqual(['pane-menu-find'])
  expect(preferredOf(items('pane-menu-study-'))).toEqual([])
  expect(lastHint()).toBe(HINT_COPY.find)
})

test("Type to find's box grows on focus as the rows do, and its row insets it by at least what 1.05 adds, so the ring is never cut (task 11c fix round 1, finding 1)", async () => {
  await open('indicators')
  await press('pane-menu-add')
  const row = Object.assign(
    {},
    ...[screen.getByTestId('pane-menu-find-row').props.style].flat(9),
  ) as Record<string, number>
  const inset = row.paddingHorizontal ?? 0
  const width = PANE_MENU_WIDTH - 2 * spacing.md - 2 * inset
  expect(inset).toBeGreaterThanOrEqual((width * (FOCUS.scale - 1)) / 2)
  expect(inset).toBe(ROW_INSET)
})
