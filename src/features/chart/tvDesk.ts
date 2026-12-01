// The TV's desk (task 10; rulings M2-R12, M2-R13, owner 2026-12-01: "Keep on the TV"): what the TV
// changed on the grid (a symbol, an interval, a chart type, a study or its settings, a layout and
// the panes it filled), kept so the next app open builds the grid from it rather than from the
// web's setup. Nothing here is written to OpenAlgo: chart sync stays one way.
//
// - In memory (`createTvDesk`): the page's last snapshot for its epoch, so a page built again in
//   the same epoch (a renderer the OS killed, Reload) comes back with it even when the TV's
//   storage failed. It holds the latest epoch only; a new epoch drops it.
// - On the TV (`readTvDesk`, `saveTvDesk`, `deleteTvDesk`): per signed-in profile in the profile's
//   storage, as the grid lines choice is (`oa.<profile id>.chartTvDesk`), with the web setup the
//   changes were made over (`base`) and the layout picked. It names the sign-in it was made under
//   (the profile's `signedInAt`), so a TV signed in again (another account, or another server under
//   the same profile) never shows the last one's charts: that desk is deleted on read. Sign-out
//   deletes it too (chart sync's `forget`). It holds chart setup only: no token and no server address. A workspace over
//   MAX_SNAPSHOT_CHARS is not kept, and the last good desk stays. Reads, writes and deletes land in
//   the order they were asked for, so a page made after a delete never reads what went.
// - Sync now and Web layout let the desk go (`syncNowFromWeb`, `startDeskReset`): the page on
//   screen keeps no more of it, and once Sync now has run, a page that still shows the TV's
//   changes is built again (useGridPage), whether or not chart sync moved the epoch.
import { z } from 'zod'
import { create } from 'zustand'
import { type ChartSync, type DeskBase, TV_DESK_NAME } from '~/core/chartsync/contract'
import type { ProfileStorage } from '~/core/config/storage'
import { log } from '~/core/log/logger'
import { type JSONValue, MAX_SNAPSHOT_CHARS } from '~/dom/bridge/protocol'
import { TV_LAYOUTS, type TvLayout } from './layouts'

/** The desk's name in the profile's storage (`oa.<profile id>.chartTvDesk`); chart sync's. */
export { TV_DESK_NAME }

/**
 * What the TV changed: the grid's workspace as the page last sent it, the layout picked over the
 * web's (`web` for none), and the web setup the changes were made over.
 */
export type DeskEntry = {
  base: DeskBase
  workspace: { [k: string]: JSONValue }
  layout: TvLayout
}

const BaseSchema = z.object({
  revision: z.number().int().min(0),
  storeId: z.string().nullable(),
  at: z.number().nullable(),
})
const EntrySchema = z.object({
  base: BaseSchema,
  workspace: z.record(z.string(), z.unknown()),
  layout: z.enum(TV_LAYOUTS),
})
const DeskSchema = EntrySchema.extend({ v: z.literal(1), signIn: z.number() })

/** A kept entry as the page reads it; null for anything else. */
export function asEntry(x: unknown): DeskEntry | null {
  const r = EntrySchema.safeParse(x)
  return r.success ? (r.data as DeskEntry) : null
}

/** The page's last snapshot, for a page built again in the same epoch. */
export type TvDesk = {
  keep(epoch: number, ws: JSONValue): void
  /** What was kept for `epoch`; another epoch drops it. */
  take(epoch: number): JSONValue | null
  drop(): void
}

export function createTvDesk(): TvDesk {
  let held: { epoch: number; ws: JSONValue } | null = null
  return {
    keep(epoch, ws) {
      held = { epoch, ws }
    },
    take(epoch) {
      if (held === null) return null
      if (held.epoch !== epoch) {
        held = null
        return null
      }
      return held.ws
    },
    drop() {
      held = null
    },
  }
}

// One queue for every desk read, write and delete.
let tail: Promise<unknown> = Promise.resolve()
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const next = tail.then(fn, fn)
  tail = next.catch(() => {})
  return next
}

/**
 * This profile's desk, made under the sign-in `signIn`; null for none (or one this build cannot
 * read, or a failed read). A desk made under another sign-in is deleted.
 */
export function readTvDesk(
  storage: Pick<ProfileStorage, 'getJSON' | 'del'>,
  signIn: number,
): Promise<DeskEntry | null> {
  return inOrder(async () => {
    try {
      const desk = await storage.getJSON(TV_DESK_NAME, DeskSchema)
      if (desk === null) return null
      if (desk.signIn !== signIn) {
        await storage.del(TV_DESK_NAME)
        return null
      }
      return {
        base: desk.base,
        workspace: desk.workspace as DeskEntry['workspace'],
        layout: desk.layout,
      }
    } catch (e) {
      log.warn('chart', "the TV's chart could not be read: the web setup applies", e)
      return null
    }
  })
}

/**
 * Keeps `entry` as this profile's desk under the sign-in `signIn`. False when it was not kept: a
 * workspace over MAX_SNAPSHOT_CHARS (the last desk stays), or a store that failed.
 */
export function saveTvDesk(
  storage: Pick<ProfileStorage, 'setJSON'>,
  signIn: number,
  entry: DeskEntry,
): Promise<boolean> {
  return inOrder(async () => {
    if (JSON.stringify(entry.workspace).length > MAX_SNAPSHOT_CHARS) {
      log.warn(
        'chart',
        `the TV's chart is larger than ${MAX_SNAPSHOT_CHARS} characters: the one kept before is kept as it was`,
      )
      return false
    }
    try {
      await storage.setJSON(TV_DESK_NAME, { v: 1, signIn, ...entry })
      return true
    } catch (e) {
      log.warn('chart', "the TV's chart could not be kept", e)
      return false
    }
  })
}

/** This profile's desk goes (Sync now, Web layout, sign-out). */
export function deleteTvDesk(storage: Pick<ProfileStorage, 'del'>): Promise<void> {
  return inOrder(() =>
    storage.del(TV_DESK_NAME).catch((e: unknown) => {
      log.warn('chart', "the TV's chart could not be deleted", e)
    }),
  )
}

/**
 * The resets of the desk: `started` counts each Sync now or Web layout as it starts, `settled`
 * names the last one that has run. A page made before a reset keeps none of the desk; one that
 * still shows the TV's changes once its reset has settled is built again.
 */
export const useDeskResets = create<{ started: number; settled: number }>()(() => ({
  started: 0,
  settled: 0,
}))

/** A reset starts: the number it settles under. */
export function startDeskReset(): number {
  const n = useDeskResets.getState().started + 1
  useDeskResets.setState({ started: n })
  return n
}

export function settleDeskReset(n: number): void {
  if (useDeskResets.getState().settled < n) useDeskResets.setState({ settled: n })
}

/**
 * Sync now (TV design 5.3.1, task 10): the TV's desk goes, then chart sync loads the web's setup
 * and the page is built again over it. Never rejects.
 */
export async function syncNowFromWeb(
  sync: ChartSync | null,
  storage: Pick<ProfileStorage, 'del'>,
): Promise<void> {
  const n = startDeskReset()
  try {
    await deleteTvDesk(storage)
    if (sync !== null) {
      sync.clearTvChange()
      await sync.syncNow()
    }
  } catch (e) {
    log.warn('chart', 'Sync now failed', e)
  } finally {
    settleDeskReset(n)
  }
}
