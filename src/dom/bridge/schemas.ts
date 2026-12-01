// Native-only zod schemas for the bridge (DomHost and the gateway). The types they produce live
// in protocol.ts, the one bridge file the DOM bundle may load.
//
// OpenAlgo TV: the grid page's messages only (TV design 6.2): requests, aborts, socket frames and
// the grid's events, each strict (no key the protocol does not name) and bounded. No storage, no
// intent, no tool page. A `snapshot` is at most MAX_SNAPSHOT_CHARS of JSON; a `ready` catalog
// lists at most MAX_CATALOG_STUDIES studies; a pane's study says at most MAX_STUDY_INPUTS of its
// settings (task 9a).
import { z } from 'zod'
import {
  BRIDGE_VERSION,
  CUSTOM_JS_PROBES,
  type DomToNative,
  DROPPED_REASONS,
  type InputCondition,
  type JSONValue,
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_ITEMS,
  MAX_GRID_PANES,
  MAX_INPUT_OPTIONS,
  MAX_SETTING_TEXT,
  MAX_SNAPSHOT_CHARS,
  MAX_STUDY_INPUTS,
  type NativeToDom,
} from './protocol'

export const MAX_PATH = 256
export const MAX_SOCKET_DATA = 65_536
export const MAX_MESSAGE = 500
export const MAX_URL = 2_048
/** A ready event's dropped studies (chart sync design 11.4): the page sends at most this many. */
export const MAX_DROPPED = 256
/** custom_ids' id rule length, and a module or script file name's. */
export const MAX_STUDY_ID = 128
export const MAX_DROPPED_DETAIL = 200
/** The most panes an event names (protocol.ts, where the page reads it too). */
export { MAX_GRID_PANES }
/** The studies a catalog lists: every built-in (113 in openalgo-charts 2.7.5) and OpenScript's. */
export const MAX_CATALOG_STUDIES = 512
/** The chart types a catalog lists. */
export const MAX_CHART_TYPES = 64
/** A pane's message (PaneInfo, with `error`). */
export const MAX_PANE_MESSAGE = 200
/** The studies on one pane. */
export const MAX_PANE_STUDIES = 256
/** A pane id, a study's instance id, an interval or chart type code. */
const MAX_ID = 64
/** A study's or a chart type's name, as the catalog and a pane's menu show it. */
const MAX_NAME = 256

const json: z.ZodType<JSONValue> = z.lazy(() =>
  z.union([
    z.boolean(),
    z.number(),
    z.string(),
    z.null(),
    z.array(json),
    z.record(z.string(), json.optional()),
  ]),
)

// A request body comes from the WebView, so it is bounded and walked iteratively: a recursive
// schema overflows the stack on a deep body and safeParse then throws instead of refusing.
const MAX_BODY_DEPTH = 8
const MAX_BODY_NODES = 1_000
function boundedJson(value: unknown): boolean {
  const stack: Array<[unknown, number]> = [[value, 0]]
  let nodes = 0
  while (stack.length > 0) {
    const [cur, depth] = stack.pop() as [unknown, number]
    if (++nodes > MAX_BODY_NODES || depth > MAX_BODY_DEPTH) return false
    if (cur === null || typeof cur === 'string' || typeof cur === 'boolean') continue
    if (typeof cur === 'number') {
      if (!Number.isFinite(cur)) return false
      continue
    }
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push([item, depth + 1])
      continue
    }
    if (typeof cur === 'object') {
      const proto = Object.getPrototypeOf(cur)
      if (proto !== Object.prototype && proto !== null) return false
      for (const item of Object.values(cur as Record<string, unknown>)) {
        if (item !== undefined) stack.push([item, depth + 1])
      }
      continue
    }
    return false
  }
  return true
}
const requestBody = z.custom<JSONValue>(boundedJson, 'body')

const isPlainObject = (x: unknown): x is Record<string, JSONValue> => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false
  const proto = Object.getPrototypeOf(x)
  return proto === Object.prototype || proto === null
}

/**
 * The grid's workspace, as its JSON text is at most MAX_SNAPSHOT_CHARS long. A snapshot holds
 * drawings, so it is bounded by its text, not its depth; a value JSON cannot write is refused.
 */
const snapshotWorkspace = z.custom<Record<string, JSONValue>>((x) => {
  if (!isPlainObject(x)) return false
  try {
    return JSON.stringify(x).length <= MAX_SNAPSHOT_CHARS
  } catch {
    return false
  }
}, 'workspace')

/**
 * The panes a smaller layout hid (task 11b): at most MAX_GRID_PANES workspace panes, whose JSON is
 * at most MAX_SNAPSHOT_CHARS long.
 */
const snapshotHidden = z.custom<Array<Record<string, JSONValue>>>((x) => {
  if (!Array.isArray(x) || x.length > MAX_GRID_PANES || !x.every(isPlainObject)) return false
  try {
    return JSON.stringify(x).length <= MAX_SNAPSHOT_CHARS
  } catch {
    return false
  }
}, 'hidden')

// A path stays on the API host: absolute, no scheme, no parent step, no empty segment, no backslash.
const path = z
  .string()
  .max(MAX_PATH)
  .refine(
    (p) => p.startsWith('/') && !p.includes('..') && !p.includes('//') && !p.includes('\\'),
    'path',
  )

const v = z.literal(BRIDGE_VERSION)
const sid = z.number().int().min(0).max(999)
const rid = z.number().int().safe().min(0)
const id = z.string().min(1).max(MAX_ID)
/** A size or a place in the page's CSS pixels. */
const px = z.number().finite().min(0)

const socketMsg = z.discriminatedUnion('op', [
  z.strictObject({
    v,
    kind: z.literal('socket'),
    sid,
    op: z.literal('open'),
    url: z.string().max(MAX_URL),
  }),
  z.strictObject({
    v,
    kind: z.literal('socket'),
    sid,
    op: z.literal('send'),
    data: z.string().max(MAX_SOCKET_DATA),
  }),
  z.strictObject({ v, kind: z.literal('socket'), sid, op: z.literal('close') }),
])

const settingText = z.string().max(MAX_SETTING_TEXT)

/** A value a setting's condition compares with: a switch, a finite number or a short text. */
const isConditionValue = (v: unknown): boolean =>
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  (typeof v === 'string' && v.length <= MAX_SETTING_TEXT)

/**
 * A setting's condition (task 9b): data only, each object one of `{key, is}`, `{key, isNot}`,
 * `{all}` or `{any}` and nothing else, at most MAX_CONDITION_DEPTH deep and MAX_CONDITION_ITEMS
 * to a list.
 */
function isCondition(x: unknown, depth = 1): boolean {
  if (depth > MAX_CONDITION_DEPTH || typeof x !== 'object' || x === null || Array.isArray(x)) {
    return false
  }
  const o = x as Record<string, unknown>
  const keys = Object.keys(o)
  const list = keys.length === 1 ? (o.all ?? o.any) : undefined
  if (list !== undefined) {
    return (
      Array.isArray(list) &&
      list.length <= MAX_CONDITION_ITEMS &&
      list.every((c) => isCondition(c, depth + 1))
    )
  }
  if (keys.length !== 2 || typeof o.key !== 'string' || o.key === '' || o.key.length > MAX_ID) {
    return false
  }
  const op = keys.find((k) => k !== 'key')
  if (op !== 'is' && op !== 'isNot') return false
  const v = o[op]
  return Array.isArray(v)
    ? v.length <= MAX_CONDITION_ITEMS && v.every(isConditionValue)
    : isConditionValue(v)
}
const inputCondition = z.custom<InputCondition>((x) => isCondition(x))

/**
 * A study's setting the TV can change (task 9a): strict, finite and bounded; off for now, and the
 * condition that turns it on, when its study says so (task 9b).
 */
const studyInputBase = {
  key: z.string().min(1).max(MAX_ID),
  label: z.string().max(MAX_NAME),
  active: z.literal(false).optional(),
  when: inputCondition.optional(),
}
const studyInput = z.discriminatedUnion('kind', [
  z.strictObject({
    ...studyInputBase,
    kind: z.literal('number'),
    value: z.number().finite(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    step: z.number().finite().positive().optional(),
  }),
  z.strictObject({ ...studyInputBase, kind: z.literal('boolean'), value: z.boolean() }),
  z.strictObject({
    ...studyInputBase,
    kind: z.literal('choice'),
    value: settingText,
    options: z
      .array(z.strictObject({ label: z.string().max(MAX_NAME), value: settingText }))
      .min(1)
      .max(MAX_INPUT_OPTIONS),
  }),
  z.strictObject({ ...studyInputBase, kind: z.literal('color'), value: settingText }),
])

const paneInfo = z.strictObject({
  id,
  symbol: z.string().max(64),
  exchange: z.string().max(16),
  interval: z.string().max(MAX_ID),
  chartType: z.string().max(MAX_ID),
  studies: z
    .array(
      z.strictObject({
        instanceId: z.string().min(1).max(MAX_STUDY_ID),
        indicatorId: z.string().min(1).max(MAX_STUDY_ID),
        name: z.string().max(MAX_NAME),
        inputs: z.array(studyInput).max(MAX_STUDY_INPUTS).optional(),
      }),
    )
    .max(MAX_PANE_STUDIES),
  status: z.enum(['loading', 'ready', 'empty', 'error', 'stale']),
  message: z.string().max(MAX_PANE_MESSAGE).optional(),
})

const catalog = z.strictObject({
  chartTypes: z.array(z.strictObject({ id, name: z.string().max(MAX_NAME) })).max(MAX_CHART_TYPES),
  studies: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(MAX_STUDY_ID),
        name: z.string().max(MAX_NAME),
        category: z.string().max(MAX_ID),
      }),
    )
    .max(MAX_CATALOG_STUDIES),
})

const gridReady = z.strictObject({
  panes: z.array(paneInfo).min(1).max(MAX_GRID_PANES),
  active: id,
  csp: z.boolean(),
  indicators: z.number().int().min(0),
  // Chart sync (design 11.4, 11.6): for the sync line's list and the diagnostics only.
  dropped: z
    .array(
      z.strictObject({
        pane: id,
        id: z.string().min(1).max(MAX_STUDY_ID),
        reason: z.enum(DROPPED_REASONS),
        file: z.string().min(1).max(MAX_STUDY_ID).optional(),
        detail: z.string().max(MAX_DROPPED_DETAIL).optional(),
      }),
    )
    .max(MAX_DROPPED),
  settingsRefused: z.array(id).max(MAX_GRID_PANES).optional(),
  customJs: z.enum(CUSTOM_JS_PROBES).optional(),
  catalog,
  gridLines: z.boolean().optional(),
})

const cellRect = z.strictObject({ id, x: px, y: px, w: px, h: px })

const eventMsg = z.discriminatedUnion('name', [
  z.strictObject({ v, kind: z.literal('event'), name: z.literal('loaded') }),
  z.strictObject({ v, kind: z.literal('event'), name: z.literal('ready'), info: gridReady }),
  z.strictObject({ v, kind: z.literal('event'), name: z.literal('pane'), pane: paneInfo }),
  z.strictObject({ v, kind: z.literal('event'), name: z.literal('active'), id }),
  z.strictObject({
    v,
    kind: z.literal('event'),
    name: z.literal('layout'),
    cells: z.array(cellRect).max(MAX_GRID_PANES),
    maximized: id.nullable(),
    viewport: z.strictObject({ w: px, h: px }),
    fill: z.array(id).max(MAX_GRID_PANES).optional(),
  }),
  z.strictObject({
    v,
    kind: z.literal('event'),
    name: z.literal('snapshot'),
    workspace: snapshotWorkspace,
    hidden: snapshotHidden.optional(),
  }),
  z.strictObject({
    v,
    kind: z.literal('event'),
    name: z.literal('error'),
    message: z.string().max(MAX_MESSAGE),
    load: z.literal(true).optional(),
    pane: id.optional(),
  }),
  z.strictObject({
    v,
    kind: z.literal('event'),
    name: z.literal('link'),
    url: z.string().max(MAX_URL),
  }),
])

export const DomToNativeSchema: z.ZodType<DomToNative> = z.discriminatedUnion('kind', [
  z.strictObject({
    v,
    kind: z.literal('request'),
    rid,
    method: z.enum(['GET', 'POST', 'PUT', 'DELETE']),
    path,
    query: z.record(z.string(), z.string()).optional(),
    body: requestBody.optional(),
  }),
  z.strictObject({ v, kind: z.literal('abort'), rid }),
  socketMsg,
  eventMsg,
])

export const NativeToDomBatchSchema: z.ZodType<NativeToDom[]> = z.array(
  z.union([
    z.strictObject({ kind: z.literal('socket'), sid, event: z.enum(['open', 'close']) }),
    z.strictObject({
      kind: z.literal('socket'),
      sid,
      event: z.literal('message'),
      data: z.string(),
    }),
    z.strictObject({ kind: z.literal('push'), topic: z.string(), payload: json }),
  ]),
)

/** Parses a WebView message and never throws: any exception becomes a refusal. */
export function parseDomToNative(
  raw: unknown,
): { success: true; data: DomToNative } | { success: false } {
  try {
    const r = DomToNativeSchema.safeParse(raw)
    return r.success ? { success: true, data: r.data } : { success: false }
  } catch {
    return { success: false }
  }
}
