// The focus targets over the chart (TV design 6.2): the WebView never takes focus, so a
// transparent focusable sits on each cell the page reports, scaled from the page's CSS pixels to
// the host (overlay.ts). The Android focus engine moves between them, and Up from the top row
// reaches the top bar. The active pane's overlay is the preferred one; a focus that lands on
// another pane makes that pane active on the page. Before the page reports its cells (and before
// the host is laid out), one overlay covers the whole chart and holds the screen's first focus.
// Overlays do not grow when focused (the ring stays on the cell's edge), and Select does nothing
// yet (task 8 enters the pane). A new `focusKey` makes the overlays again, and the active pane's, as
// the preferred one, takes the focus: the pane notice's Reload went while it had it (task 7b).
// While the notice shows, `insetTop` (its height) starts the overlays under it: Android's focus
// search takes a view as below another only if it lies lower, so an overlay that held Reload's
// rect could not be reached from Reload with Down (task 7b, fix round 1).
import { useEffect, useRef } from 'react'
import { StyleSheet } from 'react-native'
import { Focusable } from '~/ui/tv/Focusable'
import { useGridControls } from './controls'
import { useGridStore } from './gridStore'
import { overlayRects } from './overlay'

const nothing = () => {}

export function PaneOverlay({
  host,
  focusKey = 0,
  insetTop = 0,
}: {
  host: { width: number; height: number } | null
  focusKey?: number
  /** The overlays start this far down (dp): the pane notice's height while it shows, else 0. */
  insetTop?: number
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
    if (pane === asked.current) return
    asked.current = pane
    controls?.post({ op: 'focus', pane })
  }
  return (
    <>
      {rects.map((r) => {
        // a cell under the notice starts below it
        const top = Math.max(r.top, insetTop)
        const height = Math.max(0, r.height - (top - r.top))
        return (
          <Focusable
            key={`${r.id}:${focusKey}`}
            testID={`pane-overlay-${r.id}`}
            preferred={r.id === active}
            grow={false}
            onPress={nothing}
            onFocus={() => onFocus(r.id)}
            style={[styles.cell, { left: r.left, top, width: r.width, height }]}
          >
            {null}
          </Focusable>
        )
      })}
    </>
  )
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 },
  cell: { position: 'absolute', borderRadius: 0 },
})
