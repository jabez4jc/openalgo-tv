// Chart sync's files on web, in place of bindings.ts: expo-file-system has no web store, so they are
// kept in memory and in IndexedDB (storedFiles.ts), which outlives the app as Android's files do: the
// web's chart setup and its modules are there at the next app open. IndexedDB, not localStorage:
// modules can be large, and localStorage's few megabytes hold the profile's storage (the prefs, the
// TV's desk), which a full store would refuse. Without IndexedDB (or when it will not open) the files
// last until the app closes. SHA-256 by expo-crypto, which is WebCrypto on web.
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from 'expo-crypto'
import { storedChartSyncFiles, type TextStore } from './storedFiles'

const DB = 'openalgo-tv-chartsync'
const FILES = 'files'

const answer = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })

/**
 * IndexedDB as a TextStore: one object store of texts by key; a change is done once its
 * transaction completes.
 */
export function indexedDbStore(idb: IDBFactory | undefined): Promise<TextStore | null> {
  if (idb === undefined) return Promise.resolve(null)
  const req = idb.open(DB, 1)
  req.onupgradeneeded = () => req.result.createObjectStore(FILES)
  return answer(req).then((db) => {
    const change = (fn: (s: IDBObjectStore) => void) =>
      new Promise<void>((ok, fail) => {
        const tx = db.transaction(FILES, 'readwrite')
        tx.oncomplete = () => ok()
        tx.onerror = () => fail(tx.error)
        tx.onabort = () => fail(tx.error)
        fn(tx.objectStore(FILES))
      })
    return {
      async all() {
        const s = db.transaction(FILES).objectStore(FILES)
        const [keys, texts] = await Promise.all([answer(s.getAllKeys()), answer(s.getAll())])
        return keys.map((k, i): [string, string] => [String(k), texts[i] as string])
      },
      put: (key, text) => change((s) => s.put(text, key)),
      del: (keys) =>
        change((s) => {
          for (const k of keys) s.delete(k)
        }),
    }
  })
}

export const expoChartSyncFiles = storedChartSyncFiles(
  indexedDbStore((globalThis as { indexedDB?: IDBFactory }).indexedDB),
  (text) => digestStringAsync(CryptoDigestAlgorithm.SHA256, text, { encoding: CryptoEncoding.HEX }),
)
