// A time as the TV's screens show it ("Updated 10:42:13"): the phone's option chain istTime
// (openalgo-mobile 77b8a83, src/features/optionchain/model.ts), shared here by the watchlist's
// depth panel and the option chain (Milestone 3, task 3b).
import { istClock } from '~/core/realtime/marketHours'

const two = (n: number) => String(n).padStart(2, '0')

/** `10:42:13` in IST. */
export function istTime(ms: number): string {
  const { hh, mm, ss } = istClock(ms)
  return `${two(hh)}:${two(mm)}:${two(ss)}`
}
