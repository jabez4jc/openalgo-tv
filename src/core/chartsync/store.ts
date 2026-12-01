// The local copy (chart sync design 7.2, 7.4): the web's last document as a file per profile
// (`<document>/chart-sync/<pid>/state.json`; a setup can pass the ~2 MB per value Android's
// AsyncStorage holds), and its small record in ProfileStorage (name `chartSync`, not user
// content, so "clear data" drops it and the next open fetches afresh). The file is written first
// and the record last, so a crash leaves the old record over a file that is at least as new. A
// record whose origin is not the profile's (a server move) is discarded with the files.
//
// OpenAlgo TV: no before-sync.json. The TV's chart page saves nothing, so there is no chart of the
// TV's own to keep a copy of before the first apply.
import { z } from 'zod'
import type { ProfileStorage } from '~/core/config/storage'
import { log } from '~/core/log/logger'
import type { ChartSyncFiles } from './files'

const TAG = 'chartsync'
const RECORD_NAME = 'chartSync'

const ModuleRef = z.object({ sha256: z.string(), file: z.string() })
const ScriptRef = z.object({ sha256: z.string(), file: z.string(), id: z.string() })

/**
 * What the page is told about the setup the chart storage holds (design 10, 11): the setup pane's
 * flat settings, `custom_ids` and the manifest, kept with `applied` so a chart opened before a
 * pending revision is applied is told about the setup it shows, not the newer copy.
 */
const AppliedSetupSchema = z.object({
  settings: z.record(z.string(), z.unknown()).nullable(),
  customIds: z.record(z.string(), z.string()),
  modules: z.object({ indicators: z.array(ModuleRef), openscript: z.array(ScriptRef) }),
})
export type AppliedSetup = z.infer<typeof AppliedSetupSchema>

/**
 * Not strict: a field this build does not know is dropped on load, so a record an earlier build
 * wrote with a field this one no longer has still loads, its copy and epoch as they were.
 */
const ChartSyncRecordSchema = z.object({
  v: z.literal(1),
  /** The REST origin the copy was fetched from. */
  origin: z.string(),
  /** The copy in state.json: its ETag, store and revision; all null while there is none. */
  etag: z.string().nullable(),
  storeId: z.string().nullable(),
  revision: z.number().int().min(0).nullable(),
  savedAt: z.string().nullable(),
  /** When the copy was last confirmed by the server (a 200 or a 304), on the wall clock. */
  fetchedAt: z.number().nullable(),
  /** The copy the chart storage was last reset to. */
  applied: z
    .object({
      etag: z.string().nullable(),
      /** Its store: with the revision, what names it when either ETag is missing. */
      storeId: z.string().nullable().default(null),
      revision: z.number().int().min(0),
      at: z.number(),
      setup: AppliedSetupSchema,
    })
    .nullable(),
  /** The chart-storage epoch (design 10.1): 0 until the first apply, bumped by each. */
  epoch: z.number().int().min(0),
  /**
   * The sign-in the copy was fetched under (the profile's `signedInAt`, final review): a record of
   * another sign-in is discarded with the files. Null on a record from before records named it.
   */
  signIn: z.number().nullable().default(null),
  /** The last state read's outcome, for diagnostics. */
  lastResult: z.string().nullable(),
})
export type ChartSyncRecord = z.infer<typeof ChartSyncRecordSchema>

export function freshRecord(origin: string, signIn: number | null = null): ChartSyncRecord {
  return {
    v: 1,
    origin,
    etag: null,
    storeId: null,
    revision: null,
    savedAt: null,
    fetchedAt: null,
    applied: null,
    epoch: 0,
    signIn,
    lastResult: null,
  }
}

function parse(text: string | null): unknown {
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function createChartSyncStore(d: {
  storage: Pick<ProfileStorage, 'getJSON' | 'setJSON' | 'del'>
  files: ChartSyncFiles
  pid: string
}) {
  const dir = `chart-sync/${d.pid}`
  const STATE = `${dir}/state.json`
  // Plain functions over promise chains: Hermes compiles an async function several times larger.
  /** `chart-sync/<pid>/` under both roots, and the record. */
  const forget = (): Promise<void> =>
    d.files
      .remove('document', dir)
      .then(() => d.files.remove('cache', dir))
      .then(() => d.storage.del(RECORD_NAME))

  return {
    /** `<cache>/chart-sync/<pid>/modules`: the module bytes, by hash. */
    modulesDir: `${dir}/modules`,

    /**
     * The record for `origin`, under the sign-in `signIn` (the profile's `signedInAt`; omitted, any).
     * None, or one this build cannot read, is the fresh record; one of another origin, or made
     * under another sign-in (the profile signed in again: another account, perhaps, after a
     * sign-out that left the copy), is discarded with the files first. A record from before
     * records named their sign-in is this one's. Loading stores nothing.
     */
    load: (origin: string, signIn: number | null = null): Promise<ChartSyncRecord> =>
      d.storage.getJSON(RECORD_NAME, ChartSyncRecordSchema).then((r) => {
        if (r === null) return freshRecord(origin, signIn)
        if (r.origin !== origin) {
          log.info(TAG, 'the server address changed: the local copy is discarded')
          return forget().then(() => freshRecord(origin, signIn))
        }
        if (signIn === null || r.signIn === signIn) return r
        if (r.signIn === null) return { ...r, signIn }
        log.info(TAG, 'the TV was signed in again: the local copy is discarded')
        return forget().then(() => freshRecord(origin, signIn))
      }),
    save: (r: ChartSyncRecord): Promise<void> => d.storage.setJSON(RECORD_NAME, r),
    /** The document in state.json, parsed; null when there is none or it cannot be read. */
    readCopy: (): Promise<unknown> => d.files.read('document', STATE).then(parse),
    /** A new copy: the file first, then the record that names it. */
    writeCopy: (text: string, r: ChartSyncRecord): Promise<void> =>
      d.files.write('document', STATE, text).then(() => d.storage.setJSON(RECORD_NAME, r)),
    /** Sign-out: `chart-sync/<pid>/` under both roots, and the record (see `forget`). */
    forget,
  }
}

export type ChartSyncStore = ReturnType<typeof createChartSyncStore>
