// The option chain's reads (TV design 5.4; Milestone 3, task 7): the underlying's option expiries,
// then the shown expiry's chain with the server's Greeks (`with_greeks`, 10 strikes each side). The
// chain is read when its expiry shows and polled while the screen is active: every 30,000 ms while
// the feed is live (the legs' LTPs come from it), at the polling rate otherwise, and not at all
// while the options exchange is closed (read once). A reply for an expiry or an underlying no
// longer shown never renders, and a failed refresh keeps the rows on screen.
//
// The list of expiries is kept fresh as the phone's data.ts keeps it, for a screen that can stay
// open for days (keep-awake): while the screen is active it is read again once stale (after
// EXPIRY_FRESH_MS, at the IST midnight, when the server drops the day's expiry, and every
// EXPIRY_EMPTY_RECHECK_MS while empty, as during the server's morning reload), when the options
// exchange opens, and behind the chain on Try again. The list and the chain stay on screen
// meanwhile; a new nearest expiry then shows as any switch of expiry does.
//
// Milestone 3, task 8 (from task 7's review), so the reads keep the screen's pace on a 32-bit TV:
// - Every read of a chain belongs to its key (exchange, underlying, expiry) and lands while that
//   key shows: a change of the poll's rate (the feed to polling, the market closing) never throws
//   away a reply that is out. A key no longer shown, an underlying no longer shown and the screen
//   going abort what is out, so a dropped reply is never parsed and holds no read-lane slot.
// - A refresh that keeps failing logs its first failure and its recovery, not one line a poll.
// - The poll registered again (the screen shown again, the market's open, the feed's change) reads
//   at once when the last good read is older than its interval, unless a read is out.
// - A re-read of the list during the server's morning rebuild that lists none, or drops the
//   expiry shown while it is still to come, keeps the shown list and reads it again
//   EXPIRY_EMPTY_RECHECK_MS later.
// Task 8b (from task 8's review): an empty re-read never replaces a list that has expiries, even
// once the shown expiry's cut-off has passed; a list without the shown expiry replaces it only once
// that cut-off has passed (the server's day change), whether or not its chain still reads. The
// trader's own Try again takes a list that has expiries as the server gives it.
// Final review (k): a list held back for dropping the shown expiry shows once that expiry's chain
// has failed 3 reads in a row, so a chain that no longer reads is not polled and failing for days.
//
// Written for the TV: it stands for the phone's hooks/useOptionChain.ts, hooks/useChainFeed.ts and
// market/options/data.ts (openalgo-mobile 77b8a83), which read through TanStack Query.
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { pollNetwork } from '~/core/config/urlRules'
import type { Api } from '~/core/http/api'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { useMarketOpen } from '~/market/chart/marketOpen'
import { expiryInstantMs, toDdmmmyy } from '~/market/options/expiry'
import { ExpirySchema, type OptionChain, OptionChainSchema } from '~/market/options/schemas'
import type { ChainTarget } from '~/market/options/target'
import { chainEveryMs, EXPIRY_EMPTY_RECHECK_MS, expiriesStaleAt } from './model'

const TAG = 'optionchain'

/** A failed read's sentence when the server gave none (the phone's ErrorState). */
export const READ_FAILED = 'Something went wrong.'

export type ExpiriesRead =
  | { kind: 'loading' }
  /** DD-MMM-YY, nearest first; empty when the underlying has none listed. */
  | { kind: 'ready'; list: string[] }
  | { kind: 'failed'; message: string }

export type ChainRead =
  | { kind: 'loading' }
  /** `at`: when this chain was read; `refreshFailedAt`: when a later read failed, while it shows. */
  | { kind: 'ready'; chain: OptionChain; at: number; refreshFailedAt: number | null }
  | { kind: 'failed'; message: string }

export type OptionChainView = {
  expiries: ExpiriesRead
  /** The expiry shown: the one asked for while the list holds it, else the nearest; null with no list. */
  expiry: string | null
  chain: ChainRead
  /**
   * Reads again what is missing: the expiries when there is no list or an empty one (loading
   * meanwhile), else the chain, with the list read again behind it (still shown).
   */
  retry(): void
}

const LOADING: { kind: 'loading' } = { kind: 'loading' }

const messageOf = (e: unknown): string => (e instanceof ApiError ? userMessage(e) : READ_FAILED)
const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError'
/** What a log line may say of a failure: its kind, never its text. */
const kindOf = (e: unknown): string =>
  e instanceof ApiError ? e.kind : e instanceof Error ? e.name : 'error'

/** A read's outcome, with the request it answered. */
type Held<T> = { key: string; value: T }
/** The expiries' outcome, and when a list is read again: null with none, or while it is read. */
type HeldList = Held<ExpiriesRead> & { staleAt: number | null }

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((e, i) => e === b[i])

/** The list's own form of the expiry asked for (either form), else the nearest. */
function shownExpiry(list: readonly string[] | null, asked: string | null): string | null {
  if (list === null) return null
  const code = asked === null ? null : toDdmmmyy(asked)
  const picked = code === null ? undefined : list.find((e) => toDdmmmyy(e) === code)
  return picked ?? list[0] ?? null
}

type ChainReads = {
  api: Pick<Api, 'call'>
  set: Dispatch<SetStateAction<Held<ChainRead> | null>>
  /** The chain on screen now, for the log line's word. */
  shown: () => Held<ChainRead> | null
  /** Each read's number, and the newest one shown: an older reply never replaces a newer one. */
  seq: { sent: number; shown: number }
  /** The reads out now, by key: a poll registered again reads nothing more while one is out. */
  out: Map<string, number>
  /** The key whose refresh is failing: its first failure and its recovery are logged, once. */
  failing: { key: string | null }
  /** The key whose reads fail, and how many in a row (final review (k)). */
  fails: { key: string | null; n: number }
  /** Hears each failed read of `key`, with the number in a row. */
  failedInRow: (key: string, n: number) => void
}

/**
 * One read of the chain `key` names, aborted with `signal` (the key no longer shown, the screen
 * gone); its reply is dropped once `current()` is false.
 */
async function readChain(
  d: ChainReads,
  key: string,
  target: ChainTarget,
  code: string,
  strikes: number,
  current: () => boolean,
  signal: AbortSignal | undefined,
): Promise<void> {
  d.seq.sent += 1
  const n = d.seq.sent
  d.out.set(key, (d.out.get(key) ?? 0) + 1)
  try {
    const chain = await d.api.call(
      'optionchain',
      {
        underlying: target.underlying,
        exchange: target.optionsExchange,
        expiry_date: code,
        strike_count: strikes,
        with_greeks: true,
      },
      OptionChainSchema,
      { signal },
    )
    if (!current() || n < d.seq.shown) return
    d.seq.shown = n
    if (d.failing.key === key) {
      d.failing.key = null
      log.info(TAG, 'chain refresh recovered')
    }
    if (d.fails.key === key) d.fails.n = 0
    d.set({ key, value: { kind: 'ready', chain, at: Date.now(), refreshFailedAt: null } })
  } catch (e) {
    if (!current() || n < d.seq.shown || isAbort(e)) return
    const at = Date.now()
    const prev = d.shown()
    const refresh = prev?.key === key && prev.value.kind === 'ready'
    // a refresh that keeps failing says so once, not every poll (the log keeps 500 lines)
    if (!refresh) log.info(TAG, `chain read failed: ${kindOf(e)}`)
    else if (d.failing.key !== key) {
      d.failing.key = key
      log.info(TAG, `chain refresh failed: ${kindOf(e)}`)
    }
    d.set((p) =>
      p?.key === key && p.value.kind === 'ready'
        ? { key, value: { ...p.value, refreshFailedAt: at } }
        : { key, value: { kind: 'failed', message: messageOf(e) } },
    )
    if (d.fails.key === key) d.fails.n += 1
    else {
      d.fails.key = key
      d.fails.n = 1
    }
    d.failedInRow(key, d.fails.n)
  } finally {
    const left = (d.out.get(key) ?? 1) - 1
    if (left > 0) d.out.set(key, left)
    else d.out.delete(key)
  }
}

/**
 * Whether a re-read `list` is to be read again rather than replace the list on screen, which has
 * expiries and shows `shown`: a list without any expiry, always (the server's morning rebuild, or
 * a moment's glitch, never blanks the screen); one without `shown` while its cut-off is still to
 * come, unless the trader asked (Try again). Once its cut-off has passed, `shown` is let go.
 */
function heldBack(
  list: readonly string[],
  shown: string,
  optionsExchange: string,
  now: number,
  asked: boolean,
): boolean {
  if (list.length === 0) return true
  if (asked) return false
  const code = toDdmmmyy(shown)
  if (code === null || list.some((e) => toDdmmmyy(e) === code)) return false
  const until = expiryInstantMs(code, optionsExchange)
  return until !== null && until > now
}

/** Failed chain reads in a row after which an expiry the latest list dropped is let go. */
export const DROPPED_EXPIRY_FAILS = 3

/**
 * The chain of `target` at the expiry `asked` (DD-MMM-YY or DDMMMYY; null for the nearest). The
 * expiries are read per underlying and again whenever the list goes stale while the screen is
 * active, the chain once per expiry shown and then polled; both again on `retry`.
 */
export function useOptionChain(
  target: ChainTarget,
  asked: string | null,
  /** Strikes either side of the ATM, as many as the screen's rows hold (layout.ts chainFit). */
  strikes: number,
): OptionChainView {
  const s = useServices()
  const active = useScreenActive()
  const live = useConnection((c) => c.feed) === 'live'
  const { optionsExchange, underlying } = target
  const open = useMarketOpen(optionsExchange)
  const everyMs = chainEveryMs(live, pollNetwork(s.profile.get().restOrigin), open)

  // The expiries: one read per underlying, one more per retry, and one each time the list goes
  // stale while the screen is active. A list stays shown while it is read again.
  const [expiryReads, setExpiryReads] = useState(0)
  const [ex, setEx] = useState<HeldList | null>(null)
  const heldList = useRef(ex)
  useEffect(() => {
    heldList.current = ex
  }, [ex])
  const expiriesKey = `${optionsExchange}:${underlying}`
  /** The expiry on screen, for a re-read of the list. */
  const onScreen = useRef<{ expiry: string | null }>({ expiry: null })
  /** The next read of the list is the trader's Try again. */
  const byTrader = useRef(false)
  /**
   * The latest list held back because it drops the expiry shown while that is still to come: it
   * shows once the shown expiry's chain has failed DROPPED_EXPIRY_FAILS reads in a row (final
   * review (k)).
   */
  const dropped = useRef<{ key: string; list: string[] } | null>(null)
  /** The shown chain's failed reads in a row, as readChain counts them. */
  const fails = useRef<{ key: string | null; n: number }>({ key: null, n: 0 }).current
  const letDroppedGo = useCallback(() => {
    const d = dropped.current
    if (d === null) return
    dropped.current = null
    fails.key = null
    fails.n = 0
    setEx({
      key: d.key,
      value: { kind: 'ready', list: d.list },
      staleAt: expiriesStaleAt(d.list, Date.now()),
    })
  }, [fails])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `expiryReads` is a read again
  useEffect(() => {
    let current = true
    const ctl = new AbortController()
    const asked = byTrader.current
    byTrader.current = false
    const key = `${optionsExchange}:${underlying}`
    const body = { symbol: underlying, exchange: optionsExchange, instrumenttype: 'options' }
    s.api.call('expiry', body, ExpirySchema, { signal: ctl.signal }).then(
      (list) => {
        if (!current) return
        const now = Date.now()
        const p = heldList.current
        const kept = p?.key === key && p.value.kind === 'ready' ? p.value : null
        const shown = onScreen.current
        if (
          kept !== null &&
          kept.list.length > 0 &&
          shown.expiry !== null &&
          heldBack(list, shown.expiry, optionsExchange, now, asked)
        ) {
          // the server's morning rebuild: the list on screen stays, and is read again soon
          if (list.length > 0) {
            // ... unless the shown expiry's chain already fails: then the nearest listed one
            dropped.current = { key, list }
            const code = toDdmmmyy(shown.expiry)
            if (fails.key === `${key}:${code}` && fails.n >= DROPPED_EXPIRY_FAILS) {
              letDroppedGo()
              return
            }
          }
          setEx({ key, value: kept, staleAt: now + EXPIRY_EMPTY_RECHECK_MS })
          return
        }
        dropped.current = null
        const staleAt = expiriesStaleAt(list, now)
        setEx((was) =>
          was?.key === key && was.value.kind === 'ready' && sameList(was.value.list, list)
            ? { key, value: was.value, staleAt }
            : { key, value: { kind: 'ready', list }, staleAt },
        )
      },
      (e: unknown) => {
        if (!current || isAbort(e)) return
        const p = heldList.current
        const kept = p?.key === key && p.value.kind === 'ready' ? p.value : null
        log.info(TAG, `expiries ${kept ? 'refresh' : 'read'} failed: ${kindOf(e)}`)
        setEx(
          kept
            ? { key, value: kept, staleAt: expiriesStaleAt(kept.list, Date.now()) }
            : { key, value: { kind: 'failed', message: messageOf(e) }, staleAt: null },
        )
      },
    )
    return () => {
      // another underlying, a read again, or the screen gone: what is out is no one's
      current = false
      ctl.abort()
    }
  }, [s, optionsExchange, underlying, expiryReads])
  const expiries = ex?.key === expiriesKey ? ex.value : LOADING
  const list = expiries.kind === 'ready' ? expiries.list : null
  const expiry = shownExpiry(list, asked)

  /** Reads the shown list again, keeping it on screen; none while it is being read. */
  const readListAgain = useCallback(() => {
    setEx((p) => (p === null || p.staleAt === null ? p : { ...p, staleAt: null }))
    setExpiryReads((n) => n + 1)
  }, [])
  const staleAt = ex?.key === expiriesKey ? ex.staleAt : null
  useEffect(() => {
    if (!active || staleAt === null) return
    const id = setTimeout(readListAgain, Math.max(0, staleAt - Date.now()))
    return () => clearTimeout(id)
  }, [active, staleAt, readListAgain])
  // The options exchange opening: a list read before it (during the server's morning reload,
  // say) is stale now.
  const wasOpen = useRef(open)
  useEffect(() => {
    const opened = open && !wasOpen.current
    wasOpen.current = open
    if (!opened) return
    const now = Date.now()
    setEx((p) =>
      p === null || p.staleAt === null || p.staleAt <= now ? p : { ...p, staleAt: now },
    )
  }, [open])

  // The chain: one read when its expiry shows, one more per retry, and the poll while it shows.
  const code = expiry === null ? null : (toDdmmmyy(expiry) ?? expiry)
  const chainKey = code === null ? null : `${optionsExchange}:${underlying}:${code}`
  const [chainReads, setChainReads] = useState(0)
  const [ch, setCh] = useState<Held<ChainRead> | null>(null)
  const held = useRef(ch)
  useEffect(() => {
    held.current = ch
  }, [ch])
  const seq = useRef({ sent: 0, shown: 0 }).current
  const out = useRef(new Map<string, number>()).current
  const failing = useRef<{ key: string | null }>({ key: null }).current
  const reads = useMemo<ChainReads>(
    () => ({
      api: s.api,
      set: setCh,
      shown: () => held.current,
      seq,
      out,
      failing,
      fails,
      failedInRow: (key, n) => {
        const d = dropped.current
        if (n < DROPPED_EXPIRY_FAILS || d === null || !key.startsWith(`${d.key}:`)) return
        const code = key.slice(d.key.length + 1)
        if (d.list.some((e) => toDdmmmyy(e) === code)) return
        letDroppedGo()
      },
    }),
    [s, seq, out, failing, fails, letDroppedGo],
  )
  /** The key shown now, and the mount: a reply lands while its key shows on a mounted screen. */
  const keyNow = useRef(chainKey)
  keyNow.current = chainKey
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const currentFor = useCallback(
    (key: string) => () => mounted.current && keyNow.current === key,
    [],
  )
  /** The reads of the key shown, aborted together once it no longer shows or the screen goes. */
  const abortFor = useRef<{ key: string; ctl: AbortController } | null>(null)
  useEffect(() => {
    if (chainKey === null) return
    const ctl = new AbortController()
    abortFor.current = { key: chainKey, ctl }
    return () => {
      ctl.abort()
      if (abortFor.current?.ctl === ctl) abortFor.current = null
    }
  }, [chainKey])
  const signalFor = useCallback(
    (key: string) => (abortFor.current?.key === key ? abortFor.current.ctl.signal : undefined),
    [],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: `chainReads` is a retry, which reads again
  useEffect(() => {
    if (chainKey === null || code === null) return
    const t = { optionsExchange, underlying }
    void readChain(reads, chainKey, t, code, strikes, currentFor(chainKey), signalFor(chainKey))
  }, [
    reads,
    chainKey,
    code,
    optionsExchange,
    underlying,
    chainReads,
    currentFor,
    signalFor,
    strikes,
  ])

  const chain = chainKey !== null && ch?.key === chainKey ? ch.value : LOADING
  const ready = chain.kind === 'ready'
  onScreen.current = { expiry }
  useEffect(() => {
    if (!active || everyMs === null || !ready || chainKey === null || code === null) return
    const t = { optionsExchange, underlying }
    const run = () =>
      readChain(reads, chainKey, t, code, strikes, currentFor(chainKey), signalFor(chainKey))
    const unregister = s.polling.register({ kind: 'custom', intervalMs: () => everyMs, run }, true)
    // registered again (shown again, the market's open, the feed's change): a read at once when
    // the last good one is older than the interval, and none is out
    const last = held.current
    const lastAt = last?.key === chainKey && last.value.kind === 'ready' ? last.value.at : null
    if (lastAt !== null && Date.now() - lastAt >= everyMs && !out.has(chainKey)) void run()
    // a read that is out stays this key's: a new rate never costs its reply
    return unregister
  }, [
    s,
    reads,
    active,
    everyMs,
    ready,
    chainKey,
    code,
    optionsExchange,
    underlying,
    currentFor,
    signalFor,
    out,
    strikes,
  ])

  const noList = expiries.kind !== 'ready' || expiries.list.length === 0
  const chainFailed = chain.kind === 'failed'
  const retry = useCallback(() => {
    if (noList) {
      setEx(null)
      setExpiryReads((n) => n + 1)
      return
    }
    // the list too: a failing chain can be an expiry the server no longer lists, which the trader's
    // Try again lets go of before its cut-off
    byTrader.current = true
    readListAgain()
    if (chainFailed) setCh(null)
    setChainReads((n) => n + 1)
  }, [noList, chainFailed, readListAgain])

  return useMemo(() => ({ expiries, expiry, chain, retry }), [expiries, expiry, chain, retry])
}
