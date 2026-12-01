// What native's pane menu offers and shows (TV design 5.3, 6.2): the library's chart types and
// registered studies (every built-in, and the trader's OpenScript studies once registered), and
// each pane as native names it in its top bar and menu. Each study on a pane carries the settings
// the TV can change with the remote (task 9a, ruling M2-R14): its numbers, switches, choices and
// colours, at their values now, read from the study's own input descriptor.
// Task 9b: a descriptor is read defensively (an OpenScript study's is compiled from the trader's
// script): an input it cannot read (no label, a choice without options) is left out, and never
// stops the pane's `ready` or `pane` events. A setting the study turns off for now (its
// `activeWhen`, read by the library's own inputStates) says so, with its condition.
import {
  getIndicator,
  hasIndicator,
  INDICATOR_SOURCES,
  type IndicatorApi,
  type IndicatorInput,
  registeredIndicators,
} from 'openalgo-charts'
import {
  type ChartGridCell,
  chartTypeChoices,
  chartTypeLabel,
  inputConditionMet,
  inputStates,
} from 'openalgo-charts/widget'
import {
  type Catalog,
  type ConditionValue,
  type InputCondition,
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_ITEMS,
  MAX_INPUT_OPTIONS,
  MAX_SETTING_TEXT,
  MAX_STUDY_INPUTS,
  type PaneInfo,
  type PaneStudy,
  type StudyInput,
} from '~/dom/bridge/protocol'

/** The bridge schema's limits (dom/bridge/schemas.ts): studies in a catalog, a pane's message. */
const STUDIES_MAX = 512
const MESSAGE_MAX = 200
/** A setting's key and a label, as the schema bounds them. */
const KEY_MAX = 64
const LABEL_MAX = 256

export function catalog(): Catalog {
  return {
    chartTypes: chartTypeChoices().map((id) => ({ id, name: chartTypeLabel(id) })),
    studies: registeredIndicators()
      .slice(0, STUDIES_MAX)
      .map((d) => ({ id: d.id, name: d.name, category: d.category ?? '' })),
  }
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const text = (x: unknown): x is string => typeof x === 'string' && x.length <= MAX_SETTING_TEXT

/** A value a condition compares with, as the bridge carries it. */
const conditionValue = (v: unknown): boolean =>
  typeof v === 'boolean' || finite(v) || (typeof v === 'string' && v.length <= MAX_SETTING_TEXT)

/**
 * A descriptor's condition as the bridge carries it (task 9b): the same data, or null when it is
 * deeper, longer or of another shape than the bridge takes (native then goes by `active` alone).
 */
function conditionOf(c: unknown, depth = 1): InputCondition | null {
  if (depth > MAX_CONDITION_DEPTH || typeof c !== 'object' || c === null) return null
  const o = c as Record<string, unknown>
  for (const op of ['all', 'any'] as const) {
    const list = o[op]
    if (list === undefined) continue
    if (!Array.isArray(list) || list.length > MAX_CONDITION_ITEMS) return null
    const out: InputCondition[] = []
    for (const x of list) {
      const one = conditionOf(x, depth + 1)
      if (one === null) return null
      out.push(one)
    }
    return op === 'all' ? { all: out } : { any: out }
  }
  if (typeof o.key !== 'string' || o.key === '' || o.key.length > KEY_MAX) return null
  for (const op of ['is', 'isNot'] as const) {
    const v = o[op]
    if (v === undefined) continue
    const values = Array.isArray(v) ? v : [v]
    if (values.length > MAX_CONDITION_ITEMS || !values.every(conditionValue)) return null
    const value = (Array.isArray(v) ? [...v] : v) as ConditionValue | ConditionValue[]
    return op === 'is' ? { key: o.key, is: value } : { key: o.key, isNot: value }
  }
  return null
}

/** One input as the TV shows it, at `value`; null for a kind the remote does not change. */
function inputOf(input: IndicatorInput, value: unknown): StudyInput | null {
  const key = input.key
  if (typeof key !== 'string' || key === '' || key.length > KEY_MAX) return null
  // a descriptor compiled from a script may have no label: the row would say nothing
  if (typeof input.label !== 'string' || input.label === '') return null
  const label = input.label.slice(0, LABEL_MAX)
  switch (input.type) {
    case 'number': {
      if (!finite(value)) return null
      return {
        key,
        label,
        kind: 'number',
        value,
        ...(finite(input.min) ? { min: input.min } : {}),
        ...(finite(input.max) ? { max: input.max } : {}),
        ...(finite(input.step) && input.step > 0 ? { step: input.step } : {}),
      }
    }
    case 'boolean':
      return typeof value === 'boolean' ? { key, label, kind: 'boolean', value } : null
    case 'color':
      return text(value) ? { key, label, kind: 'color', value } : null
    case 'select':
    case 'source': {
      const listed: unknown = input.type === 'select' ? input.options : INDICATOR_SOURCES
      if (!Array.isArray(listed)) return null
      const options = listed
        .filter(
          (o): o is { label: string; value: string } =>
            typeof o === 'object' &&
            o !== null &&
            typeof o.label === 'string' &&
            o.label !== '' &&
            text(o.value),
        )
        .slice(0, MAX_INPUT_OPTIONS)
        .map((o) => ({ label: o.label.slice(0, LABEL_MAX), value: o.value }))
      // a value the options do not hold (another study's output) stays as the web set it
      if (!text(value) || !options.some((o) => o.value === value)) return null
      return { key, label, kind: 'choice', value, options }
    }
    default:
      return null
  }
}

/**
 * The settings of a study the TV can change, at their values now: the inputs its descriptor shows
 * for these values (one hidden by a condition is left out), of a kind the remote changes.
 */
export function studyInputs(indicatorId: string, settings: Record<string, unknown>): StudyInput[] {
  if (!hasIndicator(indicatorId)) return []
  const inputs: unknown = getIndicator(indicatorId).inputs
  if (!Array.isArray(inputs)) return []
  const values = { ...settings }
  for (const input of inputs as IndicatorInput[]) {
    if (typeof input?.key === 'string' && !Object.hasOwn(values, input.key)) {
      values[input.key] = input.default
    }
  }
  // whether each input can be changed now, as the library's own settings form decides it
  let states: ReturnType<typeof inputStates> = new Map()
  try {
    states = inputStates(inputs as IndicatorInput[], values)
  } catch {
    // a descriptor the reader cannot take: every input counts as one that can be changed
  }
  const out: StudyInput[] = []
  for (const input of inputs as IndicatorInput[]) {
    // one odd input is left out; the study's others, and its pane, go on
    try {
      if (!inputConditionMet(input.visibleWhen, values as never)) continue
      const one = inputOf(input, values[input.key] ?? input.default)
      if (one === null) continue
      if (states.get(input.key)?.active === false) one.active = false
      const when = input.activeWhen === undefined ? null : conditionOf(input.activeWhen)
      if (when !== null) one.when = when
      out.push(one)
    } catch {
      continue
    }
    if (out.length === MAX_STUDY_INPUTS) break
  }
  return out
}

function studyOf(i: IndicatorApi): PaneStudy {
  let inputs: StudyInput[] = []
  try {
    inputs = studyInputs(i.indicatorId, i.settings())
  } catch {
    // a study being taken down says no settings, and one the TV cannot read shows none
  }
  return { instanceId: i.id, indicatorId: i.indicatorId, name: i.name, inputs }
}

/**
 * A pane's load: loading until its first answer, then ready, empty, or error with its message; a
 * pane that keeps its candles after a refresh failed in its session is stale, with the message.
 */
export type PaneStatus = { status: PaneInfo['status']; message?: string }

export function paneInfo(cell: ChartGridCell, s: PaneStatus): PaneInfo {
  const w = cell.widget
  return {
    id: cell.id,
    symbol: w.symbol(),
    exchange: w.exchange(),
    interval: w.interval(),
    chartType: w.chartType(),
    studies: w.chart.indicators().map(studyOf),
    status: s.status,
    ...((s.status === 'error' || s.status === 'stale') && s.message
      ? { message: s.message.slice(0, MESSAGE_MAX) }
      : {}),
  }
}
