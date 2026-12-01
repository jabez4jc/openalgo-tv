// The Layout menu (TV design 5.3, owner 2026-11-30): the web layout or one of the TV's own, never
// more cells than the grid's cap, until the app opens again. The page is played by the test: it
// answers a setLayout with the cells the grid made.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { BackHandler } from 'react-native'
import { SearchSchema } from '~/core/http/schemas'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { CellRect, GridCommand, PaneInfo } from '~/dom/bridge/protocol'
import { type FakeChartSync, fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { type GridControls, GridControlsContext } from './controls'
import { EMPTY_GRID, useGridStore } from './gridStore'
import { LAYOUT_WAIT_MS, LayoutMenu } from './LayoutMenu'

/** Monday 2026-11-30, 11:30 IST. */
const T0 = Date.UTC(2026, 10, 30, 6, 0)

const pane = (id: string, symbol: string, exchange: string, interval = '15m'): PaneInfo => ({
  id,
  symbol,
  exchange,
  interval,
  chartType: 'candlestick',
  studies: [],
  status: 'ready',
})
const rect = (id: string, i: number): CellRect => ({
  id,
  x: (i % 2) * 480,
  y: Math.floor(i / 2) * 240,
  w: 476,
  h: 236,
})
const VIEWPORT = { w: 960, h: 480 }
/** CRUDEOIL as MCX lists it: the next two Decembers' futures and an option. */
const CRUDE_ROWS = [
  { symbol: 'CRUDEOIL17DEC27FUT', exchange: 'MCX', expiry: '17-DEC-27', instrumenttype: 'FUT' },
  { symbol: 'CRUDEOIL18DEC26FUT', exchange: 'MCX', expiry: '18-DEC-26', instrumenttype: 'FUT' },
  { symbol: 'CRUDEOIL18DEC266000CE', exchange: 'MCX', expiry: '18-DEC-26', instrumenttype: 'CE' },
]

let chartSync: FakeChartSync
let posted: GridCommand[]
let controls: GridControls & { post: jest.Mock; reload: jest.Mock; webLayout: jest.Mock }
let search: jest.Mock
let onClose: jest.Mock
let backs: Array<() => boolean | null | undefined>

/** One web pane, INFY at 15m, on screen as p0 under the web layout. */
function seed(over: Partial<ReturnType<typeof useGridStore.getState>> = {}) {
  useGridStore.setState({
    ...EMPTY_GRID,
    panes: { p0: pane('p0', 'INFY', 'NSE') },
    order: ['p0'],
    active: 'p0',
    cells: [rect('p0', 0)],
    viewport: VIEWPORT,
    web: { panes: [{ exchange: 'NSE', symbol: 'INFY' }], interval: '15m' },
    tvLayout: 'web',
    ...over,
  })
}

/** The page: a layout change answers with the cells the grid has now, a moment later. */
function page(ids: (n: number) => string[]) {
  return (c: GridCommand) => {
    posted.push(c)
    if (c.op !== 'setLayout') return
    const n = { '1x1': 1, '1x2': 2, '2x1': 2, 'left-2': 3, '2x2': 4 }[c.preset]
    void Promise.resolve().then(() =>
      useGridStore.getState().fromEvent({
        v: 1,
        kind: 'event',
        name: 'layout',
        cells: ids(n).map(rect),
        maximized: null,
        viewport: VIEWPORT,
      }),
    )
  }
}

async function open() {
  const services = { api: { call: search }, chartSync } as unknown as Services
  await render(
    <ServicesProvider value={services}>
      <GridControlsContext.Provider value={controls}>
        <LayoutMenu onClose={onClose} />
      </GridControlsContext.Provider>
    </ServicesProvider>,
  )
}
const flush = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(50)
  })
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await flush()
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  chartSync = fakeChartSync()
  posted = []
  controls = {
    post: jest.fn(page((n) => ['p0', 'p1', 'p2', 'p3'].slice(0, n))),
    reload: jest.fn(),
    redraw: jest.fn(),
    ready: true,
    markTvChange: () => chartSync.markTvChange(),
    syncNow: () => chartSync.syncNow(),
    webLayout: jest.fn(),
  }
  search = jest.fn(async () => CRUDE_ROWS)
  onClose = jest.fn()
  backs = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    const back = h as () => boolean
    backs.push(back)
    return {
      remove: () => {
        backs.splice(backs.indexOf(back), 1)
      },
    }
  })
  seed()
})
afterEach(async () => {
  await cleanup()
  useGridStore.setState({ ...EMPTY_GRID, pick: null })
  jest.restoreAllMocks()
  jest.useRealTimers()
})

test('the six choices, with the current one marked and focused', async () => {
  await open()
  const ids = ['web', '1x1', '2h', '2v', '1+2', '2x2']
  expect(ids.map((id) => screen.getByTestId(`layout-${id}`).props.hasTVPreferredFocus)).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
  ])
  expect(screen.getByTestId('layout-current-web')).toBeTruthy()
  expect(screen.queryAllByTestId(/^layout-current-/)).toHaveLength(1)
  for (const [id, label] of [
    ['web', 'Web layout'],
    ['1x1', '1 x 1'],
    ['2h', '2 side by side'],
    ['2v', '2 stacked'],
    ['1+2', '1 + 2'],
    ['2x2', '2 x 2'],
  ] as const) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    expect(screen.getByTestId(`layout-${id}`)).toHaveTextContent(new RegExp(`^${escaped}`))
  }
})

test('Select on 2 x 2 posts setLayout then fill and calls markTvChange', async () => {
  await open()
  await press('layout-2x2')
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(chartSync.tvChanges).toBe(1)
  expect(useGridStore.getState().tvLayout).toBe('2x2')
  // the front month is found once, on MCX
  expect(search).toHaveBeenCalledTimes(1)
  expect(search).toHaveBeenCalledWith(
    'search',
    { query: 'CRUDEOIL', exchange: 'MCX' },
    SearchSchema,
  )
  // p0 keeps the web's INFY; the three new cells take NIFTY, BANKNIFTY and the CRUDEOIL front
  // month, each at the web's first pane's interval
  expect(posted).toEqual([
    { op: 'setLayout', preset: '2x2' },
    {
      op: 'fill',
      cells: [
        { pane: 'p1', inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' }, interval: '15m' },
        { pane: 'p2', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '15m' },
        { pane: 'p3', inst: { exchange: 'MCX', symbol: 'CRUDEOIL18DEC26FUT' }, interval: '15m' },
      ],
    },
  ])
})

test('a search that fails fills SENSEX in the front month’s place', async () => {
  search.mockRejectedValue(new Error('offline'))
  await open()
  await press('layout-2x2')
  expect(posted.at(-1)).toEqual({
    op: 'fill',
    cells: [
      { pane: 'p1', inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' }, interval: '15m' },
      { pane: 'p2', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '15m' },
      { pane: 'p3', inst: { exchange: 'BSE_INDEX', symbol: 'SENSEX' }, interval: '15m' },
    ],
  })
})

test("the grid's own new pane ids are the ones filled, and what the kept panes show is not filled again", async () => {
  // two panes on screen, NIFTY and INFY; the grid names the panes it makes p5 and p6
  seed({
    panes: { p0: pane('p0', 'NIFTY', 'NSE_INDEX', '5m'), p1: pane('p1', 'INFY', 'NSE') },
    order: ['p0', 'p1'],
    cells: [rect('p0', 0), rect('p1', 1)],
    web: {
      panes: [
        { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
        { exchange: 'NSE', symbol: 'INFY' },
      ],
      interval: '5m',
    },
  })
  controls.post.mockImplementation(page(() => ['p0', 'p5', 'p1']))
  await open()
  await press('layout-1+2')
  expect(posted).toEqual([
    { op: 'setLayout', preset: 'left-2' },
    {
      op: 'fill',
      cells: [{ pane: 'p5', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' }],
    },
  ])
})

test('a layout with no new cells posts setLayout alone and searches nothing', async () => {
  seed({
    panes: { p0: pane('p0', 'INFY', 'NSE'), p1: pane('p1', 'NIFTY', 'NSE_INDEX') },
    order: ['p0', 'p1'],
    cells: [rect('p0', 0), rect('p1', 1)],
  })
  await open()
  await press('layout-1x1')
  expect(posted).toEqual([{ op: 'setLayout', preset: '1x1' }])
  expect(search).not.toHaveBeenCalled()
  expect(chartSync.tvChanges).toBe(1)
  expect(useGridStore.getState().tvLayout).toBe('1x1')
})

test('Web layout restores the projection', async () => {
  seed({ tvLayout: '2x2' })
  await open()
  expect(screen.getByTestId('layout-current-2x2')).toBeTruthy()
  expect(screen.getByTestId('layout-2x2').props.hasTVPreferredFocus).toBe(true)
  await press('layout-web')
  // the page is built again over the web's setup, under the same epoch, and the TV's changes and
  // its desk go (the page's webLayout, task 10): no command, no TV change
  expect(controls.webLayout).toHaveBeenCalledTimes(1)
  expect(posted).toEqual([])
  expect(chartSync.tvChanges).toBe(0)
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a pick before the chart is ready closes the menu and changes nothing', async () => {
  controls.ready = false
  seed({ tvLayout: '2x2' })
  await open()
  await press('layout-1x1')
  await press('layout-web')
  expect(onClose).toHaveBeenCalledTimes(2)
  expect(posted).toEqual([])
  expect(controls.reload).not.toHaveBeenCalled()
  expect(controls.webLayout).not.toHaveBeenCalled()
  expect(search).not.toHaveBeenCalled()
  expect(chartSync.tvChanges).toBe(0)
  expect(chartSync.tvClears).toBe(0)
  expect(useGridStore.getState().tvLayout).toBe('2x2')
})

test('the TV change waits for the page to lay the layout out', async () => {
  let answer = () => {}
  controls.post.mockImplementation((c: GridCommand) => {
    posted.push(c)
    answer = () =>
      useGridStore.getState().fromEvent({
        v: 1,
        kind: 'event',
        name: 'layout',
        cells: ['p0', 'p1'].map(rect),
        maximized: null,
        viewport: VIEWPORT,
      })
  })
  await open()
  await press('layout-2v')
  expect(posted).toEqual([{ op: 'setLayout', preset: '2x1' }])
  // not yet laid out: nothing of it counts as on screen
  expect(chartSync.tvChanges).toBe(0)
  expect(useGridStore.getState().tvLayout).toBe('web')
  await act(async () => answer())
  await flush()
  expect(chartSync.tvChanges).toBe(1)
  expect(useGridStore.getState().tvLayout).toBe('2v')
  expect(posted.at(-1)).toEqual({
    op: 'fill',
    cells: [{ pane: 'p1', inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' }, interval: '15m' }],
  })
})

test('no layout from the page within LAYOUT_WAIT_MS: no fill and no TV change; a layout after that fills nothing', async () => {
  controls.post.mockImplementation((c: GridCommand) => {
    posted.push(c)
  })
  await open()
  await press('layout-2x2')
  await act(async () => {
    await jest.advanceTimersByTimeAsync(LAYOUT_WAIT_MS)
  })
  expect(posted).toEqual([{ op: 'setLayout', preset: '2x2' }])
  expect(chartSync.tvChanges).toBe(0)
  expect(useGridStore.getState().tvLayout).toBe('web')
  // the page answers at last: too late for this pick
  await act(async () =>
    useGridStore.getState().fromEvent({
      v: 1,
      kind: 'event',
      name: 'layout',
      cells: ['p0', 'p1', 'p2', 'p3'].map(rect),
      maximized: null,
      viewport: VIEWPORT,
    }),
  )
  await flush()
  expect(posted).toEqual([{ op: 'setLayout', preset: '2x2' }])
  expect(chartSync.tvChanges).toBe(0)
})

test('the layout on screen again closes the menu and changes nothing', async () => {
  await open()
  await press('layout-web')
  expect(controls.reload).not.toHaveBeenCalled()
  expect(controls.webLayout).not.toHaveBeenCalled()
  expect(posted).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('Back closes the menu', async () => {
  await open()
  expect(backs).toHaveLength(1)
  let handled: boolean | null | undefined
  await act(async () => {
    handled = backs.at(-1)?.()
  })
  expect(handled).toBe(true)
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(posted).toEqual([])
})

test('the panes the page brought back from the ones a smaller layout hid keep what they show: only the panes it names to fill are filled, and what the others show is not filled again (task 11b)', async () => {
  // 1 x 1 over a 2 x 2 the TV had: p0 CRUDEOIL on screen, three panes kept off screen by the page
  seed({
    panes: { p0: pane('p0', 'CRUDEOIL18DEC26FUT', 'MCX') },
    order: ['p0'],
    cells: [rect('p0', 0)],
    tvLayout: '1x1',
    web: { panes: [{ exchange: 'NFO', symbol: 'NIFTY29DEC26FUT' }], interval: '15m' },
  })
  controls.post.mockImplementation((c: GridCommand) => {
    posted.push(c)
    if (c.op !== 'setLayout') return
    void Promise.resolve().then(() => {
      const store = useGridStore.getState()
      // the page brought two back (its pane events come before its layout), and names the third
      // as the one a fill is for
      store.fromEvent({
        v: 1,
        kind: 'event',
        name: 'pane',
        pane: pane('p4', 'NIFTY29DEC26FUT', 'NFO'),
      })
      store.fromEvent({ v: 1, kind: 'event', name: 'pane', pane: pane('p5', 'NIFTY', 'NSE_INDEX') })
      store.fromEvent({
        v: 1,
        kind: 'event',
        name: 'pane',
        pane: pane('p6', 'CRUDEOIL18DEC26FUT', 'MCX'),
      })
      store.fromEvent({
        v: 1,
        kind: 'event',
        name: 'layout',
        cells: ['p0', 'p4', 'p5', 'p6'].map(rect),
        maximized: null,
        viewport: VIEWPORT,
        fill: ['p6'],
      })
    })
  })
  await open()
  await press('layout-2x2')
  expect(posted).toEqual([
    { op: 'setLayout', preset: '2x2' },
    {
      op: 'fill',
      // not NIFTY FUT or NIFTY again (the panes brought back show them): BANKNIFTY
      cells: [
        { pane: 'p6', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '15m' },
      ],
    },
  ])
  expect(useGridStore.getState().tvLayout).toBe('2x2')
  expect(chartSync.tvChanges).toBe(1)
})

test('the page brought every made pane back: nothing is filled (task 11b)', async () => {
  controls.post.mockImplementation((c: GridCommand) => {
    posted.push(c)
    if (c.op !== 'setLayout') return
    void Promise.resolve().then(() =>
      useGridStore.getState().fromEvent({
        v: 1,
        kind: 'event',
        name: 'layout',
        cells: ['p0', 'p4'].map(rect),
        maximized: null,
        viewport: VIEWPORT,
        fill: [],
      }),
    )
  })
  await open()
  await press('layout-2h')
  expect(posted).toEqual([{ op: 'setLayout', preset: '1x2' }])
  expect(useGridStore.getState().tvLayout).toBe('2h')
})
