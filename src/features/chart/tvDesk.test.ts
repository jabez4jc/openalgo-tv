// The TV's desk (task 10; rulings M2-R12, M2-R13): what the TV changed on the grid, kept for the
// signed-in profile across app opens, and in memory for a page built again in the same epoch (a
// renderer the OS killed). Chart setup only: no token, no server address.
import {
  type ChartSyncReport,
  type ChartSyncStatus,
  FETCH_TOTAL_MS,
  OPEN_WAIT_MS,
} from '~/core/chartsync/contract'
import { forgetDesk } from '~/core/chartsync/desk'
import { profileStorage } from '~/core/config/storage'
import { MAX_SNAPSHOT_CHARS } from '~/dom/bridge/protocol'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  asEntry,
  createTvDesk,
  type DeskEntry,
  deleteTvDesk,
  deskWithoutExpired,
  readTvDesk,
  SYNC_NOW_WAIT_MS,
  saveTvDesk,
  syncNowFromWeb,
  TV_DESK_NAME,
  useDeskResets,
} from './tvDesk'

const PID = 'p0123456789ab'
const SIGN_IN = Date.UTC(2026, 11, 1, 3, 0)
const BASE = { revision: 42, storeId: 'store-1', at: Date.UTC(2026, 11, 1, 3, 30) }
const WORKSPACE = {
  layout: { rows: 1, columns: 1, slots: [{ paneId: 'p0', row: 0, column: 0 }] },
  panes: [{ id: 'p0', symbol: 'INFY', exchange: 'NSE', interval: '15m' }],
  activePaneId: 'p0',
  sync: {},
}
const ENTRY: DeskEntry = { base: BASE, workspace: WORKSPACE, layout: '1x1' }

beforeEach(() => keepExpectedLogs())
afterEach(() => jest.restoreAllMocks())

describe('in memory (createTvDesk)', () => {
  test('keep(3, A): take(3) is A; take(4) is null and A is gone', () => {
    const desk = createTvDesk()
    const A = { workspace: 'A' }
    expect(desk.take(3)).toBeNull()
    desk.keep(3, A)
    expect(desk.take(3)).toBe(A)
    // a page built again in the same epoch takes it again
    expect(desk.take(3)).toBe(A)
    expect(desk.take(4)).toBeNull()
    expect(desk.take(3)).toBeNull()
  })

  test('it holds only the latest epoch, and drop() lets it go', () => {
    const desk = createTvDesk()
    desk.keep(3, 'A')
    desk.keep(4, 'B')
    expect(desk.take(3)).toBeNull()
    desk.keep(4, 'C')
    expect(desk.take(4)).toBe('C')
    desk.drop()
    expect(desk.take(4)).toBeNull()
  })
})

describe('on the TV (the profile storage)', () => {
  test('kept for the sign-in it was made under, under its own name; another sign-in finds none and it is deleted', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
    expect(await saveTvDesk(storage, SIGN_IN, ENTRY)).toBe(true)
    expect(TV_DESK_NAME).toBe('chartTvDesk')
    const stored = JSON.parse(kv.data.get(`oa.${PID}.chartTvDesk`) ?? 'null')
    expect(stored).toEqual({ v: 1, signIn: SIGN_IN, ...ENTRY })
    // chart setup only: no server address, no token-shaped text
    expect(JSON.stringify(stored)).not.toMatch(/https?:|Bearer|oadr_|[0-9a-f]{64}/)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
    // a profile signed in again (another account, or another server under the same profile)
    expect(await readTvDesk(storage, SIGN_IN + 1)).toBeNull()
    expect(kv.data.has(`oa.${PID}.chartTvDesk`)).toBe(false)
  })

  test('a desk over the cap keeps the previous one', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    await saveTvDesk(storage, SIGN_IN, ENTRY)
    const big = { ...WORKSPACE, note: 'x'.repeat(MAX_SNAPSHOT_CHARS) }
    const refused = expectLog('warn', /\[chart\] the TV's chart is larger than .* kept as it was/)
    expect(await saveTvDesk(storage, SIGN_IN, { ...ENTRY, workspace: big, layout: '2x2' })).toBe(
      false,
    )
    expect(refused).toHaveLength(1)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
  })

  test('the panes a smaller layout hid are kept with the desk, and count toward its cap (task 11b)', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    const hidden = [{ id: 'p1', symbol: 'GOLD05FEB27FUT', exchange: 'MCX', interval: '15m' }]
    const entry: DeskEntry = { ...ENTRY, hidden }
    expect(await saveTvDesk(storage, SIGN_IN, entry)).toBe(true)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(entry)
    // the page's in-memory copy reads them too
    expect(asEntry(entry)).toEqual(entry)
    // a desk without any reads as before: no `hidden`
    await saveTvDesk(storage, SIGN_IN, ENTRY)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
    // the workspace and the hidden panes together are at most MAX_SNAPSHOT_CHARS
    const refused = expectLog('warn', /\[chart\] the TV's chart is larger than .* kept as it was/)
    const half = 'x'.repeat(MAX_SNAPSHOT_CHARS / 2 + 1)
    expect(
      await saveTvDesk(storage, SIGN_IN, {
        ...ENTRY,
        workspace: { ...WORKSPACE, note: half },
        hidden: [{ ...hidden[0], note: half }],
      }),
    ).toBe(false)
    expect(refused).toHaveLength(1)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
  })

  test('deleteTvDesk removes it; a record this build cannot read is none', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    await saveTvDesk(storage, SIGN_IN, ENTRY)
    await deleteTvDesk(storage)
    expect(kv.data.has(`oa.${PID}.chartTvDesk`)).toBe(false)
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
    kv.data.set(`oa.${PID}.chartTvDesk`, JSON.stringify({ v: 1, signIn: SIGN_IN, layout: '9x9' }))
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
  })

  test('reads, writes and deletes land in the order they were asked for', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    const saved = saveTvDesk(storage, SIGN_IN, ENTRY)
    const gone = deleteTvDesk(storage)
    const read = readTvDesk(storage, SIGN_IN)
    await Promise.all([saved, gone])
    expect(await read).toBeNull()
  })

  // Final review (task 10 carry): sign-out deleted the desk outside the desk's own order, and the
  // chart, still mounted under Settings, kept it again 2 s after its last change, so the last
  // account's chart setup stayed on a shared TV. The end of a sign-in (chart sync's forget, which
  // calls forgetDesk on the services' storage) lands after any save already asked for, and nothing
  // keeps the desk again on that storage, not even a save asked for just before it.
  test("the end of the sign-in deletes the desk in its order, and neither a save on its way nor the chart's later snapshot keeps it (final review)", async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    expect(await saveTvDesk(storage, SIGN_IN, ENTRY)).toBe(true)
    const onItsWay = saveTvDesk(storage, SIGN_IN, ENTRY)
    const gone = forgetDesk(storage)
    expect(await onItsWay).toBe(false)
    await gone
    expect(kv.data.has(`oa.${PID}.chartTvDesk`)).toBe(false)
    expect(await saveTvDesk(storage, SIGN_IN, ENTRY)).toBe(false)
    expect(kv.data.has(`oa.${PID}.chartTvDesk`)).toBe(false)
    // the next sign-in's services have a storage of their own
    const next = profileStorage(kv, PID)
    expect(await saveTvDesk(next, SIGN_IN + 1, ENTRY)).toBe(true)
  })

  test('a store that fails costs only the desk: a read is none, a write says so', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    jest.spyOn(kv, 'get').mockRejectedValueOnce(new Error('disk'))
    const unread = expectLog('warn', /\[chart\] the TV's chart could not be read/)
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
    expect(unread).toHaveLength(1)
    jest.spyOn(kv, 'set').mockRejectedValueOnce(new Error('disk'))
    const unkept = expectLog('warn', /\[chart\] the TV's chart could not be kept/)
    expect(await saveTvDesk(storage, SIGN_IN, ENTRY)).toBe(false)
    expect(unkept).toHaveLength(1)
  })
})

describe('an expired future the desk keeps (contributor, 10 Dec: "swap expired futures for the index")', () => {
  const future = (id: string, symbol: string) => ({
    id,
    symbol,
    exchange: 'NFO',
    interval: '5m',
    variant: { session: 'regular' },
    chart: { version: 1, drawings: { drawings: [{ id: 'd1' }] } },
  })
  const desk: DeskEntry = {
    base: BASE,
    workspace: { ...WORKSPACE, panes: [future('p0', 'NIFTY27OCT26FUT'), ...WORKSPACE.panes] },
    layout: '2h',
    hidden: [future('p2', 'BANKNIFTY29DEC26FUT'), future('p3', 'BANKNIFTY24NOV26FUT')],
  }
  const DEC_10 = Date.UTC(2026, 11, 10, 3, 30) // 09:00 IST

  test('shows the index in its place, with neither the variant nor the drawings of the future', () => {
    const out = deskWithoutExpired(desk, DEC_10)
    expect(out.workspace.panes).toEqual([
      { id: 'p0', symbol: 'NIFTY', exchange: 'NSE_INDEX', interval: '5m', chart: { version: 1 } },
      ...WORKSPACE.panes,
    ])
    // the panes kept off screen too: December's future has not expired, November's has
    expect(out.hidden).toEqual([
      future('p2', 'BANKNIFTY29DEC26FUT'),
      {
        id: 'p3',
        symbol: 'BANKNIFTY',
        exchange: 'NSE_INDEX',
        interval: '5m',
        chart: { version: 1 },
      },
    ])
    expect(out).toMatchObject({ base: BASE, layout: '2h' })
  })

  test('a desk with nothing expired is the same desk', () => {
    expect(deskWithoutExpired(ENTRY, DEC_10)).toEqual(ENTRY)
  })
})

describe('Sync now (syncNowFromWeb; task 10 fix round 1, finding 2)', () => {
  const NO_REPORT: ChartSyncReport = {
    drawingsLeftOnWeb: 0,
    skippedModules: [],
    panesOnWeb: 0,
    panesShown: 0,
  }
  /** A desk on the TV, and chart sync as the test drives it: its Sync now ends when it says. */
  async function deskAnd(status: ChartSyncStatus, report: ChartSyncReport = NO_REPORT) {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    await saveTvDesk(storage, SIGN_IN, ENTRY)
    const sync = fakeChartSync({ epoch: 4, status, report })
    const run = { end: () => {} }
    sync.syncNow = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          run.end = resolve
        }),
    )
    return { storage, sync, run }
  }

  test("an apply (the epoch moves) lets the desk go then, before the page built for it reads it; until then it stays, and the new page's change is not taken at the end", async () => {
    const { storage, sync, run } = await deskAnd({ kind: 'synced', asOf: null })
    const n = useDeskResets.getState().started + 1
    const done = syncNowFromWeb(sync, storage)
    expect(sync.syncNow).toHaveBeenCalledTimes(1)
    expect(sync.tvClears).toBe(1)
    expect(useDeskResets.getState()).toMatchObject({ started: n, from: 4 })
    // chart sync is still reading: nothing is let go yet
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
    sync.set({ epoch: 5 })
    // the page built for epoch 5 reads after the delete
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
    // a change made on that page while the read is still out is the TV's new desk
    const next: DeskEntry = { ...ENTRY, layout: '2x2' }
    await saveTvDesk(storage, SIGN_IN, next)
    run.end()
    await done
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(next)
    expect(useDeskResets.getState()).toMatchObject({ started: n, settled: n, kept: false })
  })

  test('no apply, but the web setup with its charts is on the TV (Sync now joined an open that had applied it): the desk goes and the page is built again over it', async () => {
    const report = { ...NO_REPORT, panesOnWeb: 2, panesShown: 2 }
    const { storage, sync, run } = await deskAnd({ kind: 'changed' }, report)
    const done = syncNowFromWeb(sync, storage)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
    sync.set({ status: { kind: 'synced', asOf: null } })
    run.end()
    await done
    expect(await readTvDesk(storage, SIGN_IN)).toBeNull()
    const n = useDeskResets.getState().started
    expect(useDeskResets.getState()).toMatchObject({ settled: n, kept: false })
  })

  test.each<[string, ChartSyncStatus]>([
    ['chart sync is off (an older server, or one it is gone from)', { kind: 'off' }],
    ['a device without Charts', { kind: 'no_scope', message: null }],
    ['an app too old for the web setup', { kind: 'update_app' }],
    ['OpenAlgo not reached and no copy on the TV', { kind: 'waiting', failed: true }],
    ['nothing saved on the web (revision 0 has no charts)', { kind: 'empty' }],
    ['synced, but no web charts on the TV (its copy was lost)', { kind: 'synced', asOf: 1 }],
  ])(
    'no web setup to build the chart from (%s): the desk stays, and the reset settles as kept',
    async (_, status) => {
      const { storage, sync, run } = await deskAnd(status)
      const done = syncNowFromWeb(sync, storage)
      run.end()
      await done
      expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
      const n = useDeskResets.getState().started
      expect(useDeskResets.getState()).toMatchObject({ settled: n, kept: true })
    },
  )

  test('without chart sync, Sync now changes nothing', async () => {
    const kv = memoryKV()
    const storage = profileStorage(kv, PID)
    await saveTvDesk(storage, SIGN_IN, ENTRY)
    const before = useDeskResets.getState()
    await syncNowFromWeb(null, storage)
    expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
    expect(useDeskResets.getState()).toEqual(before)
  })

  test('a Sync now chart sync cannot finish (it cannot send) ends after SYNC_NOW_WAIT_MS with what the TV has', async () => {
    jest.useFakeTimers()
    try {
      const { storage, sync } = await deskAnd({ kind: 'waiting', failed: true })
      let over = false
      void syncNowFromWeb(sync, storage).then(() => {
        over = true
      })
      // an open waits OPEN_WAIT_MS for its read, and a read lasts at most FETCH_TOTAL_MS
      expect(SYNC_NOW_WAIT_MS).toBe(OPEN_WAIT_MS + FETCH_TOTAL_MS)
      await jest.advanceTimersByTimeAsync(SYNC_NOW_WAIT_MS - 1)
      expect(over).toBe(false)
      await jest.advanceTimersByTimeAsync(1)
      expect(over).toBe(true)
      expect(await readTvDesk(storage, SIGN_IN)).toEqual(ENTRY)
      const n = useDeskResets.getState().started
      expect(useDeskResets.getState()).toMatchObject({ settled: n, kept: true })
    } finally {
      jest.useRealTimers()
    }
  })
})
