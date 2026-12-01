// The TV's desk (task 10; rulings M2-R12, M2-R13): what the TV changed on the grid, kept for the
// signed-in profile across app opens, and in memory for a page built again in the same epoch (a
// renderer the OS killed). Chart setup only: no token, no server address.
import { profileStorage } from '~/core/config/storage'
import { MAX_SNAPSHOT_CHARS } from '~/dom/bridge/protocol'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  createTvDesk,
  type DeskEntry,
  deleteTvDesk,
  readTvDesk,
  saveTvDesk,
  TV_DESK_NAME,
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
