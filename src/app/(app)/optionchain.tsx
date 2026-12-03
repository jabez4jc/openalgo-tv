// The option chain, `/optionchain?exchange=<EX>&symbol=<SYM>` (TV design 5.4; Milestone 3, task 8):
// pushed over the chart from the bottom row's Option chain, on the active pane's underlying (the
// route's exchange and symbol, as expo-router hands them, decoded once), else NIFTY on NFO. OK on
// a leg opens it in the chart's active pane; Back returns to the chart.
import { useLocalSearchParams } from 'expo-router'
import { OptionChainScreen } from '~/features/optionchain/OptionChainScreen'

const one = (raw: string | string[] | undefined): string | null => {
  const v = Array.isArray(raw) ? raw[0] : raw
  return v === undefined || v === '' ? null : v
}

export default function OptionChainRoute() {
  const p = useLocalSearchParams<{ exchange?: string; symbol?: string }>()
  const exchange = one(p.exchange)
  const symbol = one(p.symbol)
  return (
    <OptionChainScreen from={exchange !== null && symbol !== null ? { exchange, symbol } : null} />
  )
}
