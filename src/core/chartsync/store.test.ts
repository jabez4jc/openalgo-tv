// The local copy (chart sync design 7.2, 7.4): the document file, its record, the origin it was
// fetched from, and what sign-out deletes. OpenAlgo TV: no copy from before sync.
import { profileStorage } from '~/core/config/storage'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type ChartSyncRecord, createChartSyncStore, freshRecord } from './store'
import { testFiles } from './testFiles'

const PID = 'p0123456789ab'
const ORIGIN = 'https://algo.example.com'
const DOC = { format: 'openalgo.chart-setup', version: 1, revision: 3 }

function setup() {
  const kv = memoryKV()
  const storage = profileStorage(kv, PID)
  const files = testFiles()
  const store = createChartSyncStore({ storage, files, pid: PID })
  return { kv, storage, files, store }
}

const copied = (r: ChartSyncRecord): ChartSyncRecord => ({
  ...r,
  etag: '"cs1-1"',
  storeId: '7f3a9c01b2d4e6f8',
  revision: 3,
  savedAt: '2026-11-28T11:12:40Z',
  fetchedAt: 1000,
})

test('a profile that never synced has the fresh record: epoch 0, no copy, nothing applied', async () => {
  const { store, kv } = setup()
  expect(await store.load(ORIGIN)).toEqual(freshRecord(ORIGIN))
  expect(freshRecord(ORIGIN)).toMatchObject({ epoch: 0, etag: null, applied: null, revision: null })
  // loading stores nothing
  expect(kv.data.size).toBe(0)
})

test('the document is a file per profile, written before its record', async () => {
  const { store, files, kv } = setup()
  const order: string[] = []
  const write = files.write
  files.write = async (root, path, text) => {
    order.push(`file ${root}/${path}`)
    return write(root, path, text)
  }
  const set = kv.set
  kv.set = async (k, v) => {
    order.push(`record ${k}`)
    return set(k, v)
  }
  const r = copied(await store.load(ORIGIN))
  await store.writeCopy(JSON.stringify(DOC), r)
  expect(order).toEqual([
    `file document/chart-sync/${PID}/state.json`,
    `record oa.${PID}.chartSync`,
  ])
  expect(await store.readCopy()).toEqual(DOC)
  expect(await store.load(ORIGIN)).toEqual(r)
})

test('a failed file write leaves the record as it was', async () => {
  const { store, files } = setup()
  const before = await store.load(ORIGIN)
  await store.save({ ...before, epoch: 4 })
  files.write = async () => {
    throw new Error('disk full')
  }
  await expect(store.writeCopy(JSON.stringify(DOC), copied(before))).rejects.toThrow('disk full')
  expect(await store.load(ORIGIN)).toMatchObject({ epoch: 4, etag: null })
})

test("a record of another origin (a server move) is discarded with the profile's files", async () => {
  const { store, files, kv } = setup()
  const r = copied(await store.load(ORIGIN))
  await store.writeCopy(JSON.stringify(DOC), { ...r, epoch: 7 })
  await files.write('cache', `chart-sync/${PID}/modules/${'a'.repeat(64)}`, 'x')
  const moved = await store.load('https://other.example.com')
  expect(moved).toEqual(freshRecord('https://other.example.com'))
  expect([...files.data.keys()]).toEqual([])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
  expect(await store.readCopy()).toBeNull()
})

// Final review (task 10 carry): the profile is reused by the next sign-in to the same server, and
// a sign-out the server started left the copy behind; the next sign-in, another account perhaps,
// was shown that sign-in's web setup until its own fetch. A copy names the sign-in it was fetched
// under, and one made under another is discarded with the files, as for a server move.
test("a record made under another sign-in (the profile's signedInAt) is discarded with the profile's files (final review)", async () => {
  const { store, files, kv } = setup()
  const r = copied(await store.load(ORIGIN, 1_000))
  expect(r.signIn).toBe(1_000)
  await store.writeCopy(JSON.stringify(DOC), { ...r, epoch: 4 })
  await files.write('cache', `chart-sync/${PID}/modules/${'a'.repeat(64)}`, 'x')
  // the same sign-in: as it was
  expect(await store.load(ORIGIN, 1_000)).toEqual({ ...r, epoch: 4 })
  // signed in again
  expect(await store.load(ORIGIN, 2_000)).toEqual(freshRecord(ORIGIN, 2_000))
  expect([...files.data.keys()]).toEqual([])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
  expect(await store.readCopy()).toBeNull()
})

test('a record from before records named their sign-in is kept, and names the sign-in from then on', async () => {
  const { store, kv } = setup()
  const { signIn: _none, ...old } = { ...copied(freshRecord(ORIGIN)), epoch: 2 }
  kv.data.set(`oa.${PID}.chartSync`, JSON.stringify(old))
  expect(await store.load(ORIGIN, 1_000)).toEqual({ ...old, signIn: 1_000 })
})

test('a record an earlier build wrote with the gone API key offer field loads as it was, the field dropped', async () => {
  const { store, kv } = setup()
  const r = { ...copied(await store.load(ORIGIN)), epoch: 5 }
  kv.data.set(`oa.${PID}.chartSync`, JSON.stringify({ ...r, offerDismissedAt: 1234 }))
  const loaded = await store.load(ORIGIN)
  expect(loaded).toEqual(r)
  expect(loaded).not.toHaveProperty('offerDismissedAt')
  // the next save writes the record without it
  await store.save(loaded)
  expect(JSON.parse(kv.data.get(`oa.${PID}.chartSync`) ?? '{}')).not.toHaveProperty(
    'offerDismissedAt',
  )
})

test('an unreadable record or document counts as none', async () => {
  const { store, kv, files } = setup()
  kv.data.set(`oa.${PID}.chartSync`, '{"v":1,"epoch":"x"}')
  expect(await store.load(ORIGIN)).toEqual(freshRecord(ORIGIN))
  await files.write('document', `chart-sync/${PID}/state.json`, '{not json')
  expect(await store.readCopy()).toBeNull()
})

test('forget deletes both folders and the record, and only this profile', async () => {
  const { store, files, kv } = setup()
  await store.writeCopy(JSON.stringify(DOC), copied(await store.load(ORIGIN)))
  await files.write('cache', `chart-sync/${PID}/modules/${'b'.repeat(64)}`, 'x')
  await files.write('cache', 'chart-sync/pother/modules/x', 'y')
  await files.write('document', 'chart-sync/pother/state.json', '{}')
  await store.forget()
  expect([...files.data.keys()].sort()).toEqual([
    'cache/chart-sync/pother/modules/x',
    'document/chart-sync/pother/state.json',
  ])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
})

test('the module folder is under the cache root, per profile', () => {
  const { store } = setup()
  expect(store.modulesDir).toBe(`chart-sync/${PID}/modules`)
})
