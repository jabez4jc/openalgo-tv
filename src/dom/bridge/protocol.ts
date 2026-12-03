// The bridge protocol between the native app and the WebView page. Both runtimes load this file,
// so it holds only types, constants and a dependency-free guard (no zod: the DOM bundle budget).
// The zod schemas that validate DOM-to-native traffic live in schemas.ts, native only.
//
// OpenAlgo TV: one page, the chart grid. It sends requests, aborts, socket frames and events only:
// no storage (it saves nothing on the TV) and no intent (no trading, no tool pages). Native drives
// it with the grid's pushes (GRID_TOPICS) and its typed commands.
import type { DOMImperativeFactory, DOMProps } from 'expo/dom'
import type { Ref } from 'react'

export type JSONValue =
  | boolean
  | number
  | string
  | null
  | JSONValue[]
  | { [k: string]: JSONValue | undefined }

export const BRIDGE_VERSION = 1 as const
/**
 * The API-key placeholder the pinned web pages send where they expect a key. The native gateway
 * drops it on allowlisted routes and the HTTP client sends the device's sign-in instead; no real
 * key exists on the phone, and the DOM never holds a sign-in (device-only design 7).
 */
export const NATIVE_KEY = '__native__'
/** The socket URL the DOM opens; the gateway emulates it. It never resolves on a network. */
export const DOM_WS_URL = 'wss://native.invalid/ws'
export const DOM_ORIGIN = 'https://native.invalid'

export type Inst = { exchange: string; symbol: string }

/**
 * Why the chart page left a study of the web's setup out (chart sync design 11.4); the note's
 * sheet words each one. Shown to the trader only: nothing native decides rests on it.
 */
export const DROPPED_REASONS = [
  /** Not registered on this phone (a newer built-in, an unknown id): "needs a newer app". */
  'unknown_study',
  /** Its module did not load or register (no default export, threw, never registered). */
  'module_failed',
  /** Its id is in `customIds` and this page did not load that file's module. */
  'module_not_loaded',
  /** Custom JavaScript indicators are off on this platform: "not supported on this phone yet". */
  'custom_js_off',
  /** Its module needs what a worker does not have (the DOM, the chart object, a render hook). */
  'not_allowed',
  /** The widget refused its settings against this phone's descriptor. */
  'settings_mismatch',
  /** An OpenScript study written for a newer language version. */
  'script_newer',
  /** An OpenScript study that did not compile. */
  'script_error',
] as const
export type DroppedReason = (typeof DROPPED_REASONS)[number]
/** `id` is the study's indicatorId; `file` the module or script it came from; `detail` ≤ 200 chars. */
export type DroppedStudy = { id: string; reason: DroppedReason; file?: string; detail?: string }
/** The chart page's custom JavaScript check at ready (chart sync design 11.6): `off` when not asked. */
export const CUSTOM_JS_PROBES = [
  'off',
  'ok',
  'no_worker',
  'policy_not_inherited',
  'runtime_failed',
] as const
export type CustomJsProbe = (typeof CUSTOM_JS_PROBES)[number]

export type DomRequest = {
  v: typeof BRIDGE_VERSION
  kind: 'request'
  rid: number
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  query?: Record<string, string>
  body?: JSONValue
}
export type DomAbort = { v: typeof BRIDGE_VERSION; kind: 'abort'; rid: number }
export type DomSocketMsg = { v: typeof BRIDGE_VERSION; kind: 'socket'; sid: number } & (
  | { op: 'open'; url: string }
  | { op: 'send'; data: string }
  | { op: 'close' }
)
export type DomReply = { status: number; body: JSONValue }

export type NativeToDom =
  | { kind: 'socket'; sid: number; event: 'open' | 'close' }
  | { kind: 'socket'; sid: number; event: 'message'; data: string }
  | { kind: 'push'; topic: string; payload: JSONValue }

export type CalendarSpecJson = {
  timezone: string
  sessions: string[]
  exceptions: Record<string, string[]>
  preMarketMinutes?: number
}
/**
 * The chart page's own requests to native for chart sync (chart sync design 11.3, 12.2), on the
 * `request` bridge kind, GET only, never forwarded as they are: `module` + 64 hex is a custom
 * indicator module's verified bytes (asking for one marks the page "custom code"), `script` + 64
 * hex an OpenScript source, `instrument` (query `symbol`, `exchange`) an OpenScript study's
 * instrument facts, which native forwards with the device token.
 */
export const CHART_NATIVE_PATHS = {
  module: '/native/chart-module/',
  script: '/native/chart-script/',
  instrument: '/native/chart-instrument',
} as const
/** A module this page may load: its hash (64 lower-case hex) and the web's file name. */
export type ChartModuleRef = { sha256: string; file: string }
/** An OpenScript source this page may compile, registered as `id` (`openscript:<stem>`). */
export type ChartScriptRef = { sha256: string; file: string; id: string }
/**
 * What native tells a chart page about the web's setup (chart sync design 10, 11). Null on an
 * API-key profile, a server without chart sync and a device without Charts: the page then builds
 * exactly as before chart sync.
 */
export type ChartSetupInit = {
  /** The web revision the chart storage holds; 0 when nothing came from the web yet. */
  revision: number
  /** The chart-storage epoch this page was posted under; a newer one than the page last saw clears its journal. */
  epoch: number
  /** The setup pane's flat chart settings, for `applyChartSettings` once per epoch; null for none. */
  settings: { [key: string]: JSONValue } | null
  /** The document's `custom_ids`: every id a custom module registered on the web, to its file. */
  customIds: { [id: string]: string }
  /** Only modules native holds verified bytes for; `indicators` is empty while `customJs` is false. */
  modules: { indicators: ChartModuleRef[]; openscript: ChartScriptRef[] }
  /** Custom JavaScript indicators may load on this platform (the device-test switch). */
  customJs: boolean
}

/** Every topic native pushes to the grid page. */
export const GRID_TOPICS = {
  /** GridInit: the page builds its grid from it, once per open. */
  init: 'grid.init',
  /** GridCommand: what the remote asked of a pane. */
  command: 'grid.command',
  /** Record<string, CalendarSpecJson>: the server's calendars, when they come after the init. */
  calendars: 'grid.calendars',
  /** boolean: false while the chart screen is hidden (every pane's feed off). */
  visible: 'grid.visible',
  /** GridRedraw: draw again; load a pane in error again and refresh a stale one. */
  redraw: 'grid.redraw',
} as const

/**
 * What native's socket emulation sends a chart page's authenticated socket each time the app's
 * own feed is live again (a reconnect, polling back to live, the app back from the background).
 * The page's socket never closes for those (RF 4), so this stands in for the socket 'open' OpenAlgo
 * web reseeds its candles and repairs on (terminal.ts:8113-8117). No server frame has this type.
 */
export const FEED_OPEN = { type: 'oa_feed', status: 'open' } as const

/**
 * `grid.redraw`'s payload: null for every pane (the screen back in front, OpenAlgo reachable
 * again), or one pane (its notice's Reload), which also loads that pane again when it is empty.
 */
export type GridRedraw = null | { pane: string }

/** The rare prop; everything else reaches the page as pushes. */
export type GridDomProps = { scheme: 'dark' | 'light' }

/** A pane's drawings for one instrument: the web's drawing document for it. */
export type PaneDrawings = { exchange: string; symbol: string; doc: JSONValue }

/**
 * What the grid page is built from (`grid.init`). `workspace` is the web's grid workspace, already
 * projected to the TV's cap, or null; `source` says where it came from (`none`: one pane on
 * `fallback`). `settings` and `drawings` are per pane id. `setup` is chart sync's part.
 */
export type GridInit = {
  intervals: string[]
  calendars: Record<string, CalendarSpecJson>
  polling: boolean
  source: 'web' | 'tv' | 'none'
  workspace: { [k: string]: JSONValue } | null
  settings: { [pane: string]: { [key: string]: JSONValue } }
  drawings: { [pane: string]: PaneDrawings[] }
  fallback: Inst
  setup: ChartSetupInit | null
  /**
   * The TV's grid lines for every pane (task 8, ruling M2-R17), applied before the first paint:
   * null (or absent) keeps each pane's own, the web's.
   */
  gridLines?: boolean | null
  /**
   * The panes the TV's desk keeps off screen (task 11b): workspace panes a smaller layout hid, in
   * the order a larger one brings them back. Absent for none.
   */
  hidden?: Array<{ [k: string]: JSONValue }>
}

/** The most panes an event or a command names: the largest web grid (eight), whatever the TV's cap. */
export const MAX_GRID_PANES = 8

/**
 * The grid's own layouts the TV's Layout menu offers (TV design 5.3), by openalgo-charts' ids
 * (`CHART_GRID_LAYOUTS`): one chart, two side by side, two stacked, one large on the left with two
 * stacked on its right, two by two.
 */
export const GRID_PRESETS = ['1x1', '1x2', '2x1', 'left-2', '2x2'] as const
export type GridPreset = (typeof GRID_PRESETS)[number]

/** A pane a TV layout made, and what it shows: no studies, the web's first pane's interval. */
export type PaneFill = { pane: string; inst: Inst; interval: string }

/**
 * What native asks of the grid (`grid.command`); `dir` is -1 (left, out) or 1 (right, in). `fit`
 * puts the pane back on its first view (the web's).
 */
export type GridCommand =
  | { op: 'focus'; pane: string }
  | { op: 'pan'; pane: string; dir: -1 | 1 }
  | { op: 'zoom'; pane: string; dir: -1 | 1 }
  | { op: 'fit'; pane: string }
  /** The chart tools' Grid lines: shown or hidden on every pane at once (task 8). */
  | { op: 'gridLines'; on: boolean }
  /** null restores the grid. */
  | { op: 'maximize'; pane: string | null }
  | { op: 'symbol'; pane: string; inst: Inst }
  | { op: 'interval'; pane: string; interval: string }
  | { op: 'chartType'; pane: string; chartType: string }
  | { op: 'addStudy'; pane: string; indicatorId: string }
  | { op: 'removeStudy'; pane: string; instanceId: string }
  /**
   * The pane menu's Indicator settings (task 9a, ruling M2-R14): a patch of one study's settings,
   * at most MAX_STUDY_INPUTS keys, each one of the study's StudyInputs with a value of its kind.
   */
  | { op: 'studySettings'; pane: string; instanceId: string; settings: StudySettings }
  /**
   * The TV's Layout menu: the grid reflows; its kept panes stay, a pane it drops is kept off screen,
   * and a pane it makes shows the next one kept off screen (the latest to go first), else copies
   * the active one (task 11b).
   */
  | { op: 'setLayout'; preset: GridPreset }
  /** The panes a layout made, set to what they show (TV design 5.3). */
  | { op: 'fill'; cells: PaneFill[] }
  /** The grid's snapshot now, not SNAPSHOT_MS after the last change (Web layout, task 11b). */
  | { op: 'snapshot' }

/** The most settings of one study the TV shows, and the most keys one `studySettings` patches. */
export const MAX_STUDY_INPUTS = 64
/** The most options one choice offers. */
export const MAX_INPUT_OPTIONS = 32
/** The longest text value of a setting (a choice's value, a colour). */
export const MAX_SETTING_TEXT = 64

/** A value a setting's condition compares with. */
export type ConditionValue = string | number | boolean

/**
 * A study descriptor's `activeWhen`, as data (openalgo-charts' IndicatorInputCondition): `is` holds
 * when the setting under `key` equals the value (or one in a list), `isNot` is its negation, `all`
 * and `any` combine conditions. At most MAX_CONDITION_DEPTH deep, MAX_CONDITION_ITEMS per list.
 */
export type InputCondition =
  | { key: string; is: ConditionValue | ConditionValue[] }
  | { key: string; isNot: ConditionValue | ConditionValue[] }
  | { all: InputCondition[] }
  | { any: InputCondition[] }

/** How deep a setting's condition nests (`all` in `any` in `all`), and the most items in a list. */
export const MAX_CONDITION_DEPTH = 4
export const MAX_CONDITION_ITEMS = 16

/**
 * Whether a setting can be changed now (task 9b): `active: false` while the study turns it off for
 * its settings now (its `activeWhen`, as the library reads it), and `when`, that condition, which
 * native reads again against the settings the trader is changing.
 */
export type StudyInputState = { active?: false; when?: InputCondition }

/**
 * A setting of a study the TV can change from the remote (task 9a, ruling M2-R14), at its value on
 * the pane now: a number (a stepper by its `step`, within `min` and `max`), a switch, a choice
 * among its options (the study's `select` and `source` inputs) or a colour. The study's other
 * inputs (text, symbols, times, intervals) stay as the web set them.
 */
export type StudyInput = StudyInputState &
  (
    | {
        key: string
        label: string
        kind: 'number'
        value: number
        min?: number
        max?: number
        step?: number
      }
    | { key: string; label: string; kind: 'boolean'; value: boolean }
    | {
        key: string
        label: string
        kind: 'choice'
        value: string
        options: { label: string; value: string }[]
      }
    | { key: string; label: string; kind: 'color'; value: string }
  )

/** A study's settings as the pane menu changes them: each key's new value. */
export type StudySettings = { [key: string]: number | boolean | string }

/**
 * A study on a pane, as its menu lists it, with the settings the TV can change (task 9a; absent
 * from a page that does not say them).
 */
export type PaneStudy = {
  instanceId: string
  indicatorId: string
  name: string
  inputs?: StudyInput[]
}

/**
 * One pane, as native shows it (its top bar, its menu, its notice). `error`: the pane has no
 * candles because its load failed; `stale`: it keeps its candles, but its last refresh failed while
 * its market is in session. Both carry the reason as `message`, at most 200 characters.
 */
export type PaneInfo = {
  id: string
  symbol: string
  exchange: string
  interval: string
  chartType: string
  studies: PaneStudy[]
  status: 'loading' | 'ready' | 'empty' | 'error' | 'stale'
  message?: string
}

/** A visible cell's rectangle in the page's CSS pixels, for native's focus overlays. */
export type CellRect = { id: string; x: number; y: number; w: number; h: number }

/** What the pane menu offers: the library's chart types and registered studies. */
export type Catalog = {
  chartTypes: { id: string; name: string }[]
  studies: { id: string; name: string; category: string }[]
}

/** A study of the web's setup the page left out, with the pane it was on. */
export type PaneDropped = DroppedStudy & { pane: string }

/** The grid page is up: every pane's state, what was left out, and the menu's catalog. */
export type GridReady = {
  panes: PaneInfo[]
  active: string
  csp: boolean
  indicators: number
  dropped: PaneDropped[]
  /**
   * The panes whose web chart settings the TV could not apply in full (a field the library
   * refused; the pane's other fields still apply); absent when every one applied.
   */
  settingsRefused?: string[]
  /** The custom JavaScript check (chart sync); absent without a setup. */
  customJs?: CustomJsProbe
  catalog: Catalog
  /** Some pane shows grid lines: what the chart tools' Grid lines says before the TV has a choice. */
  gridLines?: boolean
}

/** The longest workspace snapshot the page sends, as JSON text. */
export const MAX_SNAPSHOT_CHARS = 1_000_000

export type DomEvent = { v: typeof BRIDGE_VERSION; kind: 'event' } & (
  | { name: 'loaded' }
  | { name: 'ready'; info: GridReady }
  /** One pane changed: its symbol, interval, chart type, studies or status. */
  | { name: 'pane'; pane: PaneInfo }
  /** The active pane changed. */
  | { name: 'active'; id: string }
  /**
   * The visible cells (a maximized pane alone), and the page's size. After a TV layout, `fill`
   * names the panes it made that copy the active one and wait for native's fill: not a pane it
   * brought back from those kept off screen (task 11b).
   */
  | {
      name: 'layout'
      cells: CellRect[]
      maximized: string | null
      viewport: { w: number; h: number }
      fill?: string[]
    }
  /**
   * The grid's workspace as it is now (debounced, at most MAX_SNAPSHOT_CHARS as JSON with
   * `hidden`), and the panes a smaller layout hid, kept off screen (task 11b; absent for none).
   */
  | {
      name: 'snapshot'
      workspace: { [k: string]: JSONValue }
      hidden?: Array<{ [k: string]: JSONValue }>
    }
  /**
   * `load`: the grid's first load failed, and the page cannot show it. `pane`: one pane's error;
   * the others go on. Without either, the error is the page's own, which it goes on after.
   */
  | { name: 'error'; message: string; load?: true; pane?: string }
  /** A link the page was asked to follow: always refused. */
  | { name: 'link'; url: string }
)
export type DomToNative = DomRequest | DomAbort | DomSocketMsg | DomEvent

// Declared here (type-only imports) so DOM entries can type their props.
export interface DomHandle extends DOMImperativeFactory {
  deliver: (batch: JSONValue) => void
}
export type DomEntryProps = {
  bridge: (msg: JSONValue) => Promise<JSONValue>
  dom?: DOMProps
  ref?: Ref<DomHandle>
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isSid = (x: unknown): x is number =>
  Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 999

function isOne(x: unknown): x is NativeToDom {
  if (!isObj(x)) return false
  if (x.kind === 'push') {
    return typeof x.topic === 'string' && x.payload !== undefined && Object.keys(x).length === 3
  }
  if (x.kind !== 'socket' || !isSid(x.sid)) return false
  if (x.event === 'open' || x.event === 'close') return Object.keys(x).length === 3
  return x.event === 'message' && typeof x.data === 'string' && Object.keys(x).length === 4
}

/** The DOM client's check of what the native side delivered, without a schema library. */
export function isNativeToDomBatch(x: unknown): x is NativeToDom[] {
  return Array.isArray(x) && x.every(isOne)
}
