// Where native's focus overlays sit (TV design 6.2): the page reports each visible cell in its own
// CSS pixels with its viewport, and the host lays the page out at its own size in dp. Each
// rectangle is scaled by the host's size over the page's, axis by axis, so the overlays sit on the
// cells whatever a CSS pixel is in dp inside the WebView.
import type { CellRect } from '~/dom/bridge/protocol'

/** An overlay's place inside the host, in dp. */
export type OverlayRect = { id: string; left: number; top: number; width: number; height: number }

export function overlayRects(
  cells: readonly CellRect[],
  viewport: { w: number; h: number },
  host: { width: number; height: number },
): OverlayRect[] {
  if (!(viewport.w > 0) || !(viewport.h > 0)) return []
  const sx = host.width / viewport.w
  const sy = host.height / viewport.h
  return cells.map((c) => ({
    id: c.id,
    left: c.x * sx,
    top: c.y * sy,
    width: c.w * sx,
    height: c.h * sy,
  }))
}
