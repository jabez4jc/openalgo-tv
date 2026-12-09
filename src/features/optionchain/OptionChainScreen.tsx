// The option chain (Milestone 3, task 8; TV design 5.4, the UX bar 5.0; written for the TV, it
// stands for the phone's screens/OptionChainScreen.tsx): `/optionchain`, pushed over the chart from
// the bottom row's Option chain, on the active pane's underlying (else NIFTY on NFO).
// - Top to bottom inside the safe area: the header (Underlying, the live spot, the view), the
//   expiry row, the column head, the ladder of 21 strikes with the spot's row, 7 rows on screen,
//   the footer (PCR, the OI, when it was read), and the hint line.
// - The ladder is windowed by hand, a row at a time: only the rows on screen and one either side are
//   mounted, so only their legs hold quotes (at most 18). Its items are `ladderItems` of the chain's
//   own spot, so the spot's row and the ATM follow the chain's reads and a tick of the underlying
//   (the header's spot, live at mode 2) renders no strike row.
// - The focus on the ladder is kept as a strike and a side. After each chain read the window is
//   placed from that strike's new row, moving the least; a strike no longer listed gives the focus
//   to the nearest strike's same side. A new chain (the first, another expiry or underlying, Try
//   again) gives it to the ATM call, its row in the middle. A problem's one button takes it. A
//   focus is moved by making its element again, preferred (the watchlist's pattern); an ask is
//   spent once the focus has moved after its element was made, so an element made again later
//   (its row scrolled back) never pulls the focus from where the remote left it. While the picker
//   is open nothing behind it asks for the focus: a chain that lands then asks no leg for it.
// - A new chain's ATM leg asks for the focus only while the remote has not moved since the chain
//   was asked for (task 8b): a move of the D-pad anywhere on the screen (a key after which the
//   focus changed; a key that moves nothing is none, final review (h)) spends the ask, and the
//   chain that lands then keeps the focus where the remote put it; its ATM leg is still the
//   ladder's destination, so Down from the expiries lands on it. OK is not a move. The ATM leg is
//   its call, or its put when the strike lists no call.
//   The rule holds whichever the app hears first (task 9a): the key comes through the remote's
//   event and the focus through the element's, by different paths, so a key heard within
//   FOCUS_THEN_KEY_MS after a focus on another element than an open ask's is that focus's key, a
//   move. A focus the ask's own element takes is no move, nor is a key long after a focus.
//   The window starts once the focus is drawn (task 9b, from task 9a's review): the first commit
//   after a focus stamps it again, so a slow render on the TV (its own state changes) cannot push
//   the key that moved the focus out of it. A commit more than FOCUS_DRAWN_MS after the focus is
//   not the focus's own, and a key ends the wait for one.
// - The Menu key reaches the screen's header (ruling M3-R3, Claude's, task 9b, from the owner's TV:
//   11 presses of Up from the ATM leg to the expiries of a 20-strike chain), as it reaches the top
//   bar on the chart: the shown expiry's pill takes the focus, or Underlying while no pill shows;
//   never while the picker is open. It moves the focus, so a chain that lands after it keeps it.
//   The ask names that pill (fix round 1): OK on another pill later shows its expiry and makes no
//   pill again, so the pressed pill keeps the focus until the new chain's ATM leg asks for it.
// - The ladder is a focus guide: its destination is the focused leg's view while that view is on
//   the tree (none otherwise, so Android's nearest leg), so Down from the expiries lands on it; it
//   keeps Left and Right in it, so Left on a call and Right on a put stay on the ladder (the leg
//   hint's 'Left/Right: call or put'), and Up and Down leave it.
// - Loading shows the screen's layout (the header, empty pills, empty rows), never a spinner. A
//   problem is one sentence and one button: no expiries, Change underlying; a failed read or no
//   strikes, Try again; the button takes the focus by the ATM leg's rule (final review (i)). A
//   refresh that fails keeps the rows and the footer says so.
// - The hint line says only what is true (task 8b): Down from the header names the expiries while
//   their pills show, Down from an expiry the strikes while the ladder shows, else the problem's
//   one button below, else nothing of Down.
// - The header is bounded (task 8b): Underlying gives up width, its words ending in an ellipsis,
//   so a 40-character underlying never pushes the spot or the view off the screen.
// - OK on a leg opens it in the chart's active pane (pickForChart, the grid kept: ruling M3-R2) and
//   goes back, once; Back closes the picker when it is open, else goes back with no pick.
// - The screen keeps the TV awake (its own tag) while a chain shows or is read, not over a problem.
// - Charting only: no Buy, no Sell, no ticket, nothing that could place an order.
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  type HostInstance,
  StyleSheet,
  TVFocusGuideView,
  type TVRemoteEvent,
  useTVEventHandler,
  View,
} from 'react-native'
import { createScreenTicker, monotonicNow } from '~/core/realtime/ticker'
import { LIVE_EVERY_MS, useLiveQuote } from '~/core/realtime/useLive'
import { QuoteTickerContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useWatchlists, type WatchlistsState, type WebList } from '~/core/watchlists/contract'
import type { Inst } from '~/dom/bridge/protocol'
import { pickForChart } from '~/features/chart'
import { underlyingOf } from '~/market/options/live'
import type { ChainLeg, OptionChain } from '~/market/options/schemas'
import {
  type ChainTarget,
  chainTargetOf,
  DEFAULT_TARGET,
  INDEX_OPTION_UNDERLYINGS,
  pickerTargets,
} from '~/market/options/target'
import { fmtPct, fmtPrice, fmtSigned, signOf } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { dayText, focus, spacing } from '~/ui/tokens'
import { centredFirstRow, firstShownAround } from '~/ui/tv/rowWindow'
import { Screen } from '~/ui/tv/Screen'
import { useScreenSize } from '~/ui/tv/screenSize'
import { TvButton } from '~/ui/tv/TvButton'
import { useKeepAwake } from '~/ui/tv/useKeepAwake'
import { WindowedRows } from '~/ui/tv/WindowedRows'
import {
  CHAIN_COPY,
  CHAIN_HINT,
  type DownTo,
  LADDER_HEAD,
  type LadderShown,
  type LadderView,
  STRIKE_HEAD,
} from './copy'
import { ExpiryRow, expiryCode } from './ExpiryRow'
import {
  CHAIN_ROWS,
  CHAIN_TEXT,
  type ChainFit,
  HALF_PADDING,
  HEADER,
  LADDER_COL_GAP,
  LADDER_ROW_GAP,
  LADDER_ROW_H,
  MONITOR_FIT,
  STRIKE_COL,
  TIZEN_TV_FIT,
  TIZEN_TV_SIDES,
  TV_FIT,
} from './layout'
import {
  footerLine,
  type LadderItem,
  ladderItems,
  nearestStrike,
  noExpiries,
  noStrikes,
  OPTION_CHAIN_KEEP_AWAKE_TAG,
  refreshFailed,
  strikeId,
} from './model'
import {
  type LegFocus,
  type LegView,
  type RowAsk,
  RowFrame,
  type Side,
  SpotRow,
  StrikeRow,
} from './StrikeRow'
import { targetKey, UnderlyingPicker } from './UnderlyingPicker'
import { useOptionChain } from './useOptionChain'

const NO_ITEMS: readonly LadderItem[] = []
const NO_EXPIRIES: readonly string[] = []
const NO_ASK: RowAsk = { askSide: null, askN: 0, askOpen: false }

/** The index underlyings, in the phone's order: NSE's on NFO, then BSE's on BFO. */
const INDEX_TARGETS: readonly ChainTarget[] = (
  Object.entries(INDEX_OPTION_UNDERLYINGS) as [string, readonly string[]][]
).flatMap(([ex, list]) =>
  list.flatMap((u) => {
    const t = chainTargetOf(ex, u)
    return t === null ? [] : [t]
  }),
)
const INDEX_KEYS = new Set(INDEX_TARGETS.map(targetKey))

/** Where the focus is, for the hint line. */
type Spot = 'underlying' | 'view' | 'expiry' | 'leg' | 'retry' | 'change'
/** The element made again, preferred, to take the focus; each ask has a new, larger `n`. */
type Ask =
  | { kind: 'leg'; id: string; side: Side; n: number }
  | { kind: 'underlying'; n: number }
  | { kind: 'problem'; n: number }
  /** The pill of the expiry shown when it was asked (`code`, as `expiryCode`): it keeps the ask. */
  | { kind: 'expiry'; code: string; n: number }
/** The focused leg: its strike and side, and the first row shown when it took the focus. */
type Anchor = { id: string; strike: number; side: Side; firstRow: number }
/** A half's key among the views on the tree. */
const viewKey = (id: string, side: Side) => `${id}:${side}`
/** A problem: its sentence and its one button. */
type Problem = { message: string; button: 'retry' | 'change' }
/** The remote's keys that move the focus (a key down; Android sends 1 for its key up). */
const MOVES = new Set(['up', 'down', 'left', 'right'])
const isMove = (e: TVRemoteEvent) =>
  MOVES.has(e.eventType) && !(e.eventKeyAction !== undefined && Number(e.eventKeyAction) === 1)
/**
 * How soon after a focus a move key may be the one that moved it, in ms: the key and the focus reach
 * JS by different paths (the remote's event, the element's), so either may come first (task 9a).
 */
export const FOCUS_THEN_KEY_MS = 250
/**
 * How long after a focus its own render may still be drawn on the 32-bit TV, in ms: the first commit
 * within it stamps the focus again (task 9b); a later one is another change's.
 */
export const FOCUS_DRAWN_MS = 1_000
/** A leg's half, as an element of the screen. */
const legElement = (id: string, side: Side) => `leg:${id}:${side}`
/** An expiry's pill, as an element of the screen. */
const expiryElement = (code: string) => `expiry:${code}`
/** The element of the screen an ask makes preferred. */
const askedElement = (a: Ask) =>
  a.kind === 'leg' ? legElement(a.id, a.side) : a.kind === 'expiry' ? expiryElement(a.code) : a.kind

/** A chain's ATM leg: its call, or its put when the strike lists no call; its row in the middle. */
function atmLegOf(ladder: { items: readonly LadderItem[]; atmIndex: number }, rows: number) {
  const atm = ladder.items[ladder.atmIndex]
  if (atm?.kind !== 'row') return null
  const side: Side = atm.row.ce !== null ? 'ce' : 'pe'
  const first = centredFirstRow(ladder.atmIndex, rows, ladder.items.length)
  return { id: strikeId(atm.row.strike), strike: atm.row.strike, side, first }
}

/** The web watchlist the trader last showed, else the first; null while the lists load. */
function shownList({ view, shown }: WatchlistsState): WebList | null {
  if (view.kind !== 'lists') return null
  return view.lists.find((l) => l.id === shown) ?? view.lists[0] ?? null
}

export function OptionChainScreen({ from }: { from: Inst | null }) {
  const router = useRouter()
  const active = useScreenActive()
  const watchlists = useWatchlists()
  // one ticker for the screen: the legs and the header's spot are told of their ticks together, one
  // commit per window, not each on its own trailing timer (final review; the watchlist's way)
  const [ticker] = useState(() => createScreenTicker(LIVE_EVERY_MS))
  useEffect(() => {
    ticker.revive()
    return () => ticker.dispose()
  }, [ticker])

  const [target, setTarget] = useState<ChainTarget>(
    () => (from && chainTargetOf(from.exchange, from.symbol)) ?? DEFAULT_TARGET,
  )
  const [asked, setAsked] = useState<string | null>(null)
  const [view, setView] = useState<LadderView>('price')
  // the chain at the screen's size: Monitor's shows 20 rows and both views, so no view to switch
  // Android TV has no screen size; Samsung's TV size fills the width (TIZEN_TV_FIT)
  const size = useScreenSize()?.size
  const fit: ChainFit = size === 'monitor' ? MONITOR_FIT : size === 'tv' ? TIZEN_TV_FIT : TV_FIT
  const rows = fit.rows
  const shown: LadderShown = fit.both ? 'both' : view
  const [picker, setPicker] = useState(false)
  const [pickerHint, setPickerHint] = useState<string>(CHAIN_HINT.pickerField)
  const v = useOptionChain(target, asked, fit.strikes)
  const { optionsExchange, underlying } = target

  const chain = v.chain.kind === 'ready' ? v.chain.chain : null
  const ladder = useMemo(
    () => (chain === null ? null : ladderItems(chain.chain, chain.underlying_ltp)),
    [chain],
  )
  const items = ladder?.items ?? NO_ITEMS
  const index = useMemo(() => {
    const m = new Map<string, number>()
    items.forEach((it, i) => {
      if (it.kind === 'row') m.set(strikeId(it.row.strike), i)
    })
    return m
  }, [items])

  const problem: Problem | null =
    v.expiries.kind === 'failed'
      ? { message: v.expiries.message, button: 'retry' }
      : v.expiries.kind === 'ready' && v.expiries.list.length === 0
        ? { message: noExpiries(underlying), button: 'change' }
        : v.chain.kind === 'failed'
          ? { message: v.chain.message, button: 'retry' }
          : chain !== null && chain.chain.length === 0 && v.expiry !== null
            ? { message: noStrikes(underlying, v.expiry), button: 'retry' }
            : null
  // a TV left on all day: awake while a chain shows or is read, never over a problem
  useKeepAwake(OPTION_CHAIN_KEEP_AWAKE_TAG, active && problem === null)

  // ── the focus ──
  const [ask, setAsk] = useState<Ask>({ kind: 'underlying', n: 1 })
  const askRef = useRef(ask)
  askRef.current = ask
  /** The `n` of the last ask whose element has been made. */
  const made = useRef(0)
  useLayoutEffect(() => {
    made.current = ask.n
  }, [ask])
  /** Every ask up to this `n` is spent: an element of it made from now on is not preferred. */
  const [spent, setSpent] = useState(0)
  const spentRef = useRef(0)
  /** A D-pad key went down and no focus has arrived since: a move, if the focus now changes. */
  const movePending = useRef(false)
  /** The ATM leg (and a problem's button) may still take the focus: the remote has not moved. */
  const atmFocus = useRef(true)
  /**
   * The last focus to arrive, when (a monotonic time), unless it was an open ask's own element
   * taking the focus it asked for: a move key heard just after it is its key (task 9a).
   */
  const lastFocus = useRef<number | null>(null)
  /** The last focus waits for its render to be drawn, to be stamped again then (task 9b). */
  const drawnWait = useRef(false)
  /**
   * A focus arrived on one of the screen's elements (`el`, as `askedElement` names it): it changed,
   * so a pending key was a move.
   */
  const spend = useCallback((el: string) => {
    const n = made.current
    const a = askRef.current
    const asked = a.n > spentRef.current && el === askedElement(a)
    spentRef.current = Math.max(spentRef.current, n)
    setSpent((s) => Math.max(s, n))
    if (movePending.current) atmFocus.current = false
    movePending.current = false
    lastFocus.current = asked ? null : monotonicNow()
    drawnWait.current = !asked
  }, [])
  // The first commit after a focus: the window starts again once its render is drawn (task 9b).
  useLayoutEffect(() => {
    if (!drawnWait.current) return
    drawnWait.current = false
    const at = lastFocus.current
    if (at === null) return
    const now = monotonicNow()
    if (now - at <= FOCUS_DRAWN_MS) lastFocus.current = now
  })
  const open = ask.n > spent
  const [spot, setSpot] = useState<Spot>('underlying')
  const spotRef = useRef(spot)
  spotRef.current = spot
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const anchorRef = useRef(anchor)
  anchorRef.current = anchor
  /** Each half's view on the tree, by `viewKey`. */
  const legViews = useRef(new Map<string, HostInstance>())
  /**
   * The anchor's view while it is on the tree: the ladder's focus destination, so Down from the
   * expiries lands on the focused leg. Never a view that has left the tree (a refresh dropped its
   * strike, or it was made again): Android finds no view for it, and the ladder would take no
   * focus.
   */
  const [anchorView, setAnchorView] = useState<HostInstance | null>(null)
  /** The anchor moves, and the destination with it: its half's view now, else as it arrives. */
  const placeAnchor = useCallback((a: Anchor | null) => {
    setAnchor(a)
    setAnchorView(a === null ? null : (legViews.current.get(viewKey(a.id, a.side)) ?? null))
  }, [])
  const onLegView = useCallback<LegView>((id, side, el, on) => {
    const key = viewKey(id, side)
    const views = legViews.current
    if (on) views.set(key, el)
    else if (views.get(key) === el) views.delete(key)
    else return
    const a = anchorRef.current
    if (a !== null && viewKey(a.id, a.side) === key) setAnchorView(on ? el : null)
  }, [])
  /**
   * The next chain places the focus on its ATM leg (the first, a new expiry or underlying, a
   * retry), and `atmFocus`: that leg asks for the focus too, until the remote moves.
   */
  const atmNext = useRef(true)
  const askAtm = useCallback(() => {
    atmNext.current = true
    atmFocus.current = true
    movePending.current = false
    // a focus before the ask moved nothing since it
    lastFocus.current = null
  }, [])
  // A move of the remote while the screen is in front: an ATM leg not yet made asks for nothing.
  // A key is a move only once the focus changes after it (the next focus to arrive): Up on
  // Underlying with nothing above it moves nothing and spends nothing (final review (h)).
  const activeNow = useRef(active)
  activeNow.current = active
  const onRemote = useCallback((e: TVRemoteEvent) => {
    if (!activeNow.current || !isMove(e)) return
    drawnWait.current = false
    const at = lastFocus.current
    if (at !== null && monotonicNow() - at <= FOCUS_THEN_KEY_MS) {
      // the focus this key moved was heard first: a move (task 9a)
      atmFocus.current = false
      movePending.current = false
      lastFocus.current = null
      return
    }
    movePending.current = true
  }, [])
  useTVEventHandler(onRemote)

  // The window follows the focused leg's strike, or the nearest one when its strike is gone; a
  // chain with no leg focused yet shows its ATM row in the middle.
  const strikes = useMemo(
    () => items.flatMap((it) => (it.kind === 'row' ? [it.row.strike] : [])),
    [items],
  )
  const focusStrike =
    anchor === null
      ? null
      : index.has(anchor.id)
        ? anchor.strike
        : nearestStrike(strikes, anchor.strike)
  const focusAt = focusStrike === null ? undefined : index.get(strikeId(focusStrike))
  // the spot's row beside the focused leg is shown with it, so Up or Down reaches the strike past it
  const isSpot = useCallback((r: number) => items[r]?.kind === 'spot', [items])
  const firstRow =
    anchor !== null && focusAt !== undefined
      ? firstShownAround(focusAt, anchor.firstRow, rows, items.length, isSpot)
      : ladder !== null
        ? centredFirstRow(Math.max(0, ladder.atmIndex), rows, items.length)
        : 0

  // What the stable handlers read: this render's ladder and window.
  const now = useRef({ index, firstRow, count: items.length, optionsExchange, isSpot, rows })
  now.current = { index, firstRow, count: items.length, optionsExchange, isSpot, rows }

  /** The leg `id`'s `side` takes the focus, its row placed from `first`. */
  const focusLeg = useCallback(
    (id: string, strike: number, side: Side, first: number) => {
      placeAnchor({ id, strike, side, firstRow: first })
      setAsk((a) => ({ kind: 'leg', id, side, n: a.n + 1 }))
    },
    [placeAnchor],
  )
  const focusUnderlying = useCallback(() => {
    setAsk((a) => ({ kind: 'underlying', n: a.n + 1 }))
  }, [])
  const focusExpiry = useCallback((code: string) => {
    setAsk((a) => ({ kind: 'expiry', code, n: a.n + 1 }))
  }, [])

  // Each chain read: a new chain's ATM call takes the focus; a refresh keeps the focused leg, or
  // gives its side of the nearest strike the focus when its strike is gone.
  useEffect(() => {
    if (ladder === null) return
    const count = ladder.items.length
    if (atmNext.current) {
      const atm = atmLegOf(ladder, rows)
      if (atm === null) return
      atmNext.current = false
      if (atmFocus.current) focusLeg(atm.id, atm.strike, atm.side, atm.first)
      // the remote moved since the chain was asked for: the focus stays where it put it
      else placeAnchor({ id: atm.id, strike: atm.strike, side: atm.side, firstRow: atm.first })
      atmFocus.current = false
      return
    }
    const a = anchorRef.current
    if (a === null) return
    const at = index.get(a.id)
    if (at !== undefined) {
      // the same leg: the window placed from its new row, kept for the next read
      const first = firstShownAround(at, a.firstRow, rows, count, isSpot)
      if (first !== a.firstRow) placeAnchor({ ...a, firstRow: first })
      return
    }
    const near = nearestStrike(strikes, a.strike)
    if (near === null) return
    const nearAt = index.get(strikeId(near)) ?? 0
    const first = firstShownAround(nearAt, a.firstRow, rows, count, isSpot)
    if (spotRef.current === 'leg') focusLeg(strikeId(near), near, a.side, first)
    else placeAnchor({ id: strikeId(near), strike: near, side: a.side, firstRow: first })
  }, [ladder, index, strikes, isSpot, focusLeg, placeAnchor, rows])

  // The chain leaves the screen (another expiry or underlying): its legs go with it, so the next
  // chain's ATM call takes the focus if a leg had it.
  const chainShown = chain !== null
  useEffect(() => {
    if (!chainShown && spotRef.current === 'leg') askAtm()
  }, [chainShown, askAtm])

  // A problem's one button takes the focus as it comes, as the ATM leg would: only while the remote
  // has not moved since the chain was asked for (final review (i)).
  const problemKey = problem === null ? null : `${problem.button}:${problem.message}`
  useEffect(() => {
    if (problemKey === null) return
    if (!atmFocus.current) return
    setAsk((a) => ({ kind: 'problem', n: a.n + 1 }))
  }, [problemKey])

  // ── leaving ──
  const routerRef = useRef(router)
  routerRef.current = router
  /** OK on a leg or Back was pressed: the screen is on its way back, once. */
  const leaving = useRef(false)
  const leave = useCallback(() => {
    const r = routerRef.current
    if (r.canGoBack()) r.back()
    else r.replace('/')
  }, [])
  const pickerRef = useRef(picker)
  pickerRef.current = picker
  const closePicker = useCallback(() => {
    setPicker(false)
    focusUnderlying()
  }, [focusUnderlying])
  // Back, only while the screen is in front: the picker first, then the chart.
  useEffect(() => {
    if (!active) return
    leaving.current = false
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pickerRef.current) {
        closePicker()
        return true
      }
      if (!leaving.current) {
        leaving.current = true
        leave()
      }
      // a second Back while it goes would leave the app: it is this screen's
      return true
    })
    return () => sub.remove()
  }, [active, leave, closePicker])

  // Menu: the screen's header (ruling M3-R3), the shown expiry's pill, or Underlying while no pill
  // shows; nothing while the picker is open. A move of the focus, as a D-pad key's. The ask names
  // that pill, which keeps it when another expiry is shown later (task 9b fix round 1).
  /** The shown expiry's pill, by its code; null while no pill shows. */
  const pillShown =
    v.expiries.kind === 'ready' && v.expiries.list.length > 0 && v.expiry !== null
      ? expiryCode(v.expiry)
      : null
  const pillNow = useRef(pillShown)
  pillNow.current = pillShown
  const onMenu = useCallback(
    (e: TVRemoteEvent) => {
      if (!activeNow.current || e.eventType !== 'menu') return
      if (e.eventKeyAction !== undefined && Number(e.eventKeyAction) === 1) return
      if (pickerRef.current) return
      atmFocus.current = false
      movePending.current = false
      const pill = pillNow.current
      if (pill !== null) focusExpiry(pill)
      else focusUnderlying()
    },
    [focusExpiry, focusUnderlying],
  )
  useTVEventHandler(onMenu)

  // ── the handlers ──
  const onLegFocus = useCallback<LegFocus>(
    (id, side, strike) => {
      spend(legElement(id, side))
      const s = now.current
      const at = s.index.get(id)
      setSpot('leg')
      if (at === undefined) return
      placeAnchor({
        id,
        strike,
        side,
        firstRow: firstShownAround(at, s.firstRow, s.rows, s.count, s.isSpot),
      })
    },
    [spend, placeAnchor],
  )
  const onLegPress = useCallback(
    (leg: ChainLeg) => {
      if (leaving.current) return
      leaving.current = true
      pickForChart({ exchange: now.current.optionsExchange, symbol: leg.symbol })
      leave()
    },
    [leave],
  )
  const onExpiryFocus = useCallback(
    (e: string) => {
      spend(expiryElement(expiryCode(e)))
      setSpot('expiry')
    },
    [spend],
  )
  const shownCode = v.expiry === null ? null : expiryCode(v.expiry)
  const onExpiryPress = useCallback(
    (e: string) => {
      if (expiryCode(e) === shownCode && ladder !== null) {
        // the expiry shown: its ATM leg, the call or else the put, as a new chain's
        const atm = atmLegOf(ladder, rows)
        if (atm !== null) focusLeg(atm.id, atm.strike, atm.side, atm.first)
        return
      }
      askAtm()
      placeAnchor(null)
      setAsked(e)
    },
    [shownCode, ladder, focusLeg, placeAnchor, askAtm, rows],
  )
  const onPick = useCallback(
    (t: ChainTarget) => {
      setPicker(false)
      focusUnderlying()
      askAtm()
      placeAnchor(null)
      if (targetKey(t) === targetKey(target)) {
        // the chain shown: read again (Try again), as a new open would
        v.retry()
        return
      }
      setAsked(null)
      setTarget(t)
    },
    [target, v, focusUnderlying, placeAnchor, askAtm],
  )
  const onRetry = useCallback(() => {
    askAtm()
    placeAnchor(null)
    v.retry()
  }, [v, placeAnchor, askAtm])

  // The picker's rows: the indices, then the shown watchlist's underlyings not among them.
  const list = shownList(watchlists)
  const watchTargets = useMemo(
    () => pickerTargets(list?.items ?? []).filter((t) => !INDEX_KEYS.has(targetKey(t))),
    [list],
  )

  // ── the ladder's rows ──
  const legAsk = ask.kind === 'leg' ? ask : null
  // A leg asks for the focus only while the picker is closed, as Underlying and a problem's button
  // do: on the TV a view made preferred takes the focus at once, which the picker's trap does not
  // stop, so a chain landing behind the open picker would take the focus from it.
  const legAskOpen = legAsk !== null && legAsk.n > spent && !picker
  const renderRow = useCallback(
    (r: number) => {
      const it = items[r]
      if (it === undefined) return null
      if (it.kind === 'spot') return <SpotRow words={CHAIN_COPY.spot(fmtPrice(it.spot))} />
      const id = strikeId(it.row.strike)
      const rowAsk: RowAsk =
        legAsk !== null && legAsk.id === id
          ? { askSide: legAsk.side, askN: legAsk.n, askOpen: legAskOpen }
          : NO_ASK
      return (
        <StrikeRow
          item={it}
          optionsExchange={optionsExchange}
          view={shown}
          cols={fit.cols}
          {...rowAsk}
          onFocus={onLegFocus}
          onView={onLegView}
          onPress={onLegPress}
        />
      )
    },
    [items, legAsk, legAskOpen, optionsExchange, shown, fit, onLegFocus, onLegView, onLegPress],
  )
  // the same array while the view stays, so Android is sent the destination only when it changes;
  // an empty one (never undefined, which would leave Android's as it was) while the anchor's half
  // is off the tree
  const ladderDestinations = useMemo(() => (anchorView === null ? [] : [anchorView]), [anchorView])
  const rowKey = useCallback(
    (r: number) => {
      const it = items[r]
      return it === undefined ? `gone-${r}` : it.kind === 'spot' ? 'spot' : strikeId(it.row.strike)
    },
    [items],
  )

  const expiriesLoading = v.expiries.kind === 'loading'
  const expiryList = v.expiries.kind === 'ready' ? v.expiries.list : NO_EXPIRIES
  const footer =
    v.chain.kind === 'ready' && chain !== null
      ? v.chain.refreshFailedAt !== null
        ? refreshFailed(v.chain.refreshFailedAt)
        : footerLine(chain.chain, v.chain.at)
      : ''
  // What Down reaches (design 5.0 item 2: a hint is true): from the header, the expiries while
  // their pills show; from an expiry, the strikes while the ladder shows a leg; else the problem's
  // one button below; else nothing.
  const problemDown: DownTo = problem === null ? null : problem.button
  const headerDown: DownTo = expiryList.length > 0 ? 'expiries' : problemDown
  const ladderLegs = useMemo(
    () => items.some((it) => it.kind === 'row' && (it.row.ce !== null || it.row.pe !== null)),
    [items],
  )
  const expiryDown: DownTo = problem === null ? (ladderLegs ? 'strikes' : null) : problemDown
  const hint = picker
    ? pickerHint
    : spot === 'leg'
      ? CHAIN_HINT.leg
      : spot === 'expiry'
        ? CHAIN_HINT.expiry(expiryDown)
        : spot === 'view'
          ? CHAIN_HINT.view[view](headerDown)
          : spot === 'retry'
            ? CHAIN_HINT.retry
            : spot === 'change'
              ? CHAIN_HINT.changeUnderlying
              : CHAIN_HINT.underlying(headerDown, fit.both)
  const underlyingAsked = ask.kind === 'underlying'
  const problemAsked = ask.kind === 'problem'
  const expiryAsk = useMemo(
    () =>
      ask.kind === 'expiry' ? { code: ask.code, n: ask.n, open: ask.n > spent && !picker } : null,
    [ask, spent, picker],
  )

  return (
    <QuoteTickerContext.Provider value={ticker}>
      <Screen sides={size === 'tv' ? TIZEN_TV_SIDES : undefined}>
        <View testID="oc-screen" style={styles.column}>
          <View testID="oc-header" style={[styles.header, { paddingHorizontal: fit.inset.x }]}>
            <TvButton
              key={underlyingAsked ? `underlying#${ask.n}` : 'underlying'}
              testID="oc-underlying"
              label={CHAIN_COPY.underlying(underlying)}
              shrink
              preferred={underlyingAsked && open && !picker}
              onFocus={() => {
                spend('underlying')
                setSpot('underlying')
              }}
              onPress={() => setPicker(true)}
            />
            <HeaderSpot target={target} chain={chain} />
            <View style={styles.space} />
            {fit.both ? null : (
              <TvButton
                testID="oc-view"
                label={CHAIN_COPY.view[view]}
                onFocus={() => {
                  spend('view')
                  setSpot('view')
                }}
                onPress={() => setView((w) => (w === 'price' ? 'greeks' : 'price'))}
              />
            )}
          </View>
          <ExpiryRow
            loading={expiriesLoading}
            expiries={expiryList}
            shown={v.expiry}
            ask={expiryAsk}
            onFocus={onExpiryFocus}
            onPress={onExpiryPress}
          />
          <ColumnHead shown={shown} fit={fit} />
          <View style={[styles.ladder, { height: fit.ladder, width: fit.used.width }]}>
            {problem !== null ? (
              <View style={styles.problem}>
                <Text
                  testID="oc-error"
                  accessibilityRole="alert"
                  numberOfLines={2}
                  style={styles.sentence}
                >
                  {problem.message}
                </Text>
                <TvButton
                  key={problemAsked ? `problem#${ask.n}` : 'problem'}
                  testID={problem.button === 'retry' ? 'oc-retry' : 'oc-change-underlying'}
                  label={
                    problem.button === 'retry' ? CHAIN_COPY.retry : CHAIN_COPY.changeUnderlying
                  }
                  preferred={problemAsked && open && !picker}
                  onFocus={() => {
                    spend('problem')
                    setSpot(problem.button)
                  }}
                  onPress={problem.button === 'retry' ? onRetry : () => setPicker(true)}
                />
              </View>
            ) : ladder === null ? (
              <View
                style={[
                  styles.frames,
                  { paddingHorizontal: fit.inset.x, paddingVertical: fit.inset.y },
                ]}
              >
                {Array.from({ length: rows }, (_, i) => i).map((i) => (
                  <View key={i} style={styles.frameRow}>
                    <RowFrame testID={`oc-frame-${i}`} />
                  </View>
                ))}
              </View>
            ) : (
              <TVFocusGuideView
                testID="oc-ladder-guide"
                destinations={ladderDestinations}
                trapFocusLeft
                trapFocusRight
                style={styles.guide}
              >
                <WindowedRows
                  testID="oc-ladder"
                  rowCount={items.length}
                  rowsShown={rows}
                  firstRow={firstRow}
                  rowHeight={LADDER_ROW_H}
                  itemWidth={fit.half.width}
                  gap={LADDER_ROW_GAP}
                  rowKey={rowKey}
                  renderRow={renderRow}
                />
              </TVFocusGuideView>
            )}
          </View>
          <View style={styles.footerRow}>
            <Text
              testID="oc-footer"
              variant="caption"
              tone="muted"
              numberOfLines={1}
              style={{ paddingHorizontal: fit.inset.x }}
            >
              {footer}
            </Text>
          </View>
          <View style={styles.hintRow}>
            <Text testID="oc-hint" variant="caption" tone="muted" numberOfLines={1}>
              {hint}
            </Text>
          </View>
          {picker ? (
            <View style={styles.pickerPlace}>
              <UnderlyingPicker
                indices={INDEX_TARGETS}
                watchlist={watchTargets}
                onPick={onPick}
                onHint={setPickerHint}
              />
            </View>
          ) : null}
        </View>
      </Screen>
    </QuoteTickerContext.Provider>
  )
}

/** The header's spot: live at mode 2 on the underlying the chain names, else the chain's own. */
function HeaderSpot({ target, chain }: { target: ChainTarget; chain: OptionChain | null }) {
  const inst =
    chain === null ? null : underlyingOf(target.underlying, target.optionsExchange, chain, [])
  if (chain === null) return <SpotWords ltp={undefined} prev={undefined} />
  if (inst === null) {
    return <SpotWords ltp={chain.underlying_ltp} prev={chain.underlying_prev_close} />
  }
  return (
    <LiveSpot
      exchange={inst.exchange}
      symbol={inst.symbol}
      ltp={chain.underlying_ltp}
      prev={chain.underlying_prev_close}
    />
  )
}

function LiveSpot(p: { exchange: string; symbol: string; ltp: number; prev: number }) {
  const q = useLiveQuote(p.exchange, p.symbol, 2, LIVE_EVERY_MS)
  return <SpotWords ltp={q?.ltp ?? p.ltp} prev={p.prev} />
}

/** The spot's price, and its change on the day (from the chain's previous close) in its colour. */
function SpotWords({ ltp, prev }: { ltp: number | undefined; prev: number | undefined }) {
  const change = ltp !== undefined && prev !== undefined && prev > 0 ? ltp - prev : undefined
  const pct = change !== undefined && prev !== undefined ? (change / prev) * 100 : undefined
  const dir = signOf(change)
  const { c, scheme } = useTheme()
  // change text is the day text colour (4.5:1 in both themes), one day colour app-wide (final
  // review (j))
  const tone = dir > 0 ? dayText[scheme].profit : dir < 0 ? dayText[scheme].loss : c.mutedForeground
  return (
    <View style={styles.spot}>
      <Text testID="oc-spot" numberOfLines={1} style={styles.spotPrice}>
        {fmtPrice(ltp)}
      </Text>
      {change === undefined ? null : (
        <Text testID="oc-spot-change" numberOfLines={1} style={{ color: tone }}>
          {`${fmtSigned(change)} (${fmtPct(pct)})`}
        </Text>
      )}
    </View>
  )
}

/** The columns' names over the ladder, in its columns' places. */
function ColumnHead({ shown, fit }: { shown: LadderShown; fit: ChainFit }) {
  const words = LADDER_HEAD[shown]
  const outerToInner = fit.cols
  const innerToOuter = [...outerToInner].reverse()
  const cell = (w: string, width: number, align: 'right' | 'left' | 'center') => (
    <Text
      key={w}
      variant="caption"
      tone="muted"
      numberOfLines={1}
      style={[styles.headCell, { width, textAlign: align }]}
    >
      {w}
    </Text>
  )
  return (
    <View
      testID="oc-head"
      style={[styles.head, { width: fit.used.width, paddingHorizontal: fit.inset.x }]}
    >
      <View style={styles.headHalf}>
        {words.map((w, i) => cell(w, outerToInner[i] as number, 'right'))}
      </View>
      {cell(STRIKE_HEAD, STRIKE_COL, 'center')}
      <View style={styles.headHalf}>
        {[...words].reverse().map((w, i) => cell(w, innerToOuter[i] as number, 'left'))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  column: { flex: 1, gap: CHAIN_ROWS.gap },
  header: {
    height: CHAIN_ROWS.header,
    flexDirection: 'row',
    alignItems: 'center',
    gap: HEADER.gap,
  },
  space: { flex: 1 },
  spot: { flexDirection: 'row', alignItems: 'baseline', gap: HEADER.spotGap },
  spotPrice: { fontSize: CHAIN_TEXT.header, fontWeight: '700', fontVariant: ['tabular-nums'] },
  head: { height: CHAIN_ROWS.head, alignSelf: 'center', flexDirection: 'row' },
  headHalf: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'row',
    gap: LADDER_COL_GAP,
    paddingHorizontal: HALF_PADDING.x + focus.ringWidth,
  },
  headCell: { fontSize: CHAIN_TEXT.head },
  ladder: { alignSelf: 'center' },
  guide: { flex: 1 },
  frames: { flex: 1, gap: LADDER_ROW_GAP },
  frameRow: { height: LADDER_ROW_H },
  problem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  sentence: { textAlign: 'center' },
  footerRow: { height: CHAIN_ROWS.footer, justifyContent: 'center' },
  hintRow: { height: CHAIN_ROWS.hint, justifyContent: 'center' },
  pickerPlace: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: CHAIN_ROWS.hint + CHAIN_ROWS.gap,
    left: 0,
  },
})
