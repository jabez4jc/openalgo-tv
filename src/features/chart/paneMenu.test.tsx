// The pane menu (TV design 5.3; rulings M2-R14, M2-R16, M2-R18): OK inside a pane, or the top bar's
// value buttons, open it. Seven items, Back one step at a time, and every change of what the pane
// shows is the TV's own (markTvChange) once the page shows it. The page is played by the test: it
// answers a command with the pane as it is after it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler, TVEventHandler } from 'react-native'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { GridCommand, PaneInfo, PaneStudy } from '~/dom/bridge/protocol'
import { type FakeChartSync, fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { type GridControls, GridControlsContext } from './controls'
import { HINT_COPY, intervalName, MENU_COPY, NAMED_COLOURS } from './copy'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { PaneMenu, type PanePanel } from './PaneMenu'

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }))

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
    <ServicesProvider value={services}>
      <GridControlsContext.Provider value={controls}>
        <PaneMenu pane={id} start={start} onClose={onClose} onHint={onHint} />
      </GridControlsContext.Provider>
    </ServicesProvider>,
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
  controls = { post: jest.fn(page), reload: jest.fn(), redraw: jest.fn(), ready: true }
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
  expect(lastHint()).toBe(HINT_COPY.stepper)
  expect(HINT_COPY.stepper).toBe('Left/Right: change · OK: apply · Back: go back')
  await tv('right')
  expect(text('study-input-amplitude-value')).toBe('3')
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
  expect(lastHint()).toBe(HINT_COPY.apply)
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
  expect(lastHint()).toBe(HINT_COPY.stepper)
  expect(text('study-input-source-value')).toBe('Close')
  await tv('right')
  expect(text('study-input-source-value')).toBe('Open')
  await tv('left')
  await tv('left')
  // around the end
  expect(text('study-input-source-value')).toBe('High')
  await focus('study-input-upColor')
  expect(lastHint()).toBe(HINT_COPY.colour)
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
// with autoFocus or destinations, and only when the removed child is a plain view, not a
// ScrollView). So the trap is such a guide, and each panel is one plain view of its own, never
// flattened away, made again for each panel; the new panel's preferred row then takes the focus.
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
