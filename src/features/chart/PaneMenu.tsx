// The pane menu (TV design 5.3; rulings M2-R14, M2-R16, M2-R18): OK (or Menu) inside a pane opens
// it at its seven items; the top bar's interval, chart type and Indicators open it at that item's
// panel, for the active pane. A side panel over the chart, the focus kept inside it.
//
//   1. Symbol: the symbol search for this pane (task 9b builds it).
//   2. Interval: the web's favourites first, then the server's list, in plain words.
//   3. Chart type: every chart type the page offers (the widget's own list), by name.
//   4. Indicators: Add indicator (a group, then a study: the built-ins and the trader's OpenScript
//      studies the page has; custom JavaScript indicators are web-only), Remove indicator (the
//      pane's studies) and Indicator settings (a study, then its settings: a number steps with
//      Left and Right, a switch turns with OK, a choice cycles with Left and Right, a colour is
//      picked from named colours; Apply posts them, OK on a number or a choice too).
//   5. Full screen, or Exit full screen (not offered in a grid of one).
//   6. Reset view: the pane's first view, the web's (Task 7c's viewport.ts).
//   7. Sync now: chart sync's Sync now.
//
// Back closes a panel, then the menu (`onClose`, which gives the focus back where it came from).
// While the screen closes it (`closing`: the focus is on its way back), Back and the arrows do
// nothing here: a step back would make a panel's row take the focus back into a menu that goes.
// A pick that changes what the pane shows (symbol, interval, chart type, studies and their
// settings) is posted and closes the menu, and is the TV's change (`markTvChange`) once the page
// shows it on the pane, within CHANGE_WAIT_MS (Task 7's review: never for a change the page
// refused); picking what the pane shows already changes nothing. Reset view and Full screen are no
// change of the setup. Until the chart is ready a pick only closes the menu.
// The hint line is the screen's; `onHint` tells it what the keys do where the focus is here.
//
// The focus never leaves the menu as a panel changes (fix round 1, finding 3). A new panel takes
// the focused row away; with nothing to catch it, Android gives the focus to the first focusable
// on screen (the top bar's symbol). react-native-tvos parks it on a focus guide above the removed
// view instead (recoverFocus), but only for a guide with autoFocus (or destinations) and only when
// the removed child is a plain view, not a ScrollView. So the trap has autoFocus, and each panel
// is one plain view of its own (`collapsable={false}`, never flattened away), made again for each
// panel: the guide holds the focus until the new panel's preferred row takes it. A row's preferred
// flag is decided as it is made (a flag that turned true later would be a requestFocus on the TV).
import { useRouter } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import {
  BackHandler,
  ScrollView,
  StyleSheet,
  TVFocusGuideView,
  type TVRemoteEvent,
  useTVEventHandler,
  View,
} from 'react-native'
import { useChartSync } from '~/core/chartsync/contract'
import { log } from '~/core/log/logger'
import type {
  Catalog,
  GridCommand,
  PaneInfo,
  StudyInput,
  StudySettings,
} from '~/dom/bridge/protocol'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { TvButton } from '~/ui/tv/TvButton'
import { useGridControls } from './controls'
import { colourName, HINT_COPY, intervalName, MENU_COPY, NAMED_COLOURS, paneLine } from './copy'
import { useGridStore } from './gridStore'
import { keyOf } from './remote'

/** How long a change waits for the page to show it before it is given up as the TV's change. */
export const CHANGE_WAIT_MS = 5_000

/** Where the menu opens: its seven items, or one item's panel (the top bar's buttons). */
export type PanePanel = 'root' | 'interval' | 'chartType' | 'indicators'

type Panel =
  | { kind: PanePanel }
  | { kind: 'add' }
  | { kind: 'category'; category: string }
  | { kind: 'remove' }
  | { kind: 'settingsPick' }
  | { kind: 'settings'; instanceId: string }
  | { kind: 'colour'; instanceId: string; key: string }

/** A panel on the menu's stack, and the item that has the focus when it shows again. */
type Step = { panel: Panel; focus?: string }

/** The library's groups, the most used first; any other group follows by name. */
const CATEGORY_ORDER = ['Trend', 'Momentum', 'Volatility', 'Volume']

/** The groups of the catalog's studies, in menu order. */
function categoriesOf(catalog: Catalog | null): string[] {
  const all = [...new Set((catalog?.studies ?? []).map((s) => s.category || MENU_COPY.other))]
  const known = CATEGORY_ORDER.filter((c) => all.includes(c))
  const rest = all.filter((c) => !CATEGORY_ORDER.includes(c)).sort((a, b) => a.localeCompare(b))
  return [...known, ...rest]
}

/** The intervals offered: the web's favourites the server has, then the server's others. */
function intervalChoices(favorites: string[], intervals: string[], current: string): string[] {
  const favs = favorites.filter((c) => intervals.includes(c))
  const list = [...new Set([...favs, ...intervals])]
  return current === '' || list.includes(current) ? list : [current, ...list]
}

/** The decimals of a step: 0.1 counts in tenths. */
function decimals(step: number): number {
  const s = String(step)
  const at = s.indexOf('.')
  return at === -1 ? 0 : s.length - at - 1
}

/** A number one step on, within its bounds, never 2.3000000000000003. */
function stepped(input: Extract<StudyInput, { kind: 'number' }>, value: number, dir: -1 | 1) {
  const step = input.step ?? 1
  let next = Number((value + dir * step).toFixed(decimals(step)))
  if (input.min !== undefined) next = Math.max(input.min, next)
  if (input.max !== undefined) next = Math.min(input.max, next)
  return next
}

/** A setting's value as its row says it. */
function shown(input: StudyInput, value: StudySettings[string]): string {
  switch (input.kind) {
    case 'number':
      return String(value)
    case 'boolean':
      return value ? MENU_COPY.on : MENU_COPY.off
    case 'choice':
      return input.options.find((o) => o.value === value)?.label ?? String(value)
    case 'color':
      return colourName(String(value))
  }
}

/**
 * Calls `mark` once the page shows the change on the pane (`shows`), within CHANGE_WAIT_MS: a
 * change the page refused, or one a new page swept away, is never the TV's.
 */
function whenShown(pane: string, shows: (p: PaneInfo) => boolean, mark: () => void) {
  const done = (p: PaneInfo | undefined) => p !== undefined && shows(p)
  if (done(useGridStore.getState().panes[pane])) {
    mark()
    return
  }
  let timer: ReturnType<typeof setTimeout> | null = null
  const off = useGridStore.subscribe((s) => {
    if (!done(s.panes[pane])) return
    if (timer !== null) clearTimeout(timer)
    off()
    mark()
  })
  timer = setTimeout(off, CHANGE_WAIT_MS)
}

export function PaneMenu({
  pane,
  start = 'root',
  closing = false,
  onClose,
  onHint,
}: {
  pane: string
  start?: PanePanel
  /** The screen is closing the menu: it stays until the focus is back where it came from. */
  closing?: boolean
  onClose: () => void
  /** What the keys do where the focus is in the menu. */
  onHint?: (hint: string) => void
}) {
  const { c } = useTheme()
  const router = useRouter()
  const controls = useGridControls()
  const sync = useChartSync()
  const info = useGridStore((s) => s.panes[pane] ?? null)
  const catalog = useGridStore((s) => s.catalog)
  const order = useGridStore((s) => s.order)
  const maximized = useGridStore((s) => s.maximized)
  const intervals = useGridStore((s) => s.intervals)
  const favorites = useGridStore((s) => s.favorites)

  const [stack, setStack] = useState<Step[]>(() => [{ panel: { kind: start } }])
  /** The settings being changed, by study, until Apply or Back. */
  const [drafts, setDrafts] = useState<Record<string, StudySettings>>({})
  /** The setting whose row has the focus on the settings panel; null on Apply or Back. */
  const [row, setRow] = useState<string | null>(null)
  const top = stack[stack.length - 1] as Step
  const panel = top.panel

  const close = useRef(onClose)
  close.current = onClose
  const closingRef = useRef(closing)
  closingRef.current = closing
  /** The stack as the last change left it, for a Back that comes before the next render. */
  const stackRef = useRef(stack)
  stackRef.current = stack
  const back = useCallback(() => {
    const s = stackRef.current
    if (s.length === 1) {
      close.current()
      return
    }
    const gone = s[s.length - 1]?.panel
    // Back from a study's settings drops what was changed there and not applied
    if (gone?.kind === 'settings') {
      setDrafts(({ [gone.instanceId]: _dropped, ...rest }) => rest)
    }
    stackRef.current = s.slice(0, -1)
    setStack(stackRef.current)
    setRow(null)
  }, [])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!closingRef.current) back()
      return true
    })
    return () => sub.remove()
  }, [back])

  // The pane is gone (a new page, a layout without it): nothing to change.
  useEffect(() => {
    if (info === null) close.current()
  }, [info])

  const push = (next: Panel, from: string) => {
    const s = stackRef.current
    stackRef.current = [
      ...s.slice(0, -1),
      { ...(s[s.length - 1] as Step), focus: from },
      { panel: next },
    ]
    setStack(stackRef.current)
    setRow(null)
  }

  /** Posts a change and closes; the TV's change once the page shows it. */
  const change = (c: GridCommand & { pane: string }, shows: (p: PaneInfo) => boolean) => {
    onClose()
    if (controls === null || !controls.ready) return
    controls.post(c)
    whenShown(c.pane, shows, () => sync?.markTvChange())
  }
  /** A command that is no change of the setup: posted, and the menu closes. */
  const run = (c: GridCommand) => {
    onClose()
    if (controls === null || !controls.ready) return
    controls.post(c)
  }

  const study =
    panel.kind === 'settings' || panel.kind === 'colour'
      ? (info?.studies.find((s) => s.instanceId === panel.instanceId) ?? null)
      : null
  const inputs = study?.inputs ?? []
  const draft = study === null ? {} : (drafts[study.instanceId] ?? {})
  const draftOf = (i: StudyInput): StudySettings[string] =>
    Object.hasOwn(draft, i.key) ? (draft[i.key] as StudySettings[string]) : i.value
  const setDraft = (key: string, value: StudySettings[string]) => {
    if (study === null) return
    const id = study.instanceId
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? {}), [key]: value } }))
  }
  /** The settings changed from what the study has now. */
  const patch = (): StudySettings => {
    const out: StudySettings = {}
    for (const i of inputs) {
      const v = draftOf(i)
      if (v !== i.value) out[i.key] = v
    }
    return out
  }
  const apply = () => {
    if (study === null) return
    const p = patch()
    if (Object.keys(p).length === 0) {
      onClose()
      return
    }
    const id = study.instanceId
    change({ op: 'studySettings', pane, instanceId: id, settings: p }, (now) => {
      const s = now.studies.find((x) => x.instanceId === id)
      return (
        s !== undefined &&
        Object.entries(p).every(([k, v]) => s.inputs?.find((i) => i.key === k)?.value === v)
      )
    })
  }

  // Left and Right on a number or a choice: its draft moves by one, from the latest draft (a held
  // key repeats faster than the screen draws).
  const stepRef = useRef<(dir: -1 | 1) => void>(() => {})
  stepRef.current = (dir) => {
    if (panel.kind !== 'settings' || row === null || study === null) return
    const input = inputs.find((i) => i.key === row)
    if (input === undefined || (input.kind !== 'number' && input.kind !== 'choice')) return
    const id = study.instanceId
    setDrafts((d) => {
      const mine = d[id] ?? {}
      const now = Object.hasOwn(mine, input.key) ? mine[input.key] : input.value
      let next: StudySettings[string] | undefined
      if (input.kind === 'number') next = stepped(input, Number(now), dir)
      else {
        const at = input.options.findIndex((o) => o.value === now)
        const n = input.options.length
        next = input.options[(((at + dir) % n) + n) % n]?.value
      }
      return next === undefined ? d : { ...d, [id]: { ...mine, [input.key]: next } }
    })
  }
  const onKey = useCallback((e: TVRemoteEvent) => {
    if (closingRef.current) return
    const key = keyOf(e)
    if (key === 'left') stepRef.current(-1)
    if (key === 'right') stepRef.current(1)
  }, [])
  useTVEventHandler(onKey)

  // The hint line: what the keys do where the focus is here.
  const focusedInput = panel.kind === 'settings' ? inputs.find((i) => i.key === row) : undefined
  const [onButton, setOnButton] = useState<'apply' | 'back' | null>(null)
  const hint =
    panel.kind === 'root'
      ? HINT_COPY.menu
      : panel.kind !== 'settings'
        ? HINT_COPY.submenu
        : onButton === 'back'
          ? HINT_COPY.back
          : focusedInput === undefined
            ? HINT_COPY.apply
            : focusedInput.kind === 'boolean'
              ? HINT_COPY.toggle
              : focusedInput.kind === 'color'
                ? HINT_COPY.colour
                : HINT_COPY.stepper
  const hinted = useRef(onHint)
  hinted.current = onHint
  useEffect(() => hinted.current?.(hint), [hint])

  if (info === null) return null

  const rows: MenuItem[] = []
  let title = ''
  switch (panel.kind) {
    case 'root': {
      title = paneLine(info, catalog)
      const typeName = catalog?.chartTypes.find((t) => t.id === info.chartType)?.name
      rows.push(
        {
          id: 'pane-menu-symbol',
          label: MENU_COPY.symbol,
          value: info.symbol,
          onPress: () => {
            onClose()
            router.push(`/search?pane=${pane}`)
          },
        },
        {
          id: 'pane-menu-interval',
          label: MENU_COPY.interval,
          value: intervalName(info.interval),
          onPress: () => push({ kind: 'interval' }, 'pane-menu-interval'),
        },
        {
          id: 'pane-menu-charttype',
          label: MENU_COPY.chartType,
          value: typeName ?? info.chartType,
          onPress: () => push({ kind: 'chartType' }, 'pane-menu-charttype'),
        },
        {
          id: 'pane-menu-indicators',
          label: MENU_COPY.indicators,
          value: info.studies.length > 0 ? String(info.studies.length) : undefined,
          onPress: () => push({ kind: 'indicators' }, 'pane-menu-indicators'),
        },
      )
      if (order.length > 1 || maximized === pane) {
        const full = maximized === pane
        rows.push({
          id: 'pane-menu-fullscreen',
          label: full ? MENU_COPY.exitFullScreen : MENU_COPY.fullScreen,
          onPress: () => run({ op: 'maximize', pane: full ? null : pane }),
        })
      }
      rows.push(
        {
          id: 'pane-menu-reset',
          label: MENU_COPY.reset,
          onPress: () => run({ op: 'fit', pane }),
        },
        {
          id: 'pane-menu-sync',
          label: MENU_COPY.syncNow,
          onPress: () => {
            onClose()
            sync?.syncNow().catch((e: unknown) => log.warn('chart', 'Sync now failed', e))
          },
        },
      )
      break
    }
    case 'interval':
      title = MENU_COPY.interval
      for (const code of intervalChoices(favorites, intervals, info.interval)) {
        rows.push({
          id: `pane-menu-interval-${code}`,
          label: intervalName(code),
          current: code === info.interval,
          onPress: () =>
            code === info.interval
              ? onClose()
              : change({ op: 'interval', pane, interval: code }, (p) => p.interval === code),
        })
      }
      break
    case 'chartType':
      title = MENU_COPY.chartType
      for (const t of catalog?.chartTypes ?? []) {
        rows.push({
          id: `pane-menu-charttype-${t.id}`,
          label: t.name,
          current: t.id === info.chartType,
          onPress: () =>
            t.id === info.chartType
              ? onClose()
              : change({ op: 'chartType', pane, chartType: t.id }, (p) => p.chartType === t.id),
        })
      }
      break
    case 'indicators':
      title = MENU_COPY.indicators
      rows.push({
        id: 'pane-menu-add',
        label: MENU_COPY.add,
        onPress: () => push({ kind: 'add' }, 'pane-menu-add'),
      })
      if (info.studies.length > 0) {
        rows.push(
          {
            id: 'pane-menu-remove',
            label: MENU_COPY.remove,
            onPress: () => push({ kind: 'remove' }, 'pane-menu-remove'),
          },
          {
            id: 'pane-menu-settings',
            label: MENU_COPY.settings,
            onPress: () => push({ kind: 'settingsPick' }, 'pane-menu-settings'),
          },
        )
      }
      break
    case 'add':
      title = MENU_COPY.add
      for (const category of categoriesOf(catalog)) {
        const id = `pane-menu-category-${category}`
        rows.push({
          id,
          label: category,
          onPress: () => push({ kind: 'category', category }, id),
        })
      }
      break
    case 'category': {
      title = panel.category
      const studies = (catalog?.studies ?? [])
        .filter((s) => (s.category || MENU_COPY.other) === panel.category)
        .sort((a, b) => a.name.localeCompare(b.name))
      for (const s of studies) {
        const count = (p: PaneInfo) => p.studies.filter((x) => x.indicatorId === s.id).length
        const before = count(info)
        rows.push({
          id: `pane-menu-study-${s.id}`,
          label: s.name,
          onPress: () =>
            change({ op: 'addStudy', pane, indicatorId: s.id }, (p) => count(p) > before),
        })
      }
      break
    }
    case 'remove':
      title = MENU_COPY.remove
      for (const s of info.studies) {
        rows.push({
          id: `pane-menu-remove-${s.instanceId}`,
          label: s.name,
          onPress: () =>
            change(
              { op: 'removeStudy', pane, instanceId: s.instanceId },
              (p) => !p.studies.some((x) => x.instanceId === s.instanceId),
            ),
        })
      }
      break
    case 'settingsPick':
      title = MENU_COPY.settings
      for (const s of info.studies) {
        const id = `pane-menu-settings-${s.instanceId}`
        rows.push({
          id,
          label: s.name,
          onPress: () => push({ kind: 'settings', instanceId: s.instanceId }, id),
        })
      }
      break
    case 'colour': {
      const input = inputs.find((i) => i.key === panel.key)
      title = input?.label ?? ''
      const now = input === undefined ? '' : String(draftOf(input)).toLowerCase()
      for (const colour of NAMED_COLOURS) {
        rows.push({
          id: `study-colour-${colour.name}`,
          label: colour.name,
          prefer: colour.hex === now,
          swatch: colour.hex,
          onPress: () => {
            setDraft(panel.key, colour.hex)
            back()
          },
        })
      }
      break
    }
    case 'settings':
      title = study?.name ?? ''
      break
  }

  const preferredId = top.focus ?? rows.find((r) => r.prefer ?? r.current)?.id ?? rows[0]?.id
  const panelKey = `${stack.length}:${JSON.stringify(panel)}`

  return (
    <View
      testID="pane-menu"
      style={[styles.panel, { backgroundColor: c.card, borderColor: c.border }]}
    >
      <TVFocusGuideView
        testID="pane-menu-trap"
        autoFocus
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={styles.trap}
      >
        <Text testID="pane-menu-title" variant="heading" numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <View key={panelKey} testID="pane-menu-panel" collapsable={false} style={styles.body}>
          {panel.kind === 'settings' ? (
            <SettingsPanel
              inputs={inputs}
              focus={top.focus}
              draftOf={draftOf}
              onRow={(key) => {
                setRow(key)
                setOnButton(null)
              }}
              onButton={(b) => {
                setRow(null)
                setOnButton(b)
              }}
              onPressRow={(input) => {
                if (input.kind === 'boolean') setDraft(input.key, !draftOf(input))
                else if (input.kind === 'color') {
                  push(
                    { kind: 'colour', instanceId: study?.instanceId ?? '', key: input.key },
                    `study-input-${input.key}`,
                  )
                } else apply()
              }}
              onApply={apply}
              onBack={back}
            />
          ) : (
            <ScrollView style={styles.list}>
              {rows.map((r) => (
                <MenuRow key={r.id} item={r} preferred={r.id === preferredId} />
              ))}
            </ScrollView>
          )}
        </View>
      </TVFocusGuideView>
    </View>
  )
}

type MenuItem = {
  id: string
  label: string
  /** What the item is now, on its right. */
  value?: string
  /** This is what the pane shows now: marked, and focused as the panel opens. */
  current?: boolean
  /** Focused as the panel opens, without a mark (the colour a setting has). */
  prefer?: boolean
  /** A colour's own colour, beside its name. */
  swatch?: string
  onPress: () => void
}

function MenuRow({ item, preferred }: { item: MenuItem; preferred: boolean }) {
  const { c } = useTheme()
  // decided as the row is made, never after: a panel's rows are made again with each panel
  const [pref] = useState(preferred)
  const right: ReactNode = item.current ? (
    <Text variant="caption" tone="muted">
      {MENU_COPY.current}
    </Text>
  ) : item.value !== undefined ? (
    <Text tone="muted" numberOfLines={1} style={styles.value}>
      {item.value}
    </Text>
  ) : null
  return (
    <Focusable testID={item.id} preferred={pref} onPress={item.onPress} style={styles.item}>
      <View style={styles.row}>
        {item.swatch === undefined ? null : (
          <View style={[styles.swatch, { backgroundColor: item.swatch, borderColor: c.border }]} />
        )}
        <Text numberOfLines={1} style={styles.label}>
          {item.label}
        </Text>
        {right}
      </View>
    </Focusable>
  )
}

/** A study's settings: one row each, then Apply and Back. */
function SettingsPanel({
  inputs,
  focus,
  draftOf,
  onRow,
  onButton,
  onPressRow,
  onApply,
  onBack,
}: {
  inputs: StudyInput[]
  /** The row that has the focus when the panel shows again (back from the colours). */
  focus?: string
  draftOf: (i: StudyInput) => StudySettings[string]
  onRow: (key: string) => void
  onButton: (b: 'apply' | 'back') => void
  onPressRow: (i: StudyInput) => void
  onApply: () => void
  onBack: () => void
}) {
  const first = focus ?? (inputs[0] === undefined ? 'study-apply' : `study-input-${inputs[0].key}`)
  return (
    <>
      <ScrollView style={styles.list}>
        {inputs.map((i) => {
          const id = `study-input-${i.key}`
          return (
            <Focusable
              key={i.key}
              testID={id}
              preferred={id === first}
              onFocus={() => onRow(i.key)}
              onPress={() => onPressRow(i)}
              style={styles.item}
            >
              <View style={styles.row}>
                <Text numberOfLines={1} style={styles.label}>
                  {i.label}
                </Text>
                <Text testID={`${id}-value`} tone="muted" numberOfLines={1} style={styles.value}>
                  {shown(i, draftOf(i))}
                </Text>
              </View>
            </Focusable>
          )
        })}
      </ScrollView>
      <View style={styles.buttons}>
        <TvButton
          testID="study-apply"
          label={MENU_COPY.apply}
          preferred={first === 'study-apply'}
          onFocus={() => onButton('apply')}
          onPress={onApply}
        />
        <TvButton
          testID="study-back"
          label={MENU_COPY.back}
          onFocus={() => onButton('back')}
          onPress={onBack}
        />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 380,
    padding: spacing.md,
    borderLeftWidth: 1,
  },
  trap: { flex: 1 },
  title: { marginBottom: spacing.sm },
  body: { flexShrink: 1 },
  list: { flexGrow: 0, flexShrink: 1 },
  item: { marginVertical: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  label: { flex: 1 },
  value: { flexShrink: 1, maxWidth: 160, textAlign: 'right' },
  swatch: { width: 20, height: 20, borderRadius: 10, borderWidth: 1 },
  buttons: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
})
