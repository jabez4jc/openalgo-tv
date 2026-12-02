// One symbol of the shown list (Milestone 3, task 4; TV design 5.2's tiles; written for the TV, it
// stands for the phone's components/WatchRow.tsx). Four lines with no gaps between them: the name
// in bold, its detail (the contract, else the exchange), the live price large, and the change with
// its percentage in the day's colour, over the day's low-to-high bar with the price marked on it.
// At rest a thin edge in the day's colour lies just inside the ring's place, which stays clear;
// focused, the app's large ring fills that place around the edge, with the gentle grow.
// - Milestone 3, task 6 (from task 4's review): the range bar's track, the edge of a tile with no
//   direction yet and the loading frames' edge are the `outline` token, at least 3:1 against the
//   tile and the screen in light and dark (the light card and background are both white).
// - It holds its own quote (mode 2, while the screen is in front), so only a tile whose values
//   change re-renders, at most four times a second under the screen's ticker.
// - `memo`'d on its props: the screen's `onFocus` and `onPress` are the same for every tile and
//   every render, so moving the focus re-renders no tile.
// - Nothing here places an order: OK opens the symbol's chart.
import { memo, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { LIVE_EVERY_MS, useLiveQuote } from '~/core/realtime/useLive'
import type { WatchItem } from '~/core/watchlists/contract'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { dayText, focus, outline } from '~/ui/tokens'
import { lineOf } from '~/ui/tv/box'
import { Focusable } from '~/ui/tv/Focusable'
import { RANGE_BAR_HEIGHT, TILE_EDGE, TILE_PADDING, TILE_TEXT } from './layout'
import { tileModel } from './model'

/** The width of the price's mark on the range bar. */
const MARK_WIDTH = 4
/** A tile's corners; the edge inside the ring's place follows them. */
const TILE_RADIUS = 8

type Props = {
  item: WatchItem
  /** Takes the focus as it is made (the screen makes it again to move the focus here). */
  preferred: boolean
  onFocus: (item: WatchItem) => void
  onPress: (item: WatchItem) => void
}

export const Tile = memo(function Tile({ item, preferred, onFocus, onPress }: Props) {
  const { c, trade, scheme } = useTheme()
  const q = useLiveQuote(item.exchange, item.symbol, 2, LIVE_EVERY_MS)
  const m = useMemo(() => tileModel(item, q, Date.now()), [item, q])
  // decided as it is made, never after (TvButton's rule: a flag turned on later is a requestFocus)
  const [pref] = useState(preferred)
  const id = `${item.exchange}-${item.symbol}`
  // the edge, a mark, is trade's (3:1); the change, 16 sp text, the day text colour (4.5:1), the
  // depth panel's for the same rise (final review (d))
  const tone = m.dir > 0 ? trade.profit : m.dir < 0 ? trade.loss : null
  const words =
    m.dir > 0 ? dayText[scheme].profit : m.dir < 0 ? dayText[scheme].loss : c.mutedForeground
  return (
    <Focusable
      testID={`wl-tile-${id}`}
      preferred={pref}
      onFocus={() => onFocus(item)}
      onPress={() => onPress(item)}
      style={[styles.tile, { backgroundColor: c.card }]}
    >
      <View
        testID={`wl-edge-${id}`}
        style={[styles.edge, { borderColor: tone ?? outline[scheme] }]}
      />
      <Text
        testID={`wl-name-${id}`}
        numberOfLines={1}
        style={[styles.name, { color: c.cardForeground }]}
      >
        {m.name}
      </Text>
      <Text
        testID={`wl-detail-${id}`}
        variant="caption"
        tone="muted"
        numberOfLines={1}
        style={styles.detail}
      >
        {m.detail}
      </Text>
      <Text
        testID={`wl-price-${id}`}
        variant="heading"
        numberOfLines={1}
        style={[styles.price, { color: c.cardForeground }]}
      >
        {m.price}
      </Text>
      <Text
        testID={`wl-change-${id}`}
        variant="caption"
        numberOfLines={1}
        style={[styles.change, { color: words }]}
      >
        {m.change}
      </Text>
      <View testID={`wl-bar-${id}`} style={[styles.bar, { backgroundColor: outline[scheme] }]}>
        {m.mark === null ? null : (
          <View
            testID={`wl-mark-${id}`}
            style={[
              styles.mark,
              { left: `${Math.round(m.mark * 1000) / 10}%`, backgroundColor: c.foreground },
            ]}
          />
        )}
      </View>
    </Focusable>
  )
})

/**
 * A tile's place while the lists load: the same frame with its edge, empty (design 5.0, layout not
 * a spinner), seen in light and dark.
 */
export function TileFrame({ testID }: { testID: string }) {
  const { c, scheme } = useTheme()
  return (
    <View testID={testID} style={[styles.tile, styles.frame, { backgroundColor: c.card }]}>
      <View testID={`${testID}-edge`} style={[styles.edge, { borderColor: outline[scheme] }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    padding: TILE_PADDING,
    borderRadius: TILE_RADIUS,
    justifyContent: 'center',
  },
  // over the padding, inside the ring's place: it takes no room from the lines
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: TILE_EDGE,
    borderRadius: TILE_RADIUS - focus.ringWidth,
  },
  frame: { borderWidth: focus.ringWidth, borderColor: 'transparent' },
  name: { fontSize: TILE_TEXT.name, lineHeight: lineOf(TILE_TEXT.name), fontWeight: '700' },
  detail: { fontSize: TILE_TEXT.detail, lineHeight: lineOf(TILE_TEXT.detail) },
  price: {
    fontSize: TILE_TEXT.price,
    lineHeight: lineOf(TILE_TEXT.price),
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  change: {
    fontSize: TILE_TEXT.change,
    lineHeight: lineOf(TILE_TEXT.change),
    fontVariant: ['tabular-nums'],
  },
  bar: { height: RANGE_BAR_HEIGHT, borderRadius: RANGE_BAR_HEIGHT / 2, marginTop: 0 },
  mark: {
    position: 'absolute',
    top: 0,
    width: MARK_WIDTH,
    height: RANGE_BAR_HEIGHT,
    marginLeft: -MARK_WIDTH / 2,
    borderRadius: RANGE_BAR_HEIGHT / 2,
  },
})
