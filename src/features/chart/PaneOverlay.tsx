// The focus targets over the chart (TV design 6.2): the WebView never takes focus, so a
// transparent focusable sits on each cell the page reports, scaled from the page's CSS pixels to
// the host (overlay.ts). The Android focus engine moves between them, and Up from the top row
// reaches the top bar. The active pane's overlay is the preferred one; a focus that lands on
// another pane makes that pane active on the page. Before the page reports its cells (and before
// the host is laid out), one overlay covers the whole chart and holds the screen's first focus.
// Overlays do not grow when focused (the ring stays on the cell's edge). A new `focusKey` makes the
// overlays again, and the active pane's, as the preferred one, takes the focus: the pane notice's
// Reload went while it had it (task 7b), or Up or Back from the top bar or the chart tools asked
// for the pane again (task 8).
// While the notice shows, `insetTop` (its height) starts the overlays under it: Android's focus
// search takes a view as below another only if it lies lower, so an overlay that held Reload's
// rect could not be reached from Reload with Down (task 7b, fix round 1).
//
// Select on a pane's overlay enters it (task 8, `onEnter`): while `entered` names it, that pane
// alone is focusable here, as one view inside a focus guide that traps all four directions, so the
// remote's arrows scroll and zoom it instead of moving the focus. Select on it is `onEnteredPress`
// (the pane menu, task 9); Back leaves it (the screen's remote).
import { useEffect, useRef } from 'react'
import { StyleSheet, TVFocusGuideView } from 'react-native'
import { Focusable } from '~/ui/tv/Focusable'
import { useGridControls } from './controls'
import { useGridStore } from './gridStore'
import { type OverlayRect, overlayRects } from './overlay'

const nothing = () => {}

export function PaneOverlay({
  host,
  focusKey = 0,
  insetTop = 0,
  entered = null,
  onEnter = nothing,
  onEnteredPress = nothing,
  onPaneFocus = nothing,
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
}) {
  const cells = useGridStore((s) => s.cells)
  const viewport = useGridStore((s) => s.viewport)
  const active = useGridStore((s) => s.active)
  const controls = useGridControls()
  // The pane the page has active, or the one native last asked for: a focus there asks nothing.
  const asked = useRef<string | null>(active)
  useEffect(() => {
    asked.current = active
  }, [active])

  const rects = host !== null && viewport !== null ? overlayRects(cells, viewport, host) : []
  /** A cell's place, under the notice when it shows. */
  const placed = (r: OverlayRect) => {
    const top = Math.max(r.top, insetTop)
    return { left: r.left, top, width: r.width, height: Math.max(0, r.height - (top - r.top)) }
  }

  if (entered !== null) {
    const r = rects.find((x) => x.id === entered)
    return (
      <TVFocusGuideView
        testID={`pane-trap-${entered}`}
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={r === undefined ? [styles.cover, { top: insetTop }] : [styles.cell, placed(r)]}
      >
        <Focusable
          testID={`pane-entered-${entered}`}
          preferred
          grow={false}
          onPress={onEnteredPress}
          onFocus={() => onPaneFocus(entered)}
          style={styles.cover}
        >
          {null}
        </Focusable>
      </TVFocusGuideView>
    )
  }

  if (rects.length === 0) {
    return (
      <Focusable
        key={focusKey}
        testID="pane-overlay"
        preferred
        grow={false}
        onPress={nothing}
        style={[styles.cover, { top: insetTop }]}
      >
        {null}
      </Focusable>
    )
  }
  const onFocus = (pane: string) => {
    onPaneFocus(pane)
    if (pane === asked.current) return
    asked.current = pane
    controls?.post({ op: 'focus', pane })
  }
  return (
    <>
      {rects.map((r) => (
        <Focusable
          key={`${r.id}:${focusKey}`}
          testID={`pane-overlay-${r.id}`}
          preferred={r.id === active}
          grow={false}
          onPress={() => onEnter(r.id)}
          onFocus={() => onFocus(r.id)}
          style={[styles.cell, placed(r)]}
        >
          {null}
        </Focusable>
      ))}
    </>
  )
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 },
  cell: { position: 'absolute', borderRadius: 0 },
})
