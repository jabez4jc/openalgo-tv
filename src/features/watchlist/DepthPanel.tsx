// The market depth panel beside the tiles (Milestone 3, task 6; TV design 5.2; written for the TV,
// it stands for the phone's src/features/depth/components/DepthPanel.tsx and Ladder.tsx). It
// follows the tile the focus rested on, top to bottom: the name and contract; the status line (the
// sentence on the left, the time of the last update on the right); the ladder, 5 bids and 5 asks
// with quantity bars on one scale for the panel (or, with no book, the one sentence in its place);
// Buy and Sell, the day's totals, over Buy's share of them; Open, High, Low, Prev close, Volume and
// ATP; the circuit limits when the broker sends both. All at the hint line's size.
// - Not focusable, and nothing in it is: Buy and Sell are words for the totals, never a control
//   (charting only; design 2). The remote never stops here.
// - With no symbol: its frame alone while the lists load and before the first rest, or the frame
//   and a sentence that says what to do (an empty list, the focus on the tabs). Never a blank
//   space: the frame's edge reads in light and dark (task 4's review).
import { memo, type ReactNode, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import type { WatchItem } from '~/core/watchlists/contract'
import { fmtOi, fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { outline } from '~/ui/tokens'
import { DEPTH_COPY } from './copy'
import { buyShare, DEPTH_LEVELS, type DepthLine, type LadderRow, ladderRows } from './depth'
import {
  DEPTH_COLUMN_GAP,
  DEPTH_GAP,
  DEPTH_ROWS,
  DEPTH_TEXT,
  depthColumns,
  LADDER_HEIGHT,
  PANEL_EDGE,
  PANEL_PADDING,
  STATS_GAP,
  TOTALS_GAP,
  watchlistLayout,
} from './layout'
import { nameOf } from './model'
import { useDepthPanel } from './useDepthPanel'

const LAYOUT = watchlistLayout()
const [QTY_W = 0, PRICE_W = 0] = depthColumns(LAYOUT.panelInner.width)
/** A side of a level row: its quantity and its price. */
const HALF_W = QTY_W + DEPTH_COLUMN_GAP + PRICE_W
/** A quantity bar's fill: the trade colour, light enough that the words on it stay readable. */
const BAR_OPACITY = 0.3
const LEVELS = Array.from({ length: DEPTH_LEVELS }, (_, i) => i)
const NO_ROWS = { bids: [] as LadderRow[], asks: [] as LadderRow[] }

/** The sentence for each line. */
const SENTENCE: Record<Exclude<DepthLine, null>, string> = {
  index: DEPTH_COPY.index,
  closed: DEPTH_COPY.closed,
  noDepth: DEPTH_COPY.noDepth,
  readFailed: DEPTH_COPY.readFailed,
}

type Props = {
  /** The symbol the focus rested on; null with none to show. */
  item: WatchItem | null
  /** With no symbol: the empty frame (loading, or a rest on its way), or the sentence `none`. */
  idle: 'frame' | 'none'
}

/** `memo`'d: the screen re-renders it only when the rested symbol or the idle state changes. */
export const DepthPanel = memo(function DepthPanel({ item, idle }: Props) {
  const { c, trade, scheme } = useTheme()
  const d = useDepthPanel(item)
  const rows = useMemo(
    () => (d.book === null ? NO_ROWS : ladderRows(d.book, DEPTH_LEVELS)),
    [d.book],
  )
  const frame = [styles.panel, { backgroundColor: c.card, borderColor: outline[scheme] }]

  if (item === null) {
    return (
      <View testID="wl-depth-frame" style={frame}>
        {idle === 'none' ? (
          <View style={styles.middle}>
            <Text
              testID="wl-depth-line"
              variant="caption"
              tone="muted"
              numberOfLines={2}
              style={styles.sentence}
            >
              {DEPTH_COPY.none}
            </Text>
          </View>
        ) : null}
      </View>
    )
  }

  const q = d.quote
  const index = d.line === 'index'
  const { name, detail } = nameOf(item, Date.now())
  const sentence = d.line === null ? null : SENTENCE[d.line]
  const updatedAt = d.at ?? q?.ts ?? null
  const share = buyShare(q?.totalBuyQty, q?.totalSellQty)
  const stats: [string, string, string][][] = [
    [
      ['open', DEPTH_COPY.open, fmtPrice(q?.open)],
      ['high', DEPTH_COPY.high, fmtPrice(q?.high)],
    ],
    [
      ['low', DEPTH_COPY.low, fmtPrice(q?.low)],
      ['close', DEPTH_COPY.prevClose, fmtPrice(q?.close)],
    ],
    // an index has no volume or average price
    ...(index
      ? []
      : [
          [
            ['volume', DEPTH_COPY.volume, fmtQty(q?.volume)],
            ['atp', DEPTH_COPY.atp, fmtPrice(q?.avgPrice)],
          ] as [string, string, string][],
        ]),
  ]
  const circuit =
    q?.lowerCircuit !== undefined && q.upperCircuit !== undefined
      ? DEPTH_COPY.range(fmtPrice(q.lowerCircuit), fmtPrice(q.upperCircuit))
      : null

  return (
    <View testID="wl-depth" style={frame}>
      <Text testID="wl-depth-header" variant="caption" numberOfLines={1} style={styles.header}>
        {`${name} ${detail}`}
      </Text>
      <View style={styles.status}>
        {d.book !== null && sentence !== null ? (
          // over a book only "Market closed" is said, beside the book's time
          <Text
            testID="wl-depth-line"
            variant="caption"
            tone="muted"
            numberOfLines={1}
            style={styles.grow}
          >
            {sentence}
          </Text>
        ) : (
          <View style={styles.grow} />
        )}
        {updatedAt === null ? null : (
          <Text testID="wl-depth-updated" variant="caption" tone="muted" numberOfLines={1}>
            {DEPTH_COPY.updated(updatedAt)}
          </Text>
        )}
      </View>
      <View style={styles.ladder}>
        {d.book === null && sentence !== null ? (
          // the one sentence in the levels' place
          <View style={styles.middle}>
            <Text
              testID="wl-depth-line"
              variant="caption"
              numberOfLines={2}
              style={[styles.sentence, { color: c.cardForeground }]}
            >
              {sentence}
            </Text>
          </View>
        ) : (
          // the levels, or their empty rows while the first book is on its way
          <>
            <View style={styles.level}>
              <Cell width={QTY_W} align="left" muted>
                {DEPTH_COPY.qty}
              </Cell>
              <Cell width={PRICE_W} align="right" muted>
                {DEPTH_COPY.bid}
              </Cell>
              <Cell width={PRICE_W} align="left" muted>
                {DEPTH_COPY.ask}
              </Cell>
              <Cell width={QTY_W} align="right" muted>
                {DEPTH_COPY.qty}
              </Cell>
            </View>
            {LEVELS.map((i) => (
              <View key={i} style={[styles.level, styles.levelRow]}>
                <Side side="bid" i={i} row={rows.bids[i]} colour={trade.buy} />
                <Side side="ask" i={i} row={rows.asks[i]} colour={trade.sell} />
              </View>
            ))}
          </>
        )}
      </View>
      {index ? null : (
        <View style={styles.totals}>
          <View style={styles.totalsLine}>
            <Text testID="wl-depth-buy" variant="caption" numberOfLines={1} style={styles.number}>
              <Text testID="wl-depth-buy-label" variant="caption" style={{ color: trade.buy }}>
                {DEPTH_COPY.buy}
              </Text>
              {` ${fmtQty(q?.totalBuyQty)}`}
            </Text>
            <Text testID="wl-depth-sell" variant="caption" numberOfLines={1} style={styles.number}>
              <Text testID="wl-depth-sell-label" variant="caption" style={{ color: trade.sell }}>
                {DEPTH_COPY.sell}
              </Text>
              {` ${fmtQty(q?.totalSellQty)}`}
            </Text>
          </View>
          <View
            testID="wl-depth-ratio"
            style={[styles.ratio, { backgroundColor: outline[scheme] }]}
          >
            {share === null ? null : (
              <>
                <View
                  testID="wl-depth-ratio-buy"
                  style={[styles.part, { flexGrow: share, backgroundColor: trade.buy }]}
                />
                <View
                  testID="wl-depth-ratio-sell"
                  style={[styles.part, { flexGrow: 1 - share, backgroundColor: trade.sell }]}
                />
              </>
            )}
          </View>
        </View>
      )}
      <View>
        {stats.map((cells) => (
          <View key={cells[0]?.[0]} style={styles.statsRow}>
            {cells.map(([id, label, value]) => (
              <View key={id} style={styles.stat}>
                <Text variant="caption" tone="muted" numberOfLines={1} style={styles.line}>
                  {label}
                </Text>
                <Text
                  testID={`wl-depth-${id}`}
                  variant="caption"
                  numberOfLines={1}
                  style={[styles.line, styles.number]}
                >
                  {value}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
      {circuit === null ? null : (
        <Text testID="wl-depth-circuit" variant="caption" numberOfLines={1} style={styles.number}>
          <Text variant="caption" tone="muted">
            {DEPTH_COPY.circuit}
          </Text>
          {` ${circuit}`}
        </Text>
      )}
    </View>
  )
})

/** A word or a number in one of the level row's columns. */
function Cell({
  width,
  align,
  muted = false,
  testID,
  children,
}: {
  width: number
  align: 'left' | 'right'
  muted?: boolean
  testID?: string
  children: ReactNode
}) {
  return (
    <Text
      testID={testID}
      variant="caption"
      tone={muted ? 'muted' : 'default'}
      numberOfLines={1}
      style={[styles.line, styles.number, { width, textAlign: align }]}
    >
      {children}
    </Text>
  )
}

/**
 * One side of a level: a bid reads quantity then price towards the middle, an ask price then
 * quantity away from it; its bar grows from the middle, in the side's trade colour. A level the
 * book does not have (or a book still on its way) is an empty place.
 */
function Side({
  side,
  i,
  row,
  colour,
}: {
  side: 'bid' | 'ask'
  i: number
  row: LadderRow | undefined
  colour: string
}) {
  if (row === undefined) return <View style={styles.half} />
  const qty = (
    <Cell
      testID={`wl-depth-${side}-qty-${i}`}
      width={QTY_W}
      align={side === 'bid' ? 'left' : 'right'}
    >
      {fmtOi(row.quantity)}
    </Cell>
  )
  const price = (
    <Cell
      testID={`wl-depth-${side}-price-${i}`}
      width={PRICE_W}
      align={side === 'bid' ? 'right' : 'left'}
    >
      {fmtPrice(row.price)}
    </Cell>
  )
  return (
    <View testID={`wl-depth-${side}-${i}`} style={styles.half}>
      <View
        testID={`wl-depth-${side}bar-${i}`}
        style={[
          styles.bar,
          side === 'bid' ? styles.fromMiddleLeft : styles.fromMiddleRight,
          { width: `${Math.round(row.share * 1000) / 10}%`, backgroundColor: colour },
        ]}
      />
      {side === 'bid' ? qty : price}
      {side === 'bid' ? price : qty}
    </View>
  )
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    borderRadius: 8,
    borderWidth: PANEL_EDGE,
    // the edge and this make the panel's 8 dp padding (layout.ts)
    padding: PANEL_PADDING - PANEL_EDGE,
    gap: DEPTH_GAP,
  },
  header: { height: DEPTH_ROWS.header, lineHeight: DEPTH_ROWS.header, fontWeight: '700' },
  status: { height: DEPTH_ROWS.status, flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  ladder: { height: LADDER_HEIGHT },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sentence: { fontSize: DEPTH_TEXT, lineHeight: DEPTH_ROWS.head, textAlign: 'center' },
  level: {
    height: DEPTH_ROWS.head,
    flexDirection: 'row',
    alignItems: 'center',
    gap: DEPTH_COLUMN_GAP,
  },
  levelRow: { height: DEPTH_ROWS.level },
  half: {
    width: HALF_W,
    height: DEPTH_ROWS.level,
    flexDirection: 'row',
    alignItems: 'center',
    gap: DEPTH_COLUMN_GAP,
  },
  bar: { position: 'absolute', top: 1, bottom: 1, opacity: BAR_OPACITY, borderRadius: 3 },
  fromMiddleLeft: { right: 0 },
  fromMiddleRight: { left: 0 },
  line: { lineHeight: DEPTH_ROWS.head },
  number: { fontVariant: ['tabular-nums'] },
  totals: { gap: DEPTH_GAP },
  totalsLine: {
    height: DEPTH_ROWS.totals,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: TOTALS_GAP,
  },
  ratio: {
    height: DEPTH_ROWS.ratio,
    borderRadius: DEPTH_ROWS.ratio / 2,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  part: { flexBasis: 0, height: '100%' },
  statsRow: { height: DEPTH_ROWS.stats, flexDirection: 'row', gap: STATS_GAP },
  stat: { flex: 1, flexBasis: 0, minWidth: 0 },
})
