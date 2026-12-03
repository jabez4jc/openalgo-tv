// The screens the chart opens over itself (Milestone 3, tasks 5 and 8; ruling M3-R1): their routes.
// The option chain opens on the active pane's instrument, each part encoded (expo-router hands the
// route its parts decoded, once); with no pane yet, on its default chain.
import type { Href } from 'expo-router'
import type { Inst } from '~/dom/bridge/protocol'

/** The watchlist's route (Milestone 3, task 4). */
export const watchlistHref = '/watchlist' as Href

/** The option chain's route for `inst`, the active pane's instrument; its default for none. */
export function optionChainHref(inst: Inst | null): Href {
  if (inst === null) return '/optionchain' as Href
  const exchange = encodeURIComponent(inst.exchange)
  const symbol = encodeURIComponent(inst.symbol)
  return `/optionchain?exchange=${exchange}&symbol=${symbol}` as Href
}

/** Settings' route: the top bar opens it as every screen over the chart is opened. */
export const settingsHref = '/settings' as Href
