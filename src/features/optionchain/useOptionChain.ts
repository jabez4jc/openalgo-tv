// The option chain's reads (TV design 5.4; Milestone 3, task 7): the underlying's option expiries,
// then the shown expiry's chain with the server's Greeks (`with_greeks`, 10 strikes each side). The
// chain is read when its expiry shows and polled while the screen is active: every 30,000 ms while
// the feed is live (the legs' LTPs come from it), at the polling rate otherwise, and not at all
// while the options exchange is closed (read once). A reply for an expiry or an underlying no
// longer shown never renders, and a failed refresh keeps the rows on screen.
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
import { toDdmmmyy } from '~/market/options/expiry'
import { DEFAULT_STRIKE_COUNT } from '~/market/options/live'
import { ExpirySchema, type OptionChain, OptionChainSchema } from '~/market/options/schemas'
import type { ChainTarget } from '~/market/options/target'
import { chainEveryMs } from './model'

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
  /** Reads again what is missing: the expiries when there is no list or an empty one, else the chain. */
  retry(): void
}

const LOADING: { kind: 'loading' } = { kind: 'loading' }

const messageOf = (e: unknown): string => (e instanceof ApiError ? userMessage(e) : READ_FAILED)
/** What a log line may say of a failure: its kind, never its text. */
const kindOf = (e: unknown): string =>
  e instanceof ApiError ? e.kind : e instanceof Error ? e.name : 'error'

/** A read's outcome, with the request it answered. */
type Held<T> = { key: string; value: T }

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
}

/** One read of the chain `key` names; its reply is dropped once `current()` is false. */
async function readChain(
  d: ChainReads,
  key: string,
  target: ChainTarget,
  code: string,
  current: () => boolean,
): Promise<void> {
  d.seq.sent += 1
  const n = d.seq.sent
  try {
    const chain = await d.api.call(
      'optionchain',
      {
        underlying: target.underlying,
        exchange: target.optionsExchange,
        expiry_date: code,
        strike_count: DEFAULT_STRIKE_COUNT,
        with_greeks: true,
      },
      OptionChainSchema,
    )
    if (!current() || n < d.seq.shown) return
    d.seq.shown = n
    d.set({ key, value: { kind: 'ready', chain, at: Date.now(), refreshFailedAt: null } })
  } catch (e) {
    if (!current() || n < d.seq.shown) return
    const at = Date.now()
    const prev = d.shown()
    const refresh = prev?.key === key && prev.value.kind === 'ready'
    log.info(TAG, `chain ${refresh ? 'refresh' : 'read'} failed: ${kindOf(e)}`)
    d.set((p) =>
      p?.key === key && p.value.kind === 'ready'
        ? { key, value: { ...p.value, refreshFailedAt: at } }
        : { key, value: { kind: 'failed', message: messageOf(e) } },
    )
  }
}

/**
 * The chain of `target` at the expiry `asked` (DD-MMM-YY or DDMMMYY; null for the nearest). The
 * expiries are read once per underlying, the chain once per expiry shown; both again on `retry`.
 */
export function useOptionChain(target: ChainTarget, asked: string | null): OptionChainView {
  const s = useServices()
  const active = useScreenActive()
  const live = useConnection((c) => c.feed) === 'live'
  const { optionsExchange, underlying } = target
  const open = useMarketOpen(optionsExchange)
  const everyMs = chainEveryMs(live, pollNetwork(s.profile.get().restOrigin), open)

  // The expiries: one read per underlying, and one more per retry.
  const [expiryReads, setExpiryReads] = useState(0)
  const [ex, setEx] = useState<Held<ExpiriesRead> | null>(null)
  const expiriesKey = `${optionsExchange}:${underlying}#${expiryReads}`
  useEffect(() => {
    let current = true
    const key = `${optionsExchange}:${underlying}#${expiryReads}`
    const body = { symbol: underlying, exchange: optionsExchange, instrumenttype: 'options' }
    s.api.call('expiry', body, ExpirySchema).then(
      (list) => {
        if (current) setEx({ key, value: { kind: 'ready', list } })
      },
      (e: unknown) => {
        if (!current) return
        log.info(TAG, `expiries read failed: ${kindOf(e)}`)
        setEx({ key, value: { kind: 'failed', message: messageOf(e) } })
      },
    )
    return () => {
      current = false
    }
  }, [s, optionsExchange, underlying, expiryReads])
  const expiries = ex?.key === expiriesKey ? ex.value : LOADING
  const list = expiries.kind === 'ready' ? expiries.list : null
  const expiry = shownExpiry(list, asked)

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
  const reads = useMemo<ChainReads>(
    () => ({ api: s.api, set: setCh, shown: () => held.current, seq }),
    [s, seq],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: `chainReads` is a retry, which reads again
  useEffect(() => {
    if (chainKey === null || code === null) return
    let current = true
    void readChain(reads, chainKey, { optionsExchange, underlying }, code, () => current)
    return () => {
      current = false
    }
  }, [reads, chainKey, code, optionsExchange, underlying, chainReads])

  const chain = chainKey !== null && ch?.key === chainKey ? ch.value : LOADING
  const ready = chain.kind === 'ready'
  useEffect(() => {
    if (!active || everyMs === null || !ready || chainKey === null || code === null) return
    let current = true
    const t = { optionsExchange, underlying }
    const unregister = s.polling.register(
      {
        kind: 'custom',
        intervalMs: () => everyMs,
        run: () => readChain(reads, chainKey, t, code, () => current),
      },
      true,
    )
    return () => {
      current = false
      unregister()
    }
  }, [s, reads, active, everyMs, ready, chainKey, code, optionsExchange, underlying])

  const noList = expiries.kind !== 'ready' || expiries.list.length === 0
  const chainFailed = chain.kind === 'failed'
  const retry = useCallback(() => {
    if (noList) {
      setExpiryReads((n) => n + 1)
      return
    }
    if (chainFailed) setCh(null)
    setChainReads((n) => n + 1)
  }, [noList, chainFailed])

  return useMemo(() => ({ expiries, expiry, chain, retry }), [expiries, expiry, chain, retry])
}
