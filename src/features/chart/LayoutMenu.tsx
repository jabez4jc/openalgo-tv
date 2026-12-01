// The Layout menu (TV design 5.3, owner 2026-11-30), from the top bar's Layout item: the web
// layout or one of the TV's own, never more cells than the grid's cap, with the one on screen
// marked and focused. A side panel over the chart; focus stays inside it, and Back closes it.
//
// - Web layout builds the page again over the web's setup under the same epoch, as an app open
//   does (no TV change: the web's layout is not one).
// - Another layout is a TV change (`markTvChange`) that lasts as long as the page, so until the
//   app opens again or Sync now runs. The page reflows its grid (`setLayout`); the panes it keeps
//   stay as they are, and once it has laid out the panes it made, they are filled (`fill`): the web
//   layout's other panes first, then NIFTY, BANKNIFTY and the CRUDEOIL front month (found with a
//   symbol search now; SENSEX when there is none), never what a kept pane shows, each on the web's
//   first pane's interval.
import { useEffect } from 'react'
import { BackHandler, StyleSheet, TVFocusGuideView, View } from 'react-native'
import { TV_MAX_PANES, useChartSync } from '~/core/chartsync/contract'
import type { Api } from '~/core/http/api'
import { SearchSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
import { useServices } from '~/core/services/services'
import type { GridCommand, Inst } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { useGridControls } from './controls'
import { CHART_COPY, LAYOUT_COPY } from './copy'
import { useGridStore } from './gridStore'
import {
  cellsFor,
  fillDefaults,
  fillOrder,
  frontMonth,
  LAYOUT_CELLS,
  PRESET_OF,
  TV_LAYOUTS,
  type TvLayout,
} from './layouts'

/** How long a layout change waits for the page to lay out the panes it made. */
export const LAYOUT_WAIT_MS = 5_000

/** The layouts the menu offers: none with more cells than the grid's cap. */
const CHOICES = TV_LAYOUTS.filter((l) => l === 'web' || LAYOUT_CELLS[l] <= TV_MAX_PANES)

/** The latest layout picked: an older pick still waiting fills nothing. */
let picks = 0

const same = (a: Inst, b: Inst) =>
  a.exchange === b.exchange && a.symbol.toUpperCase() === b.symbol.toUpperCase()

/** The CRUDEOIL front month on MCX, or null when the search fails or finds none. */
async function findFrontMonth(api: Pick<Api, 'call'>): Promise<Inst | null> {
  try {
    const rows = await api.call('search', { query: 'CRUDEOIL', exchange: 'MCX' }, SearchSchema)
    return frontMonth(rows, istDate(Date.now()))
  } catch {
    log.warn('chart', 'the CRUDEOIL front month search failed; SENSEX fills its pane')
    return null
  }
}

/**
 * The grid's panes once the page has laid out `n` of them, one at least not in `before`; null
 * after LAYOUT_WAIT_MS.
 */
function laidOut(n: number, before: readonly string[]): Promise<string[] | null> {
  const done = (ids: readonly string[]) =>
    ids.length === n && ids.some((id) => !before.includes(id)) ? [...ids] : null
  return new Promise((resolve) => {
    const now = done(useGridStore.getState().order)
    if (now !== null) {
      resolve(now)
      return
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = useGridStore.subscribe((s) => {
      const ids = done(s.order)
      if (ids === null) return
      if (timer !== null) clearTimeout(timer)
      off()
      resolve(ids)
    })
    timer = setTimeout(() => {
      off()
      resolve(null)
    }, LAYOUT_WAIT_MS)
  })
}

/** A TV layout on the page: the grid reflows, then the panes it made are filled. */
async function applyLayout(
  layout: Exclude<TvLayout, 'web'>,
  post: (c: GridCommand) => void,
  api: Pick<Api, 'call'>,
): Promise<void> {
  const pick = ++picks
  const before = useGridStore.getState().order
  const n = cellsFor(layout, 0, TV_MAX_PANES)
  post({ op: 'setLayout', preset: PRESET_OF[layout] })
  if (n <= before.length) return
  const crude = findFrontMonth(api)
  const after = await laidOut(n, before)
  const defaults = fillDefaults(await crude)
  // a newer pick, or a new page (an app open, Sync now), has the grid now
  const s = useGridStore.getState()
  if (after === null || pick !== picks || s.tvLayout !== layout) return
  const made = after.filter((id) => !before.includes(id))
  const shown = after.flatMap((id) => {
    const p = before.includes(id) ? s.panes[id] : undefined
    return p ? [{ exchange: p.exchange, symbol: p.symbol }] : []
  })
  const interval = s.web?.interval ?? s.panes[after[0] as string]?.interval
  if (interval === undefined || interval === null) return
  const insts = fillOrder(s.web?.panes ?? [], defaults, n).filter(
    (i) => !shown.some((k) => same(i, k)),
  )
  const cells = made.flatMap((pane, k) => {
    const inst = insts[k]
    return inst ? [{ pane, inst, interval }] : []
  })
  if (cells.length > 0) post({ op: 'fill', cells })
}

export function LayoutMenu({ onClose }: { onClose: () => void }) {
  const { c } = useTheme()
  const current = useGridStore((s) => s.tvLayout)
  const controls = useGridControls()
  const sync = useChartSync()
  const { api } = useServices()

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [onClose])

  const select = (layout: TvLayout) => {
    onClose()
    if (layout === current || controls === null) return
    if (layout === 'web') {
      controls.reload()
      return
    }
    sync?.markTvChange()
    useGridStore.getState().setTvLayout(layout)
    void applyLayout(layout, controls.post, api)
  }

  return (
    <View testID="layout-menu" style={[styles.panel, { backgroundColor: c.card }]}>
      <TVFocusGuideView trapFocusUp trapFocusDown trapFocusLeft trapFocusRight>
        <Text variant="heading" style={styles.title}>
          {CHART_COPY.layout}
        </Text>
        {CHOICES.map((layout) => (
          <Focusable
            key={layout}
            testID={`layout-${layout}`}
            preferred={layout === current}
            onPress={() => select(layout)}
          >
            <View style={styles.row}>
              <Text>{LAYOUT_COPY[layout]}</Text>
              {layout === current ? (
                <Text testID={`layout-current-${layout}`} variant="caption" tone="muted">
                  {CHART_COPY.current}
                </Text>
              ) : null}
            </View>
          </Focusable>
        ))}
      </TVFocusGuideView>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 320,
    padding: spacing.md,
  },
  title: { marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
})
