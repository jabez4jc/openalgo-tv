// The web's lists as tabs (Milestone 3, task 4; TV design 5.2; written for the TV, it stands for the
// phone's components/ListTabs.tsx): a horizontal row of dense pills in the web's order, the shown
// list's marked, with Try again at the row's right end when a read could not be made. The row is a
// focus guide whose destination is the shown list's tab, so Up from the top row of tiles reaches it
// rather than whichever tab is nearest. While the lists load, one tab says so and has the focus.
// Nothing here edits a list: the lists are the web's (one way, CLAUDE.md).
import { memo, useState } from 'react'
import { type HostInstance, ScrollView, StyleSheet, TVFocusGuideView, View } from 'react-native'
import type { WebList } from '~/core/watchlists/contract'
import { spacing } from '~/ui/tokens'
import { TvButton } from '~/ui/tv/TvButton'
import { WATCHLIST_COPY } from './copy'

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
  return (
    <TVFocusGuideView
      testID="wl-tabs"
      destinations={shownTab === null ? undefined : [shownTab]}
      style={styles.row}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.tabs}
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
              <TvButton
                key={asked ? `${l.id}#${ask.n}` : l.id}
                ref={l.id === shownId ? setShownTab : undefined}
                testID={`wl-tab-${l.id}`}
                label={l.name}
                dense
                selected={l.id === shownId}
                preferred={asked && ask.open}
                onFocus={() => onTabFocus(l)}
                onPress={() => onTabPress(l)}
              />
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
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    alignItems: 'center',
  },
  end: { paddingRight: spacing.xs },
})
