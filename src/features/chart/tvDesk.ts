// The TV's desk (task 10; rulings M2-R12, M2-R13, owner 2026-12-01: "Keep on the TV"): what the TV
// changed on the grid (a symbol, an interval, a chart type, a study or its settings, a layout and
// the panes it filled), kept so the next app open builds the grid from it rather than from the
// web's setup. Nothing here is written to OpenAlgo: chart sync stays one way. With it go the panes
// a smaller layout hid (`hidden`, task 11b), so a larger layout brings them back after an app open.
//
// - In memory (`createTvDesk`): the page's last snapshot for its epoch, so a page built again in
//   the same epoch (a renderer the OS killed, Reload) comes back with it even when the TV's
//   storage failed. It holds the latest epoch only; a new epoch drops it.
// - On the TV (`readTvDesk`, `saveTvDesk`, `deleteTvDesk`): per signed-in profile in the profile's
//   storage, as the grid lines choice is (`oa.<profile id>.chartTvDesk`), with the web setup the
//   changes were made over (`base`) and the layout picked. It names the sign-in it was made under
//   (the profile's `signedInAt`), so a TV signed in again (another account, or another server under
//   the same profile) never shows the last one's charts: that desk is deleted on read. The end of
//   a sign-in deletes it too (chart sync's `forget`: Settings' sign-out, a sign-in the server
//   ended, a cold start with no stored tokens), after any save already asked for, and nothing
//   keeps it again on that sign-in's storage (final review). It holds chart setup only: no token
//   and no server address. A workspace over MAX_SNAPSHOT_CHARS is not kept, and the last good desk
//   stays. Reads, writes and deletes land in the order they were asked for (chart sync's queue,
//   core/chartsync/desk.ts), so a page made after a delete never reads what went.
// - Sync now lets the desk go only for the web's setup (fix round 1, finding 2): while it runs the
//   page on screen keeps nothing new (`startDeskReset`); the desk goes once chart sync applies the
//   web's setup (the epoch moves; the page built for it never reads the old desk), or, with no
//   apply, when chart sync gives a page built now the web's charts (`webChartsIn`): then a page
//   that shows the TV's changes is built again. Where it has none (chart sync off, a device
//   without Charts, an app too old, OpenAlgo not reached with no copy, nothing saved on the web)
//   the desk and the chart stay as they are, and the page keeps its changes again (useGridPage).
// - Web layout keeps the desk (task 11b): it is the web's arrangement with the TV's panes in it
//   (layouts.ts webArrangement). Only Sync now lets the TV's chart choices go.
import { z } from 'zod'
import { create } from 'zustand'
import {
  type ChartSync,
  type ChartSyncState,
  type DeskBase,
  FETCH_TOTAL_MS,
  OPEN_WAIT_MS,
  TV_DESK_NAME,
} from '~/core/chartsync/contract'
import { deskEnded, deskInOrder } from '~/core/chartsync/desk'
import { withoutExpired } from '~/core/chartsync/projectGrid'
import type { ProfileStorage } from '~/core/config/storage'
import { log } from '~/core/log/logger'
import { type JSONValue, MAX_GRID_PANES, MAX_SNAPSHOT_CHARS } from '~/dom/bridge/protocol'
import { TV_LAYOUTS, type TvLayout } from './layouts'

/** The desk's name in the profile's storage (`oa.<profile id>.chartTvDesk`); chart sync's. */
export { TV_DESK_NAME }

/**
 * What the TV changed: the grid's workspace as the page last sent it, the layout picked over the
 * web's (`web` for none), the web setup the changes were made over, and the panes a smaller layout
 * hid, kept off screen to come back (task 11b; absent for none).
 */
export type DeskEntry = {
  base: DeskBase
  workspace: { [k: string]: JSONValue }
  layout: TvLayout
  hidden?: Array<{ [k: string]: JSONValue }>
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
  hidden: z.array(z.record(z.string(), z.unknown())).max(MAX_GRID_PANES).optional(),
})

/** What a desk keeps beside its base and layout, as its size is counted. */
const keptOf = (e: Pick<DeskEntry, 'workspace' | 'hidden'>) =>
  e.hidden === undefined ? { workspace: e.workspace } : { workspace: e.workspace, hidden: e.hidden }
const DeskSchema = EntrySchema.extend({ v: z.literal(1), signIn: z.number() })

/**
 * The desk with each pane on an expired future, shown or kept off screen, on what the TV shows in
 * its place (`withoutExpired`, contributor, 10 Dec 2026): a future kept on the TV expires there too.
 */
export function deskWithoutExpired(desk: DeskEntry, now: number = Date.now()): DeskEntry {
  type Pane = { [k: string]: JSONValue }
  const isPane = (v: JSONValue): v is Pane =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
  const swap = (pane: Pane) => withoutExpired(pane, now)
  const { panes } = desk.workspace
  return {
    ...desk,
    workspace: Array.isArray(panes)
      ? { ...desk.workspace, panes: panes.map((p) => (isPane(p) ? swap(p) : p)) }
      : desk.workspace,
    ...(desk.hidden === undefined ? {} : { hidden: desk.hidden.map(swap) }),
  }
}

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

/**
 * This profile's desk, made under the sign-in `signIn`; null for none (or one this build cannot
 * read, or a failed read). A desk made under another sign-in is deleted.
 */
export function readTvDesk(
  storage: Pick<ProfileStorage, 'getJSON' | 'del'>,
  signIn: number,
): Promise<DeskEntry | null> {
  return deskInOrder(async () => {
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
        ...(desk.hidden === undefined || desk.hidden.length === 0
          ? {}
          : { hidden: desk.hidden as NonNullable<DeskEntry['hidden']> }),
      }
    } catch (e) {
      log.warn('chart', "the TV's chart could not be read: the web setup applies", e)
      return null
    }
  })
}

/**
 * Keeps `entry` as this profile's desk under the sign-in `signIn`. False when it was not kept: a
 * workspace over MAX_SNAPSHOT_CHARS (the last desk stays), a store that failed, or a sign-in that
 * has ended on this storage (chart sync's `forget`: nothing is kept after it, final review).
 */
export function saveTvDesk(
  storage: Pick<ProfileStorage, 'setJSON'>,
  signIn: number,
  entry: DeskEntry,
): Promise<boolean> {
  return deskInOrder(async () => {
    if (deskEnded(storage)) return false
    // the workspace and the panes kept off screen together, as the page's snapshot is bounded
    if (
      JSON.stringify(entry.hidden === undefined ? entry.workspace : keptOf(entry)).length >
      MAX_SNAPSHOT_CHARS
    ) {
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

/** This profile's desk goes (Sync now, sign-out). */
export function deleteTvDesk(storage: Pick<ProfileStorage, 'del'>): Promise<void> {
  return deskInOrder(() =>
    storage.del(TV_DESK_NAME).catch((e: unknown) => {
      log.warn('chart', "the TV's chart could not be deleted", e)
    }),
  )
}

/**
 * The resets of the desk: `started` counts each Sync now or Web layout as it starts, `settled`
 * names the last one that has run, and `kept` says whether it kept the desk (Sync now found no web
 * setup to build the chart from). `from` is chart sync's epoch as the latest began (null for Web
 * layout, which settles at once). A page made before a reset keeps none of the desk until it
 * settles; then one that still shows the TV's changes is built again, unless the desk was kept.
 */
export const useDeskResets = create<{
  started: number
  settled: number
  kept: boolean
  from: number | null
}>()(() => ({ started: 0, settled: 0, kept: false, from: null }))

/** A reset starts, at chart sync's epoch `from`: the number it settles under. */
export function startDeskReset(from: number | null = null): number {
  const n = useDeskResets.getState().started + 1
  useDeskResets.setState({ started: n, from })
  return n
}

/** Reset `n` has run: the desk went (`kept` false) or stayed. */
export function settleDeskReset(n: number, kept = false): void {
  if (useDeskResets.getState().settled < n) useDeskResets.setState({ settled: n, kept })
}

/**
 * The longest Sync now waits for chart sync: an open's wait for its read, and the longest read. A
 * chart sync that cannot send (a ban, a sign-in that fails) is not waited for longer: Sync now
 * then ends with what the TV has, and chart sync goes on by itself (fix round 1, finding 2 d).
 */
export const SYNC_NOW_WAIT_MS = OPEN_WAIT_MS + FETCH_TOTAL_MS

/** Chart sync gives a page built now the web's charts: an applied setup with panes to show. */
export function webChartsIn(state: ChartSyncState): boolean {
  const kind = state.status.kind
  return (kind === 'synced' || kind === 'changed') && state.report.panesShown > 0
}

/**
 * Sync now (TV design 5.3.1, task 10): chart sync loads the web's setup, and the TV's desk goes
 * for it. The desk goes as chart sync applies the setup (the epoch moves), before the page built
 * for it reads; with no apply, once Sync now has run, when chart sync has the web's charts for a
 * page (that page is built again). Otherwise the desk stays and the chart is left as it is: Sync
 * now never puts the fallback chart where the TV's own was. Never rejects.
 */
export async function syncNowFromWeb(
  sync: ChartSync | null,
  storage: Pick<ProfileStorage, 'del'>,
): Promise<void> {
  if (sync === null) return
  const from = sync.getState().epoch
  const n = startDeskReset(from)
  const gone: { desk: Promise<void> | null } = { desk: null }
  // An apply: the desk goes now, in the desk's own order, so the page built for the new epoch
  // never reads it, and what that page keeps after it is never taken.
  const stop = sync.subscribe(() => {
    if (gone.desk === null && sync.getState().epoch !== from) gone.desk = deleteTvDesk(storage)
  })
  let cancel = () => {}
  try {
    sync.clearTvChange()
    const waited = new Promise<void>((resolve) => {
      const t = setTimeout(resolve, SYNC_NOW_WAIT_MS)
      cancel = () => clearTimeout(t)
    })
    await Promise.race([sync.syncNow(), waited])
  } catch (e) {
    log.warn('chart', 'Sync now failed', e)
  } finally {
    cancel()
    stop()
  }
  if (gone.desk === null && webChartsIn(sync.getState())) gone.desk = deleteTvDesk(storage)
  if (gone.desk !== null) await gone.desk
  settleDeskReset(n, gone.desk === null)
}
