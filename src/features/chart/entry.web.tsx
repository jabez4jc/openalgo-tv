// The grid's DOM page on web (Tizen design D4), in place of entry.tsx: not the page itself. Expo
// renders a 'use dom' page inline on web, and the page's prelude would put its CSP (no network, no
// eval) on the app's own document as the chart route loads. The chart page belongs in a sandboxed
// frame (Tizen plan T2); until then the chart screen shows its cover over panes the remote still
// moves between. Android's chart page bundle starts at GridDom.tsx and never includes this file.
import type { GridDomProps } from '~/dom/bridge/protocol'

export function GridDom(_props: GridDomProps) {
  return null
}
