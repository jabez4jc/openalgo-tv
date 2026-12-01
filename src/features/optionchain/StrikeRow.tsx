// One strike of the ladder (Milestone 3, task 8; TV design 5.4; written for the TV, it stands for
// the phone's components/StrikeRow.tsx): the call's half, the strike, and the put's half, each half
// focusable with the app's large ring and gentle grow. The call's side reads outer to inner (OI, IV,
// Change, LTP), the put's mirrors it, around a 96 dp strike column; the ATM strike is marked, and
// the half in the money (calls below the spot, puts above it) is shaded.
// - Each half holds its leg's mode-1 quote while the screen is in front, and merges its tick into
//   the leg (`mergeLeg`) only while the feed is live: the LTP and the change follow the tick. While
//   the feed is not live the half shows the chain poll's values and holds no polling consumer.
// - `memo`'d on its row, its ask and the view (each a plain value): the screen's handlers are the
//   same every render, so a tick of the underlying, or a move of the focus, renders no strike row.
// - Each half tells the screen when its view arrives on the tree and leaves it (`onView`), so the
//   ladder's focus destination is always a view on the tree.
// - Nothing here places an order: OK opens the leg's chart.
import { memo, useCallback, useState } from 'react'
import { type HostInstance, StyleSheet, View } from 'react-native'
import { LIVE_EVERY_MS, useLiveQuote } from '~/core/realtime/useLive'
import { useConnection } from '~/core/services/connection'
import { mergeLeg } from '~/market/options/live'
import type { ChainLeg } from '~/market/options/schemas'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { focus } from '~/ui/tokens'
import { lineOf } from '~/ui/tv/box'
import { Focusable } from '~/ui/tv/Focusable'
import { legCells, strikeText } from './cells'
import type { LadderView } from './copy'
import { CHAIN_TEXT, HALF_PADDING, LADDER_COL_GAP, LADDER_COLS, STRIKE_COL } from './layout'
import { type LadderRow, strikeId } from './model'

export type Side = 'ce' | 'pe'

/** A half took the focus: its strike and its side. */
export type LegFocus = (id: string, side: Side, strike: number) => void

/**
 * A half's view arrived on the tree (`on`) or left it: the screen keeps the views on the tree, so
 * the ladder's focus destination (the focused leg's view) is never one Android cannot find.
 */
export type LegView = (id: string, side: Side, view: HostInstance, on: boolean) => void

/**
 * The half asked to take the focus (`askSide`, null for none): made again for each `askN`, and
 * preferred while the ask is open (`askOpen`). Plain values, so the row's memo sees no change
 * while the ask stays as it was.
 */
export type RowAsk = { askSide: Side | null; askN: number; askOpen: boolean }

const OUTER_TO_INNER = LADDER_COLS
const INNER_TO_OUTER = [...LADDER_COLS].reverse()

export const StrikeRow = memo(function StrikeRow({
  item,
  optionsExchange,
  view,
  askSide,
  askN,
  askOpen,
  onFocus,
  onView,
  onPress,
}: RowAsk & {
  item: LadderRow
  optionsExchange: string
  view: LadderView
  onFocus: LegFocus
  onView: LegView
  onPress: (leg: ChainLeg) => void
}) {
  const { c } = useTheme()
  const { row, atm, ceItm, peItm } = item
  const id = strikeId(row.strike)
  const half = (side: Side, leg: ChainLeg | null, itm: boolean) => {
    if (leg === null) return <View style={[styles.half, styles.none]} />
    const asked = askSide === side
    return (
      <Half
        key={asked ? `${side}#${askN}` : side}
        leg={leg}
        side={side}
        strike={row.strike}
        optionsExchange={optionsExchange}
        view={view}
        itm={itm}
        preferred={asked && askOpen}
        onFocus={onFocus}
        onView={onView}
        onPress={onPress}
      />
    )
  }
  return (
    <View style={styles.row}>
      {half('ce', row.ce, ceItm)}
      <View
        testID={`oc-strike-${id}`}
        style={[styles.strike, atm ? { backgroundColor: c.primary } : null]}
      >
        {atm ? <View testID={`oc-atm-${id}`} /> : null}
        <Text
          numberOfLines={1}
          style={[
            styles.strikeText,
            atm ? { color: c.primaryForeground, fontWeight: '700' } : null,
          ]}
        >
          {strikeText(row.strike)}
        </Text>
      </View>
      {half('pe', row.pe, peItm)}
    </View>
  )
})

/** One leg: its live LTP while the feed is live, its four cells, and OK to open its chart. */
const Half = memo(function Half({
  leg,
  side,
  strike,
  optionsExchange,
  view,
  itm,
  preferred,
  onFocus,
  onView,
  onPress,
}: {
  leg: ChainLeg
  side: Side
  strike: number
  optionsExchange: string
  view: LadderView
  itm: boolean
  preferred: boolean
  onFocus: LegFocus
  onView: LegView
  onPress: (leg: ChainLeg) => void
}) {
  const { c, trade } = useTheme()
  const live = useConnection((s) => s.feed) === 'live'
  // mode 1 (the LTP), no polling consumer: while the feed is not live the chain poll prices it
  const q = useLiveQuote(optionsExchange, leg.symbol, 1, LIVE_EVERY_MS, false)
  const shown = live ? mergeLeg(leg, q) : leg
  const cells = legCells(shown, view)
  // decided as it is made, never after (TvButton's rule: a flag turned on later is a requestFocus)
  const [pref] = useState(preferred)
  // its view, told to the screen as it arrives on the tree and as it leaves (made again, or its row
  // gone): a stable callback, so it is told once each way
  const report = useCallback(
    (el: HostInstance | null) => {
      if (el === null) return undefined
      onView(strikeId(strike), side, el, true)
      return () => onView(strikeId(strike), side, el, false)
    },
    [onView, strike, side],
  )
  const id = `oc-${side}-${strikeId(strike)}`
  const ordered = side === 'ce' ? cells : [...cells].reverse()
  const widths = side === 'ce' ? OUTER_TO_INNER : INNER_TO_OUTER
  return (
    <Focusable
      ref={report}
      testID={id}
      preferred={pref}
      onFocus={() => onFocus(strikeId(strike), side, strike)}
      onPress={() => onPress(shown)}
      restBorderColor="transparent"
      style={[styles.half, { backgroundColor: itm ? c.muted : c.card }]}
    >
      {ordered.map((cell, i) => (
        <Text
          key={cell.key}
          testID={`${id}-${cell.key}`}
          numberOfLines={1}
          style={[
            styles.cell,
            {
              width: widths[i],
              textAlign: side === 'ce' ? 'right' : 'left',
              color: cell.dir > 0 ? trade.profit : cell.dir < 0 ? trade.loss : c.cardForeground,
            },
          ]}
        >
          {cell.text}
        </Text>
      ))}
    </Focusable>
  )
})

/** The spot's own row between the strikes around it: the chain's last read of the underlying. */
export function SpotRow({ words }: { words: string }) {
  const { c } = useTheme()
  return (
    <View testID="oc-spot-row" style={styles.spotRow}>
      <View style={[styles.spotLine, { backgroundColor: c.ring }]} />
      <Text variant="caption" numberOfLines={1} style={[styles.spotText, { color: c.foreground }]}>
        {words}
      </Text>
      <View style={[styles.spotLine, { backgroundColor: c.ring }]} />
    </View>
  )
}

/** A row's place while the chain is read: the same frames, empty (design 5.0, no spinner). */
export function RowFrame({ testID }: { testID: string }) {
  const { c } = useTheme()
  return (
    <View testID={testID} style={styles.row}>
      <View style={[styles.half, styles.frame, { backgroundColor: c.card }]} />
      <View style={styles.strike} />
      <View style={[styles.half, styles.frame, { backgroundColor: c.card }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'stretch' },
  half: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: LADDER_COL_GAP,
    paddingHorizontal: HALF_PADDING.x,
    paddingVertical: HALF_PADDING.y,
    borderRadius: 8,
  },
  none: { borderWidth: focus.ringWidth, borderColor: 'transparent' },
  frame: { borderWidth: focus.ringWidth, borderColor: 'transparent' },
  cell: {
    fontSize: CHAIN_TEXT.value,
    lineHeight: lineOf(CHAIN_TEXT.value),
    fontVariant: ['tabular-nums'],
  },
  strike: {
    width: STRIKE_COL,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  strikeText: {
    fontSize: CHAIN_TEXT.value,
    lineHeight: lineOf(CHAIN_TEXT.value),
    fontVariant: ['tabular-nums'],
  },
  spotRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  spotLine: { flex: 1, height: 2, borderRadius: 1 },
  spotText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
})
