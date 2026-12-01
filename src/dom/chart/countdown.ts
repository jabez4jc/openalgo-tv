// The bar countdown outside the session (task 11a). The owner's TV at 20:19 IST on 1 December 2026:
// an NFO pane's price scale counted down to a bar's close (00:10:22) in a session that had closed
// at 15:30. openalgo-charts 2.7.5 draws the countdown row wherever it is switched on (the chart's
// `_barCountdownOptions` reads no calendar), so the page switches it off, through the chart's
// published `setAxisChromeOptions`, while the pane's market is closed by the calendars native
// pushes, and on again in session. Only a chart whose countdown the web turned on is touched.
//
// The chart's state (`getState().axisChrome`) then says off, so a snapshot the TV keeps (task 10)
// is given the web's countdown back (`keepCountdowns`): the kept chart counts down in its next
// session, and the TV never changes a setting the trader did not.
import type { Chart } from 'openalgo-charts'
import type { JSONValue } from '~/dom/bridge/protocol'

export type Countdowns = {
  /** The chart's countdown follows its market: off while it is closed, the web's in session. */
  follow(chart: Chart, open: boolean): void
  /** Whether the page has switched the chart's countdown off. */
  hidden(chart: Chart): boolean
}

export function createCountdowns(): Countdowns {
  const off = new WeakSet<Chart>()
  return {
    follow(chart, open) {
      if (open) {
        if (!off.delete(chart)) return
        chart.setAxisChromeOptions({ barCountdown: true })
        return
      }
      if (off.has(chart) || chart.axisChromeOptions().barCountdown !== true) return
      off.add(chart)
      chart.setAxisChromeOptions({ barCountdown: false })
    },
    hidden: (chart) => off.has(chart),
  }
}

type Obj = { [k: string]: JSONValue }
const isObj = (v: JSONValue | undefined): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * A grid workspace (as `getWorkspace` gives it, made JSON) with the countdown on again in each of
 * `panes`, where the page has it off: in the pane's chart state, and in its flat settings when
 * they name it. Changed in place.
 */
export function keepCountdowns(workspace: Obj, panes: ReadonlySet<string>): void {
  if (panes.size === 0 || !Array.isArray(workspace.panes)) return
  for (const pane of workspace.panes) {
    if (!isObj(pane) || typeof pane.id !== 'string' || !panes.has(pane.id)) continue
    const chart = pane.chart
    if (isObj(chart)) {
      const chrome = isObj(chart.axisChrome) ? chart.axisChrome : {}
      chart.axisChrome = { ...chrome, barCountdown: true }
    }
    const settings = pane.settings
    if (isObj(settings) && Object.hasOwn(settings, 'axisChrome.barCountdown')) {
      settings['axisChrome.barCountdown'] = true
    }
  }
}
