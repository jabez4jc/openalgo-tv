// A ChartSync the chart screen's tests drive by hand (the services build the real one). Its state
// changes when the test says, `prepareGrid` answers when the test opens it (or at once with
// `answer`), and every call is recorded. No token, no network, no file: the screen never sees
// either, so the fake has nothing to stand in for there.
//
// OpenAlgo TV: the phone's fakeChartSync for the grid's contract (prepareGrid, markTvChange,
// clearTvChange, syncNow); no storage handler or copy from before sync.
import type {
  ChartSync,
  ChartSyncReport,
  ChartSyncState,
  ChartSyncStatus,
  DeskBase,
  GridPrepared,
  GridProjection,
  ModuleKind,
} from '~/core/chartsync/contract'
import type { ChartSetupInit, JSONValue } from '~/dom/bridge/protocol'

/** A setup as prepareGrid builds one: revision 7 at epoch 1, no module unless the test gives one. */
export function fakeSetup(o: Partial<ChartSetupInit> = {}): ChartSetupInit {
  return {
    revision: 7,
    epoch: 1,
    settings: null,
    customIds: {},
    modules: { indicators: [], openscript: [] },
    customJs: false,
    ...o,
  }
}

/** The web setup a fake page is built from: the setup's revision, in one store, applied at `at`. */
export function fakeBase(revision = 7, at: number | null = null): DeskBase {
  return { revision, storeId: 'store-1', at }
}

/** What prepareGrid answers for `grid` at `epoch` (the setup's epoch is the same). */
export function fakePrepared(grid: GridProjection, epoch = 1, setup: Partial<ChartSetupInit> = {}) {
  const s = fakeSetup({ ...setup, epoch })
  return { epoch, setup: s, grid, base: fakeBase(s.revision) } satisfies GridPrepared
}

const NO_REPORT: ChartSyncReport = {
  drawingsLeftOnWeb: 0,
  skippedModules: [],
  panesOnWeb: 0,
  panesShown: 0,
}

type StatePatch = {
  status?: ChartSyncStatus
  report?: ChartSyncReport
  epoch?: number
  syncedAt?: number | null
  tv?: DeskBase | null
}

export type FakeChartSync = ChartSync & {
  /** Replaces part of the state, as an open or an apply would, and tells the subscribers. */
  set(p: StatePatch): void
  /** What `prepareGrid` answers: an answer or null at once, or `'gate'` to wait for `open()`. */
  answer: GridPrepared | null | 'gate'
  /** Answers the prepareGrid calls that wait (`answer: 'gate'`). */
  open(a: GridPrepared | null): void
  /** How often prepareGrid was called. */
  prepared: number
  /** The chartMounted holds now. */
  mounted(): number
  tvChanges: number
  /** The base each markTvChange named (undefined: none named). */
  tvBases: Array<DeskBase | undefined>
  /** How often the TV's changes were declared gone (clearTvChange). */
  tvClears: number
  /** The modules readModule serves, by kind and hash. */
  modules: Partial<Record<ModuleKind, Record<string, string>>>
  readModuleCalls: { kind: ModuleKind; sha256: string }[]
  /** The instrument facts route's answer, or a rejection to throw. */
  facts: JSONValue | Error
  factsCalls: { q: { symbol: string; exchange: string }; signal: AbortSignal }[]
}

export function fakeChartSync(o: StatePatch = {}): FakeChartSync {
  let state: ChartSyncState = {
    status: o.status ?? { kind: 'synced', asOf: null },
    report: o.report ?? NO_REPORT,
    epoch: o.epoch ?? 1,
    syncedAt: o.syncedAt ?? null,
    tv: o.tv ?? null,
  }
  const listeners = new Set<() => void>()
  const waiting: Array<(a: GridPrepared | null) => void> = []
  let holds = 0

  const fake: FakeChartSync = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    set(p) {
      state = { ...state, ...p }
      for (const fn of Array.from(listeners)) fn()
    },
    answer: null,
    open(a) {
      for (const resolve of waiting.splice(0)) resolve(a)
    },
    prepared: 0,
    prepareGrid() {
      fake.prepared++
      const a = fake.answer
      if (a !== 'gate') return Promise.resolve(a)
      return new Promise((resolve) => waiting.push(resolve))
    },
    mounted: () => holds,
    chartMounted() {
      holds++
      let held = true
      return () => {
        if (held) holds--
        held = false
      }
    },
    tvChanges: 0,
    tvBases: [],
    markTvChange(base) {
      fake.tvChanges++
      fake.tvBases.push(base)
    },
    tvClears: 0,
    clearTvChange() {
      fake.tvClears++
    },
    syncNow: () => Promise.resolve(),
    modules: {},
    readModuleCalls: [],
    async readModule(kind, sha256) {
      fake.readModuleCalls.push({ kind, sha256 })
      return fake.modules[kind]?.[sha256] ?? null
    },
    facts: { status: 'success' },
    factsCalls: [],
    async instrumentFacts(q, signal) {
      fake.factsCalls.push({ q, signal })
      if (fake.facts instanceof Error) throw fake.facts
      return fake.facts
    },
  }
  return fake
}
