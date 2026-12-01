// What native's pane menu offers and shows (TV design 5.3, 6.2): the library's chart types and
// registered studies (every built-in, and the trader's OpenScript studies once registered), and
// each pane as native names it in its top bar and menu.
import { registeredIndicators } from 'openalgo-charts'
import { type ChartGridCell, chartTypeChoices, chartTypeLabel } from 'openalgo-charts/widget'
import type { Catalog, PaneInfo } from '~/dom/bridge/protocol'

/** The bridge schema's limits (dom/bridge/schemas.ts): studies in a catalog, a pane's message. */
const STUDIES_MAX = 512
const MESSAGE_MAX = 200

export function catalog(): Catalog {
  return {
    chartTypes: chartTypeChoices().map((id) => ({ id, name: chartTypeLabel(id) })),
    studies: registeredIndicators()
      .slice(0, STUDIES_MAX)
      .map((d) => ({ id: d.id, name: d.name, category: d.category ?? '' })),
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
    studies: w.chart
      .indicators()
      .map((i) => ({ instanceId: i.id, indicatorId: i.indicatorId, name: i.name })),
    status: s.status,
    ...((s.status === 'error' || s.status === 'stale') && s.message
      ? { message: s.message.slice(0, MESSAGE_MAX) }
      : {}),
  }
}
