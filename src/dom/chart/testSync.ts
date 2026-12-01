// Test helper for the grid page's chart sync tests: the shared example (test/fixtures/chartSync/)
// as native hands it to the page. Native's projectGrid (core/chartsync/projectGrid.ts) builds the
// grid's workspace; here the same workspace is built from the same fixture by the projection's
// rules for a web layout that fits (TV design 7), so the page is tested against what native sends
// without native's code (WebView content never imports chart sync). The contract test
// (test/contract/projectGrid.contract.test.ts) holds the two to one answer. The runtime file is
// loaded as a WebView loads it: a <script> whose src the test serves from public/chart-runtime/.
import type {
  CalendarSpecJson,
  ChartSetupInit,
  DomReply,
  DomToNative,
  GridInit,
  JSONValue,
  PaneDrawings,
} from '~/dom/bridge/protocol'

const { readFileSync } = jest.requireActual<typeof import('node:fs')>('node:fs')
const { join } = jest.requireActual<typeof import('node:path')>('node:path')

const ROOT = join(__dirname, '..', '..', '..')
const FIXTURE = join(ROOT, 'test', 'fixtures', 'chartSync')

type Obj = Record<string, unknown>
type DrawingsDoc = { version: number; drawings: Array<Record<string, unknown>> }
export type Doc = {
  workspace_context: string | null
  workspace: Obj & { panes: Array<Obj & { id: string; chart: Obj }>; activePaneId?: unknown }
  drawings: Record<string, Record<string, Record<string, DrawingsDoc>>>
  preferences: { timeframes: JSONValue }
  custom_ids: Record<string, string>
  modules: {
    indicators: Array<{ file: string; sha256: string }>
    openscript: Array<{ file: string; id: string; sha256: string }>
  }
}

const read = (name: string): Doc =>
  JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')).data as Doc

/** The fixture's `data`: one GET reply of the server. */
export const SYNC: Doc = read('state-reply.json')

/** A module or script's bytes, by its file in the fixture. */
export const fixtureFile = (file: string) => readFileSync(join(FIXTURE, 'modules', file), 'utf8')

/**
 * What `prepareGrid` hands the page for the fixture (contract GridPrepared.setup): no flat settings
 * here (each pane's are in the grid's `settings`), custom JavaScript off, no indicator module.
 */
export function fixtureSetup(o: { epoch?: number } = {}, doc: Doc = SYNC): ChartSetupInit {
  return {
    revision: 42,
    epoch: o.epoch ?? 1,
    settings: null,
    customIds: doc.custom_ids,
    modules: {
      indicators: [],
      openscript: doc.modules.openscript.map(({ file, id, sha256 }) => ({ file, id, sha256 })),
    },
    customJs: false,
  }
}

/** An instrument key decoded, as the page names the instrument. */
function instrumentOf(key: string): { exchange: string; symbol: string } {
  const at = key.indexOf(':')
  return {
    exchange: at === -1 ? '' : decodeURIComponent(key.slice(0, at)),
    symbol: decodeURIComponent(at === -1 ? key : key.slice(at + 1)),
  }
}

const same = (a: { exchange: string; symbol: string }, b: { exchange: string; symbol: string }) =>
  a.exchange === b.exchange && a.symbol.toUpperCase() === b.symbol.toUpperCase()

/**
 * The grid's part of `grid.init` for a web layout that fits, by the projection's rules: the layout,
 * active pane and links as the web has them; each pane's drawings for its own instrument in its
 * chart, its other instruments' (with a drawing) beside it; its flat settings without the web's
 * theme; no comparisons and no alerts.
 */
export function fixtureProjection(
  doc: Doc = SYNC,
): Pick<GridInit, 'workspace' | 'settings' | 'drawings'> {
  const context = doc.workspace_context ?? 'grid'
  const settings: GridInit['settings'] = {}
  const drawings: GridInit['drawings'] = {}
  const panes = doc.workspace.panes.map((pane) => {
    const own = { exchange: String(pane.exchange), symbol: String(pane.symbol) }
    const entries = Object.entries(doc.drawings[context]?.[pane.id] ?? {})
    let mine: DrawingsDoc | null = null
    const others: PaneDrawings[] = []
    for (const [key, d] of entries) {
      if (d.drawings.length === 0) continue
      const inst = instrumentOf(key)
      if (same(inst, own)) mine = d
      else others.push({ ...inst, doc: d as unknown as JSONValue })
    }
    const flat = Object.fromEntries(
      Object.entries((pane.settings ?? {}) as Obj).filter(([k]) => k !== 'widget.theme'),
    ) as Record<string, JSONValue>
    if (Object.keys(flat).length > 0) settings[pane.id] = flat
    if (others.length > 0) drawings[pane.id] = others
    const { drawings: _drawings, alerts: _alerts, ...chart } = pane.chart
    return {
      ...pane,
      chart: mine ? { ...chart, drawings: mine } : chart,
      settings: flat,
      comparisons: [],
    }
  })
  const ids = panes.map((p) => p.id)
  const active = ids.includes(String(doc.workspace.activePaneId))
    ? doc.workspace.activePaneId
    : ids[0]
  return {
    workspace: {
      ...doc.workspace,
      panes,
      activePaneId: active,
    } as unknown as GridInit['workspace'],
    settings,
    drawings,
  }
}

/** NSE's hours as native's calendarSpec writes them. */
export const NSE: CalendarSpecJson = {
  timezone: 'Asia/Kolkata',
  sessions: ['0915-1530:23456'],
  exceptions: {},
  preMarketMinutes: 15,
}

/** The intervals the fixture's server offers. */
export const INTERVALS = ['1m', '5m', '15m', '1h', 'D']

/** `grid.init` for the shared example (source web), as native posts it once the page loaded. */
export function fixtureGridInit(over: Partial<GridInit> = {}): GridInit {
  return {
    intervals: INTERVALS,
    calendars: { NSE },
    polling: false,
    source: 'web',
    ...fixtureProjection(),
    fallback: { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
    setup: fixtureSetup(),
    ...over,
  }
}

/** Native's chart routes for the fixture's files (gateway chartRoutes, design 12.2): a listed
 *  hash's bytes as a JSON string, a 404 JSON otherwise. */
export function filesAnswer(
  m: DomToNative,
  files: Record<string, string> = byHash(),
): DomReply | undefined {
  if (m.kind !== 'request') return undefined
  const hit = /^\/native\/chart-(module|script)\/([0-9a-f]{64})$/.exec(m.path)
  if (hit === null) return undefined
  const text = files[hit[2] as string]
  return text === undefined
    ? { status: 404, body: { status: 'error', message: 'This indicator changed on OpenAlgo' } }
    : { status: 200, body: text }
}

/** The fixture's OpenScript file, by the hash its manifest names. A device gets no module. */
export function byHash(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of SYNC.modules.openscript) out[m.sha256] = fixtureFile(m.file)
  return out
}

/**
 * Serves `<script src=…/chart-runtime/<file>>` as the WebView would: the committed file,
 * evaluated in this window, then `load`; any other src, `error`. Returns the srcs asked for.
 */
export function serveRuntime(): string[] {
  const asked: string[] = []
  jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLScriptElement,
    src: string,
  ) {
    asked.push(src)
    const name = /\/chart-runtime\/([^/]+)$/.exec(src)?.[1]
    queueMicrotask(() => {
      if (name === undefined) return void this.dispatchEvent(new Event('error'))
      let code: string
      try {
        code = readFileSync(join(ROOT, 'public', 'chart-runtime', name), 'utf8')
      } catch {
        return void this.dispatchEvent(new Event('error'))
      }
      // a classic script, in this window's global scope, as the WebView runs the file
      // biome-ignore lint/security/noGlobalEval: the test stands in for the page's <script>
      window.eval(code)
      this.dispatchEvent(new Event('load'))
    })
  })
  return asked
}

/** `crypto.subtle` and TextEncoder as a WebView has them (jsdom has neither); undoes itself. */
export function withSubtle(): () => void {
  const { webcrypto } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
  const { TextEncoder: Encoder } = jest.requireActual<typeof import('node:util')>('node:util')
  const g = globalThis as { TextEncoder?: unknown; crypto: { subtle?: unknown } }
  const hadEncoder = 'TextEncoder' in g
  Object.defineProperty(g.crypto, 'subtle', { value: webcrypto.subtle, configurable: true })
  if (!hadEncoder) g.TextEncoder = Encoder
  return () => {
    Reflect.deleteProperty(g.crypto, 'subtle')
    if (!hadEncoder) Reflect.deleteProperty(g, 'TextEncoder')
  }
}
