// The Layout menu (TV design 5.3, owner 2026-11-30), from the top bar's Layout item: the web
// layout or one of the TV's own, never more cells than the grid's cap, with the one on screen
// marked and focused. A side panel over the chart; focus stays inside it, and Back closes it.
// Until the page has said ready a pick only closes the menu: a layout change then could drop a
// pane whose first load the page still waits for.
//
// - Web layout puts the web's arrangement back with the TV's panes in it (the page's `webLayout`,
//   task 11b): the TV's chart choices stay, and so does its desk.
// - Another layout is posted (`setLayout`); once the page has laid it out it is a TV change
//   (`markTvChange`) that the TV keeps across app opens until Sync now (task 10, ruling M2-R13).
//   The panes the page keeps stay as they are (the active one among them); a smaller layout keeps
//   the panes it drops off screen, and a larger one brings them back first, as they were (task
//   11b). The panes it made beyond those are filled (`fill`, the ones the page's layout event
//   names): the web layout's other panes first, then NIFTY, BANKNIFTY and the CRUDEOIL front month
//   (found with a symbol search now; SENSEX when there is none), never what a pane on screen
//   shows, each on the web's first pane's interval. A page that does not lay it out within
//   LAYOUT_WAIT_MS changes nothing more.
// - A layout pick never replaces the TV's chart choices: only Sync now does (task 11b, owner's TV
//   2026-12-01).
import { useEffect } from 'react'
import { BackHandler, StyleSheet, TVFocusGuideView, View } from 'react-native'
import { TV_MAX_PANES } from '~/core/chartsync/contract'
import type { Api } from '~/core/http/api'
import { SearchSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
import { useServices } from '~/core/services/services'
import type { CellRect, GridCommand, Inst } from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { useGridControls } from './controls'
import { CHART_COPY, LAYOUT_COPY } from './copy'
import { type GridState, useGridStore } from './gridStore'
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

/** The grid once a layout is laid out: its panes in reading order, and those the page made to fill. */
type LaidOut = { order: string[]; fill: string[] | null }

/**
 * The grid's panes, in reading order, once the page lays out `n` cells after the layout it had
 * (`cells`, the last one it reported), with the panes it names to fill; null after LAYOUT_WAIT_MS.
 */
function laidOut(n: number, cells: readonly CellRect[]): Promise<LaidOut | null> {
  const done = (s: GridState) => s.cells !== cells && s.maximized === null && s.cells.length === n
  const of = (s: GridState): LaidOut => ({ order: s.order, fill: s.fill })
  return new Promise((resolve) => {
    if (done(useGridStore.getState())) {
      resolve(of(useGridStore.getState()))
      return
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = useGridStore.subscribe((s) => {
      if (!done(s)) return
      if (timer !== null) clearTimeout(timer)
      off()
      resolve(of(s))
    })
    timer = setTimeout(() => {
      off()
      resolve(null)
    }, LAYOUT_WAIT_MS)
  })
}

/**
 * A TV layout on the page: the grid reflows; once it is laid out it is the TV's change, and the
 * panes it made are filled.
 */
async function applyLayout(
  layout: Exclude<TvLayout, 'web'>,
  post: (c: GridCommand) => void,
  api: Pick<Api, 'call'>,
  changed: () => void,
): Promise<void> {
  const pick = ++picks
  const start = useGridStore.getState()
  const before = start.order
  const n = cellsFor(layout, 0, TV_MAX_PANES)
  post({ op: 'setLayout', preset: PRESET_OF[layout] })
  const crude = n > before.length ? findFrontMonth(api) : null
  const laid = await laidOut(n, start.cells)
  // A newer pick, or a new page (an app open, Sync now, Web layout: each sets its own web
  // layout), has the grid now.
  const current = () => pick === picks && useGridStore.getState().web === start.web
  if (laid === null || !current()) return
  const after = laid.order
  // the layout picked first: the TV's desk keeps it with the change
  useGridStore.getState().setTvLayout(layout)
  changed()
  // the panes the page made and names to fill; not one it brought back from those kept off screen
  const made = laid.fill ?? after.filter((id) => !before.includes(id))
  if (made.length === 0 || crude === null) return
  const defaults = fillDefaults(await crude)
  if (!current()) return
  const s = useGridStore.getState()
  const shown = after.flatMap((id) => {
    const p = made.includes(id) ? undefined : s.panes[id]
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
    if (controls === null || !controls.ready || layout === current) return
    if (layout === 'web') {
      void controls.webLayout()
      return
    }
    void applyLayout(layout, controls.post, api, controls.markTvChange)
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
