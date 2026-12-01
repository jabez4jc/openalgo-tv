// What native's pane menu offers and shows (TV design 5.3, 6.2): the library's chart types and
// registered studies (every built-in, and the trader's OpenScript studies once registered), and
// each pane as native names it in its top bar and menu. Each study on a pane carries the settings
// the TV can change with the remote (task 9a, ruling M2-R14): its numbers, switches, choices and
// colours, at their values now, read from the study's own input descriptor.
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
} from 'openalgo-charts/widget'
import {
  type Catalog,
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

/** One input as the TV shows it, at `value`; null for a kind the remote does not change. */
function inputOf(input: IndicatorInput, value: unknown): StudyInput | null {
  const key = input.key
  if (key === '' || key.length > KEY_MAX) return null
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
      const options = (input.type === 'select' ? input.options : INDICATOR_SOURCES)
        .filter((o) => text(o.value))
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
  const out: StudyInput[] = []
  for (const input of getIndicator(indicatorId).inputs) {
    if (!inputConditionMet(input.visibleWhen, settings as never)) continue
    const one = inputOf(input, settings[input.key] ?? input.default)
    if (one !== null) out.push(one)
    if (out.length === MAX_STUDY_INPUTS) break
  }
  return out
}

function studyOf(i: IndicatorApi): PaneStudy {
  let settings: Record<string, unknown> = {}
  try {
    settings = i.settings()
  } catch {
    // a study being taken down says no settings
  }
  return {
    instanceId: i.id,
    indicatorId: i.indicatorId,
    name: i.name,
    inputs: studyInputs(i.indicatorId, settings),
  }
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
