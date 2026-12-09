// Chart sync's files on web, kept in a store that outlives the app (IndexedDB on Tizen): what one app
// open writes, the next reads, as Android's files are. A store that refuses leaves memory alone.
import { createHash } from 'node:crypto'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { storedChartSyncFiles, type TextStore } from './storedFiles'

const sha256 = async (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

/** A store as IndexedDB keeps one: entries outlive an app open; `refuse` makes a put fail. */
function fakeStore(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed))
  const store = {
    data,
    refuse: false,
    all: async () => [...data],
    put: async (key: string, text: string) => {
      if (store.refuse) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
      data.set(key, text)
    },
    del: async (keys: readonly string[]) => {
      for (const k of keys) data.delete(k)
    },
  }
  return store satisfies TextStore
}

/** An app open over `store`. */
const open = (store: TextStore | null | Promise<TextStore | null>) =>
  storedChartSyncFiles(Promise.resolve(store), sha256)

beforeEach(() => keepExpectedLogs())
afterEach(() => jest.restoreAllMocks())

test('what one app open writes, the next reads and lists', async () => {
  const store = fakeStore()
  const first = open(store)
  await first.write('document', 'p-1/state.json', '{"a":1}')
  await first.write('cache', 'p-1/modules/abc', 'module abc')
  await first.write('cache', 'p-1/modules/def', 'module def')
  await first.write('document', 'p-1/state.json', '{"a":2}')

  const next = open(store)
  expect(await next.read('document', 'p-1/state.json')).toBe('{"a":2}')
  expect(await next.read('cache', 'p-1/modules/abc')).toBe('module abc')
  expect(await next.list('cache', 'p-1/modules')).toEqual(['abc', 'def'])
  // the two roots stay apart
  expect(await next.read('cache', 'p-1/state.json')).toBeNull()
  expect(await next.sha256('abc')).toBe(await sha256('abc'))
})

test('a folder removed leaves the store with everything in it', async () => {
  const store = fakeStore()
  const first = open(store)
  await first.write('cache', 'p-1/modules/abc', 'abc')
  await first.write('cache', 'p-1/modules/def', 'def')
  await first.write('cache', 'p-2/modules/abc', 'other profile')
  await first.remove('cache', 'p-1')
  await first.remove('document', 'nothing/here')

  expect([...store.data.keys()]).toEqual(['cache/p-2/modules/abc'])
  const next = open(store)
  expect(await next.list('cache', 'p-1/modules')).toEqual([])
  expect(await next.read('cache', 'p-2/modules/abc')).toBe('other profile')
})

test('a write the store refuses lasts this app open, and the next finds no file rather than an old one', async () => {
  const store = fakeStore({ 'document/p-1/state.json': 'old' })
  const warned = expectLog('warn', /could not keep/)
  store.refuse = true
  const first = open(store)
  await first.write('document', 'p-1/state.json', 'new')
  expect(await first.read('document', 'p-1/state.json')).toBe('new')
  expect(warned).toHaveLength(1)

  expect(store.data.has('document/p-1/state.json')).toBe(false)
  expect(await open(store).read('document', 'p-1/state.json')).toBeNull()
})

test('with no store, or one that would not open, the files are kept in memory as before', async () => {
  const warned = expectLog('warn', /could not open/)
  for (const files of [
    open(null),
    storedChartSyncFiles(Promise.reject(new Error('blocked')), sha256),
  ]) {
    await files.write('document', 'p-1/state.json', 'x')
    expect(await files.read('document', 'p-1/state.json')).toBe('x')
    expect(await files.list('document', 'p-1')).toEqual(['state.json'])
  }
  expect(warned).toHaveLength(1)
})
