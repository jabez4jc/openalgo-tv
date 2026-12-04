// Each pane's session (task 7b, rulings M2-R8 and M2-R11), read from the calendars native pushes
// (calendars.ts): whether its market is open now and when that next changes (its bar countdown
// follows it), whether an empty tail read should have found candles, and whether its session ran
// since its history last answered (a failed refresh after the close is a problem only then).
//
// The owner's TV, 1 December 2026 before the 09:15 open: the broker's snapshot of NIFTY's last
// price came with no trade time the page could use, openalgo-charts bucketed it at the clock
// (openalgo-live.ts `_tickTime`) and opened a candle at 08:25 IST. Every tail refresh after it was
// anchored on that candle (data-controller.ts `_refreshWindow`, `refreshWindowBars: 5`), so it asked
// history for 1 December alone, which has no candles before the open, and the library reported
// each empty answer as a failure (data-controller.ts:317). The live builder now buckets a tick by
// its session as OpenAlgo web's /trading does, and has no bucket for one outside it
// (liveCandles.ts), so no such candle forms, and a pane polls every 30 s while shown, as the web.
import { marketStatusAt, tryResolveInterval } from 'openalgo-charts'
import type { SessionCalendars } from './calendars'

type Instrument = { readonly symbol: string; readonly exchange: string }

/**
 * How long after a session opens or closes a page looks at it again: by then history has the
 * bar that closed (openalgo-charts waits 2.5 s before its own bar-close repair).
 */
export const SESSION_SETTLE_MS = 5_000
/** The longest a page goes without looking at its panes' sessions again. */
export const SESSION_LOOK_MAX_MS = 3_600_000

/** A pane's market now: in its regular session or not, and when that next changes (UTC s). */
export type SessionNow = { open: boolean; changesAt: number | null }

const ALWAYS: SessionNow = Object.freeze({ open: true, changesAt: null })

/**
 * The instrument's market at `nowSec`. The pre-open and the hours after the close are not the
 * session: history has no candles there. An exchange without a calendar, or a calendar that
 * cannot answer, is always open, as before there was a calendar.
 */
export function sessionNow(
  calendars: SessionCalendars | null,
  inst: Instrument,
  nowSec: number,
): SessionNow {
  const source = calendars?.(inst) ?? null
  if (source === null) return ALWAYS
  try {
    const status = marketStatusAt(source, nowSec)
    if (status === null) return ALWAYS
    return { open: status.phase === 'regular', changesAt: status.changesAt }
  } catch {
    return ALWAYS
  }
}

/**
 * Whether a tail read of `req` should have found candles: its window, up to now, holds a session bar
 * that has closed. In the first bar of a session it does not, and a broker whose history holds
 * only closed candles rightly answers with none (fix round 1). A window without both ends, an
 * interval without a fixed length, an exchange without a calendar, or a calendar that cannot answer
 * is taken to hold closed bars, as before.
 */
export function completedBarIn(
  calendars: SessionCalendars | null,
  req: Instrument & { readonly interval: string; readonly from?: number; readonly to?: number },
  nowSec: number,
): boolean {
  const bucketing = tryResolveInterval(req.interval)?.bucketing
  if (bucketing?.mode !== 'interval' || req.from === undefined || req.to === undefined) return true
  const source = calendars?.(req) ?? null
  if (source?.phaseSpans === undefined) return true
  // a bar that opened at or before `last` has closed by now
  const last = Math.min(req.to, nowSec) - bucketing.seconds
  if (last < req.from) return false
  try {
    const spans = source.phaseSpans(req.from, last + 1)
    return spans.length === 0 || spans.some((s) => s.phase === 'regular')
  } catch {
    return true
  }
}

/**
 * Whether the instrument's regular session ran at any time from `fromSec` to `toSec` (UTC s): a
 * pane whose history answered after its session closed holds every candle that session made. An
 * exchange without a calendar, or a calendar that cannot answer, is taken to have run.
 */
export function sessionRanBetween(
  calendars: SessionCalendars | null,
  inst: Instrument,
  fromSec: number,
  toSec: number,
): boolean {
  const source = calendars?.(inst) ?? null
  if (source?.phaseSpans === undefined) return true
  if (!(toSec > fromSec)) return false
  try {
    return source.phaseSpans(fromSec, toSec).some((s) => s.phase === 'regular')
  } catch {
    return true
  }
}

/**
 * How long until a page looks at its panes' sessions again: SESSION_SETTLE_MS after the soonest
 * change still ahead, and never longer than SESSION_LOOK_MAX_MS (a clock that jumps, a WebView
 * that slept).
 */
export function nextLookMs(changesAt: readonly (number | null)[], nowMs: number): number {
  let soonest = Number.POSITIVE_INFINITY
  for (const at of changesAt) if (at !== null && at < soonest) soonest = at
  const wait = Math.max(0, soonest * 1000 - nowMs) + SESSION_SETTLE_MS
  return Math.min(SESSION_LOOK_MAX_MS, wait)
}
