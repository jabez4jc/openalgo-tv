// The focus targets over the chart (TV design 6.2): the WebView never takes focus, so a
// transparent focusable sits on each cell the page reports, scaled from the page's CSS pixels to
// the host (overlay.ts). The Android focus engine moves between them, and Up from the top row
// reaches the top bar. A focus that lands on a pane asks the page to make that pane active.
// Before the page reports its cells (and before the host is laid out), one overlay covers the
// whole chart and holds the screen's first focus. Overlays do not grow when focused (the ring
// stays on the cell's edge).
// Which overlay is preferred is decided once, as it is made (task 8 fix round 1): the home pane's
// (gridStore `homePane`: the one native last asked for, else the page's active one). A preferred
// flag that turned true later would be a requestFocus on the TV (react-native-tvos sets it on each
// false-to-true change), and the page's `active` comes a bridge round trip after the focus moved:
// it pulled the focus back out of the chart tools or the top bar. A new `focusKey` makes the
// overlays again, and the home pane's takes the focus: the pane notice's Reload went while it had
// it (task 7b), or Back from the top bar or the chart tools asked for the pane again (task 8).
// Maximize and restore keep a pane's overlay as it was made. `onPaneView` hears each overlay's
// view come and go, so the chart tools can name it as their Up.
// The cover hands the first focus over (task 8 fix round 2): it stays until one of the cells is
// the home pane's, or the page is ready. The page reports the web workspace's cells and then its
// active pane as two bridge messages, long before ready; a cover gone with the cells, before any
// of them was preferred, left the focus to Android, which gives it to the first focusable on
// screen (the top bar's Layout), and no late flag may take it back. The home pane's overlay is
// made preferred as it takes over from the cover, unless the focus left the cover for the top bar
// or the chart tools while the chart loaded: it stays where the remote put it.
// While the notice shows, `insetTop` (its height) starts the overlays under it: Android's focus
// search takes a view as below another only if it lies lower, so an overlay that held Reload's
// rect could not be reached from Reload with Down (task 7b, fix round 1).
//
// Select on a pane's overlay enters it (task 8, `onEnter`): while `entered` names it, that pane
// alone is focusable here, and its arrows scroll and zoom it instead of moving the focus. Select on
// it is `onEnteredPress` (the pane menu, task 9a); Back leaves it (the screen's remote). The entered
// pane's ring is wider and in the theme's accent blue (task 9a), so entering shows; a new
// `focusKey` makes its view again, so it takes the focus back when the pane menu closes. The cover
// tells the screen when it takes the focus (`onCoverFocus`, task 9a), so the remote and the hint
// line know where it is.
//
// The entered pane is its own overlay, the very view that has the focus (task 11b, the owner's TV
// 2026-12-01: OK on a pane did nothing). Entering used to put a new view in a focus guide in its
// place: the focused overlay went, Android gave the focus to the first focusable on screen (the top
// bar's symbol) before the new view took it, and the remote, told the focus was on the top bar and
// then on the pane, was back in the grid. Now the overlay stays: the other panes' overlays go (they
// have no focus to lose), and the entered one names itself as its native next focus in all four
// directions (`nextFocus*`), so the focus engine keeps the focus on it. Back leaves it the same
// way: the overlay keeps the focus, and the others come back.
//
// Task 9b (the owner's TV): `onPaneBlur` and `onCoverBlur` hear the focus leave a pane's overlay or
// the cover, and `onCoverView` hands the screen the cover's view (`onPaneView` the panes'), so the
// screen can ask the place it wants for the focus as it is when the chart comes back.
import { useCallback, useEffect, useRef, useState } from 'react'
import { type HostInstance, type StyleProp, StyleSheet, type ViewStyle } from 'react-native'
import { useTheme } from '~/ui/theme'
import { Focusable } from '~/ui/tv/Focusable'
import { nativeTag } from '~/ui/tv/nativeTag'
import { useGridControls } from './controls'
import { homePane, useGridStore } from './gridStore'
import { type OverlayRect, overlayRects } from './overlay'

const nothing = () => {}

/** The ring of the pane the remote is inside, in dp: twice the focus ring's. */
export const ENTERED_RING = 6

/** A pane overlay's view came (`mounted`) or went. */
export type PaneViewListener = (pane: string, view: HostInstance, mounted: boolean) => void

export function PaneOverlay({
  host,
  focusKey = 0,
  insetTop = 0,
  entered = null,
  onEnter = nothing,
  onEnteredPress = nothing,
  onPaneFocus = nothing,
  onPaneBlur = nothing,
  onPaneView = nothing,
  onCoverFocus = nothing,
  onCoverBlur = nothing,
  onCoverView = nothing,
}: {
  host: { width: number; height: number } | null
  focusKey?: number
  /** The overlays start this far down (dp): the pane notice's height while it shows, else 0. */
  insetTop?: number
  /** The pane the remote is in, or null in the grid. */
  entered?: string | null
  /** Select on a pane's overlay. */
  onEnter?: (pane: string) => void
  /** Select inside the entered pane. */
  onEnteredPress?: () => void
  /** A pane's overlay (or the entered pane's view) took the focus. */
  onPaneFocus?: (pane: string) => void
  /** A pane's overlay (or the entered pane's view) lost the focus. */
  onPaneBlur?: (pane: string) => void
  /** A pane overlay's view came or went (a stable function: a new one remakes the refs). */
  onPaneView?: PaneViewListener
  /** The cover took the focus while the chart loads. */
  onCoverFocus?: () => void
  /** The cover lost the focus. */
  onCoverBlur?: () => void
  /** The cover's view came (or went: null). */
  onCoverView?: (view: HostInstance | null) => void
}) {
  const theme = useTheme()
  const cells = useGridStore((s) => s.cells)
  const viewport = useGridStore((s) => s.viewport)
  const home = useGridStore(homePane)
  const controls = useGridControls()
  /**
   * The remote moved the focus off the cover (to the top bar or the chart tools) while it was on
   * screen; false again once the cells have taken over.
   */
  const [coverLeft, setCoverLeft] = useState(false)
  /** The cover's view is on screen: a blur that comes after it went is not the remote's. */
  const coverOn = useRef(false)
  const coverView = useRef(onCoverView)
  coverView.current = onCoverView
  const coverMade = useCallback((view: HostInstance | null) => {
    coverOn.current = view !== null
    coverView.current(view)
    // a new cover is preferred: it takes the focus as it is made
    if (view !== null) setCoverLeft(false)
  }, [])

  const rects = host !== null && viewport !== null ? overlayRects(cells, viewport, host) : []
  // Until the page is ready, the cover holds the focus until a cell is the home pane's.
  const cover =
    rects.length === 0 || (controls?.ready !== true && !rects.some((r) => r.id === home))
  // The cells have taken over: overlays made after this (a focusKey) prefer the home pane again.
  useEffect(() => {
    if (!cover) setCoverLeft(false)
  }, [cover])
  /** A cell's place, under the notice when it shows. */
  const placed = (r: OverlayRect) => {
    const top = Math.max(r.top, insetTop)
    return { left: r.left, top, width: r.width, height: Math.max(0, r.height - (top - r.top)) }
  }

  // the pane the remote is in, with no cell reported for it: one view over the whole chart
  if (entered !== null && !rects.some((r) => r.id === entered)) {
    return (
      <PaneCell
        key={`${entered}:${focusKey}`}
        pane={entered}
        home
        inside
        ring={theme.entered}
        onEnter={onEnter}
        onEnteredPress={onEnteredPress}
        onFocus={onPaneFocus}
        onBlur={onPaneBlur}
        onView={onPaneView}
        style={[styles.cover, { top: insetTop }]}
      />
    )
  }

  if (cover) {
    return (
      <Focusable
        key={focusKey}
        ref={coverMade}
        testID="pane-overlay"
        preferred
        grow={false}
        onPress={nothing}
        onFocus={() => {
          setCoverLeft(false)
          onCoverFocus()
        }}
        onBlur={() => {
          onCoverBlur()
          if (coverOn.current) setCoverLeft(true)
        }}
        style={[styles.cover, { top: insetTop }]}
      >
        {null}
      </Focusable>
    )
  }
  const onFocus = (pane: string) => {
    onPaneFocus(pane)
    // the pane the page has active, or the one native last asked for: a focus there asks nothing
    const s = useGridStore.getState()
    if (pane === homePane(s)) return
    s.ask(pane)
    controls?.post({ op: 'focus', pane })
  }
  return (
    <>
      {rects
        .filter((r) => entered === null || r.id === entered)
        .map((r) => (
          <PaneCell
            key={`${r.id}:${focusKey}`}
            pane={r.id}
            // the pane the remote is in takes the focus back when its view is made again
            home={r.id === entered || (!coverLeft && r.id === home)}
            inside={r.id === entered}
            ring={theme.entered}
            onEnter={onEnter}
            onEnteredPress={onEnteredPress}
            onFocus={onFocus}
            onBlur={onPaneBlur}
            onView={onPaneView}
            style={[styles.cell, placed(r)]}
          />
        ))}
    </>
  )
}

/**
 * One pane's overlay, preferred or not as it is made, never after. While the remote is `inside` it,
 * it is the same view with a wider ring in `ring`, Select is `onEnteredPress`, and it names its own
 * native tag as its next focus in all four directions: the focus engine keeps the focus on it.
 */
function PaneCell({
  pane,
  home,
  inside = false,
  ring,
  onEnter,
  onEnteredPress,
  onFocus,
  onBlur,
  onView,
  style,
}: {
  pane: string
  /**
   * This is the home pane as the overlay is made, and the focus is the chart's to give (not left
   * on the top bar or the chart tools while the cover held it); or the pane the remote is in.
   */
  home: boolean
  inside?: boolean
  ring: string
  onEnter: (pane: string) => void
  onEnteredPress: () => void
  onFocus: (pane: string) => void
  onBlur: (pane: string) => void
  onView: PaneViewListener
  style: StyleProp<ViewStyle>
}) {
  const [preferred] = useState(home)
  /** Its own native tag, once its view is made: its next focus every way while it is entered. */
  const [self, setSelf] = useState<number | undefined>(undefined)
  const ref = useCallback(
    (view: HostInstance | null) => {
      if (view === null) return
      setSelf(nativeTag(view))
      onView(pane, view, true)
      return () => onView(pane, view, false)
    },
    [pane, onView],
  )
  const trap = inside ? self : undefined
  return (
    <Focusable
      ref={ref}
      testID={inside ? `pane-entered-${pane}` : `pane-overlay-${pane}`}
      preferred={preferred}
      grow={false}
      ringWidth={inside ? ENTERED_RING : undefined}
      ringColor={inside ? ring : undefined}
      nextFocusUp={trap}
      nextFocusDown={trap}
      nextFocusLeft={trap}
      nextFocusRight={trap}
      onPress={inside ? onEnteredPress : () => onEnter(pane)}
      onFocus={() => onFocus(pane)}
      onBlur={() => onBlur(pane)}
      style={style}
    >
      {null}
    </Focusable>
  )
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 },
  cell: { position: 'absolute', borderRadius: 0 },
})
