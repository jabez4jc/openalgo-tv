// The web's lists as tabs (Milestone 3, task 4; TV design 5.2; written for the TV, it stands for the
// phone's components/ListTabs.tsx): a horizontal row of dense pills in the web's order, the shown
// list's marked, with Try again at the row's right end when a read could not be made. The row is a
// focus guide whose destination is the shown list's tab, so Up from the top row of tiles reaches it
// rather than whichever tab is nearest. While the lists load, one tab says so and has the focus.
// Nothing here edits a list: the lists are the web's (one way, CLAUDE.md).
// - With more lists than fit, a focused tab is scrolled fully into the row with its grow's margin
//   (Milestone 3, task 6, from task 4's review): Android brings a focused child just inside the
//   scroll view's edge, where its 1.05 grow is cut. The content is inset at both ends by a 320 dp
//   pill's grow, so the first and the last tab's are never cut either.
import { memo, useRef, useState } from 'react'
import {
  type HostInstance,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TVFocusGuideView,
  View,
} from 'react-native'
import type { WebList } from '~/core/watchlists/contract'
import { densePill, spacing } from '~/ui/tokens'
import { TvButton } from '~/ui/tv/TvButton'
import { windowInset } from '~/ui/tv/WindowedRows'
import { WATCHLIST_COPY } from './copy'

/** A tab's place in the scroll view's content. */
type Place = { x: number; width: number }

/**
 * Where the row must scroll so the tab at `p`, grown, is wholly inside the window `[at, at +
 * width)`: the least move, or null when it is in already.
 */
export function scrollInto(p: Place, at: number, width: number): number | null {
  const grow = windowInset(p.width, densePill.height).x
  const left = p.x - grow
  const right = p.x + p.width + grow
  if (left < at) return Math.max(0, left)
  if (right > at + width) return right - width
  return null
}

/**
 * The tab made again to take the focus: `id`'s tab is keyed by `n`, and is preferred only while
 * the ask is `open` (not yet spent). A spent ask keeps its key, so the tab is not made again; a tab
 * a refresh brings back after that is made with no preferred focus.
 */
export type TabsAsk = { id: string; n: number; open: boolean } | null

/**
 * `memo`'d: the screen's handlers are stable, so moving the focus across the tiles re-renders no
 * tab.
 */
export const ListTabs = memo(function ListTabs({
  loading,
  lists,
  shownId,
  ask,
  retry,
  onLoadingFocus,
  onTabFocus,
  onTabPress,
  onRetryFocus,
  onRetry,
}: {
  loading: boolean
  lists: readonly WebList[]
  shownId: string | null
  /** The tab made again, preferred while the ask is open, to take the focus (a new `n` each time). */
  ask: TabsAsk
  /** Try again shows at the row's right end. */
  retry: boolean
  onLoadingFocus: () => void
  onTabFocus: (list: WebList) => void
  onTabPress: (list: WebList) => void
  onRetryFocus: () => void
  onRetry: () => void
}) {
  const [shownTab, setShownTab] = useState<HostInstance | null>(null)
  const scroll = useRef<ScrollViewInstance>(null)
  /** What the scroll view shows: its width, and how far its content is scrolled. */
  const viewport = useRef({ width: 0, at: 0 })
  const places = useRef(new Map<string, Place>())
  const scrollIn = (id: string) => {
    const p = places.current.get(id)
    const w = viewport.current
    if (p === undefined || w.width <= 0) return
    const to = scrollInto(p, w.at, w.width)
    if (to === null) return
    w.at = to
    scroll.current?.scrollTo({ x: to, animated: true })
  }
  return (
    <TVFocusGuideView
      testID="wl-tabs"
      destinations={shownTab === null ? undefined : [shownTab]}
      // Right on the last tab (Left on the first) stays on the row: Android's search would leave by
      // the whole screen, to a tile (final review); Up and Down stay free
      trapFocusLeft
      trapFocusRight
      style={styles.row}
    >
      <ScrollView
        ref={scroll}
        testID="wl-tabs-scroll"
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.tabs}
        scrollEventThrottle={16}
        onLayout={(e: LayoutChangeEvent) => {
          viewport.current.width = e.nativeEvent.layout.width
        }}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          viewport.current.at = e.nativeEvent.contentOffset.x
        }}
      >
        {loading ? (
          <TvButton
            testID="wl-tab-loading"
            label={WATCHLIST_COPY.loading}
            dense
            preferred
            onFocus={onLoadingFocus}
            onPress={() => {}}
          />
        ) : (
          lists.map((l) => {
            const asked = ask !== null && ask.id === l.id
            return (
              <View
                key={l.id}
                testID={`wl-place-${l.id}`}
                onLayout={(e: LayoutChangeEvent) => {
                  const { x, width } = e.nativeEvent.layout
                  places.current.set(l.id, { x, width })
                }}
              >
                <TvButton
                  key={asked ? `${l.id}#${ask.n}` : l.id}
                  ref={l.id === shownId ? setShownTab : undefined}
                  testID={`wl-tab-${l.id}`}
                  label={l.name}
                  dense
                  selected={l.id === shownId}
                  preferred={asked && ask.open}
                  onFocus={() => {
                    scrollIn(l.id)
                    onTabFocus(l)
                  }}
                  onPress={() => onTabPress(l)}
                />
              </View>
            )
          })
        )}
      </ScrollView>
      {retry ? (
        <View style={styles.end}>
          <TvButton
            testID="wl-retry"
            label={WATCHLIST_COPY.retry}
            dense
            onFocus={onRetryFocus}
            onPress={onRetry}
          />
        </View>
      ) : null}
    </TVFocusGuideView>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // one dp above and below the 36 dp row, so a focused pill's grow (1.05) is not cut by the scroll
  scroll: { flexGrow: 1, flexShrink: 1, marginVertical: -1 },
  tabs: {
    gap: spacing.sm,
    // a focused pill up to 320 dp wide grows by at most this on each side
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    alignItems: 'center',
  },
  end: { paddingRight: spacing.xs },
})
