// Chart sync's files on web (Tizen), kept between app opens as Android keeps them in its files: in
// memory (memoryFiles.ts), each write and removal also made in a store that outlives the app
// (IndexedDB, bindings.web.ts), whose files are read into memory before the first call answers. So
// the web's chart setup and its modules are there at the next open: a chart sync that does not reach
// OpenAlgo shows the copy, and modules are not fetched again. A store that will not open leaves the
// files in memory alone, as before. A write the store refuses (its quota) lasts this app open, and
// the store's older file is deleted, so the next open finds none and fetches afresh rather than read
// an old one. The files hold chart setup only: no token, no server address.
import { log } from '~/core/log/logger'
import type { ChartSyncFiles } from './files'
import { fileKey, memoryChartSyncFiles } from './memoryFiles'

/** A store of texts by key that outlives the app. */
export type TextStore = {
  /** Every entry, as [key, text]. */
  all(): Promise<Array<[string, string]>>
  put(key: string, text: string): Promise<void>
  del(keys: readonly string[]): Promise<void>
}

const AREA = 'chartsync'

export function storedChartSyncFiles(
  opened: Promise<TextStore | null>,
  sha256: (text: string) => Promise<string>,
): ChartSyncFiles {
  const mem = memoryChartSyncFiles(sha256)
  const ready = opened
    .then(async (store) => {
      if (store !== null) for (const [k, text] of await store.all()) mem.data.set(k, text)
      return store
    })
    .catch((e: unknown) => {
      log.warn(AREA, 'the files store could not open: files last until the app closes', e)
      return null
    })
  return {
    read: (root, path) => ready.then(() => mem.read(root, path)),
    list: (root, dir) => ready.then(() => mem.list(root, dir)),
    async write(root, path, text) {
      const store = await ready
      await mem.write(root, path, text)
      if (store === null) return
      const key = fileKey(root, path)
      try {
        await store.put(key, text)
      } catch (e) {
        log.warn(AREA, 'the files store could not keep a file: it lasts until the app closes', e)
        await store.del([key]).catch(() => {})
      }
    },
    async remove(root, path) {
      const store = await ready
      const key = fileKey(root, path)
      const gone = [...mem.data.keys()].filter((k) => k === key || k.startsWith(`${key}/`))
      await mem.remove(root, path)
      if (store !== null && gone.length > 0) await store.del(gone)
    },
    sha256,
  }
}
