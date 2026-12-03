// The expiry row (Milestone 3, task 8; TV design 5.4; written for the TV, it stands for the phone's
// components/ExpiryPicker.tsx): the underlying's expiries as dense pills, nearest first, each the
// phone's chip ('02 Dec · 1d', 'Today'), the one shown marked. OK on a pill shows its chain. The
// row is a focus guide whose destination is the shown expiry's pill, so Up from the ladder and Down
// from the header reach it rather than whichever pill is nearest. While the expiries are read, the
// row shows empty pill frames (the screen's layout, never a spinner).
// - Task 8b: the destination is one array while the shown pill's view stays, so Android is sent it
//   only when it changes (each new array is a native setDestinations), and an empty one while no
//   pill is shown, which clears Android's rather than keep a view that has left.
// - Task 9b (ruling M3-R3): `ask` makes the pill it names (the one shown when Menu was pressed)
//   again, preferred while the ask is open, so the Menu key gives it the focus from anywhere on the
//   screen. The key follows the ask's own pill, never the pill shown (fix round 1, as the tabs key
//   the asked tab by its list): a spent ask keeps its key, and another pill becoming the shown one
//   (OK on it) makes no pill again, so the pill OK was pressed on keeps the focus. A focused view
//   that leaves the tree loses it: Android's recovery hands it to the row's first pill.
import { memo, useMemo, useState } from 'react'
import { type HostInstance, ScrollView, StyleSheet, TVFocusGuideView, View } from 'react-native'
import { toDdmmmyy } from '~/market/options/expiry'
import { useTheme } from '~/ui/theme'
import { densePill, focus, spacing } from '~/ui/tokens'
import { TvButton } from '~/ui/tv/TvButton'
import { expiryChip } from './model'

/** The empty pills while the expiries are read. */
const FRAMES = [0, 1, 2, 3]

/** An expiry's code in a testID: DDMMMYY. */
export const expiryCode = (e: string): string => toDdmmmyy(e) ?? e

export const ExpiryRow = memo(function ExpiryRow({
  loading,
  expiries,
  shown,
  ask = null,
  onFocus,
  onPress,
}: {
  loading: boolean
  /** DD-MMM-YY, nearest first. */
  expiries: readonly string[]
  /** The expiry shown, in the list's form; null for none. */
  shown: string | null
  /**
   * The pill `code` (as `expiryCode`) takes the focus: made again for each `n`, preferred while
   * `open`. The pill keeps its key while the ask is the last, whichever pill is shown.
   */
  ask?: { code: string; n: number; open: boolean } | null
  onFocus: (expiry: string) => void
  onPress: (expiry: string) => void
}) {
  const { c } = useTheme()
  const [dest, setDest] = useState<HostInstance | null>(null)
  const destinations = useMemo(() => (dest === null ? [] : [dest]), [dest])
  const now = Date.now()
  return (
    <TVFocusGuideView
      testID="oc-expiries"
      destinations={destinations}
      // Right on the last expiry (Left on the first) stays on the row: Android's search would leave
      // by the whole screen, to the header's View (final review); Up and Down stay free
      trapFocusLeft
      trapFocusRight
      style={styles.row}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.pills}
      >
        {loading
          ? FRAMES.map((i) => (
              <View
                key={i}
                testID={`oc-expiry-frame-${i}`}
                style={[styles.frame, { backgroundColor: c.secondary }]}
              />
            ))
          : expiries.map((e) => {
              const code = expiryCode(e)
              const selected = shown !== null && expiryCode(shown) === code
              const asked = ask !== null && ask.code === code
              return (
                <TvButton
                  key={asked ? `${code}#${ask.n}` : code}
                  ref={selected ? setDest : undefined}
                  testID={`oc-expiry-${code}`}
                  label={expiryChip(e, now)}
                  dense
                  selected={selected}
                  preferred={asked && ask.open}
                  onFocus={() => onFocus(e)}
                  onPress={() => onPress(e)}
                />
              )
            })}
      </ScrollView>
    </TVFocusGuideView>
  )
})

const styles = StyleSheet.create({
  row: { height: densePill.height, flexDirection: 'row', alignItems: 'center' },
  // one dp above and below the 36 dp row, so a focused pill's grow (1.05) is not cut by the scroll
  scroll: { flexGrow: 1, flexShrink: 1, marginVertical: -1 },
  pills: {
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    alignItems: 'center',
  },
  frame: {
    width: 96,
    height: densePill.height,
    borderRadius: 999,
    borderWidth: focus.ringWidth,
    borderColor: 'transparent',
  },
})
