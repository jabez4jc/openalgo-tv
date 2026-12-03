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
//   7. Sync now: chart sync's Sync now, where it can bring the web's setup or look for it again;
//      not where chart sync is off, for a device without Charts, or for an app too old for the
//      web's setup (task 10 fix round 1, finding 2: nothing there to bring).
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
// The focus never leaves the menu as a panel changes (fix round 1, finding 3; task 11c). A new
// panel takes the focused row away; with nothing to catch it, Android gives the focus to the first
// focusable on screen (the top bar's symbol). react-native-tvos 0.88.1 parks it on the nearest
// focus guide above a removed view that had it (ReactViewGroup.recoverFocus, for a guide with
// autoFocus or destinations), so the trap has autoFocus; the new panel's preferred view then takes
// it as it is put on screen. Nothing else catches it: with no preferred view the library looks for
// a first focusable only under the view the row was taken from (the old list, emptied by the same
// change), finds none and lets the guide go, and the focus goes to the top bar (task 11c, the
// owner's TV). So every panel makes exactly one view the preferred one, and it is a View: Android
// honours hasTVPreferredFocus only on a View (ReactViewManager), never on a TextInput. Each panel
// is one plain view of its own (`collapsable={false}`, never flattened away), made again for each
// panel. A view's preferred flag is decided as it is made (a flag that turned true later would be
// a requestFocus on the TV).
//
// Task 9b (from task 9a's review, design 5.0):
// - A settings row looks like its control: a number and a choice have their Left and Right arrows
//   drawn as shapes around the value (an arrow is dimmed where the number can go no further), a
//   switch its track and knob beside On or Off, a colour its swatch beside its name. OK on a
//   number or a choice applies only when something changed; otherwise it does nothing.
// - A setting its study turns off for now (`activeWhen`) is dimmed, and OK and Left/Right do
//   nothing on it, the hint says so; a switch turned in the menu enables what it governs at once
//   (conditions.ts reads the condition against the draft).
// - The lists inset their rows (ROW_INSET), so the focus ring's 1.05 grow is never cut.
// - A change the page refuses says "Could not change <thing>" on one line (changes.ts).
// - Symbol opens the search with the pane's id encoded (`onSearch`, or the router).
//
// Task 10 (carried from task 9b's review, design 5.0):
// - C2: an option or a future never looks like another: the title and the Symbol value say it as
//   the top bar does (symbolLabel: strike, side and a compact expiry); the title may take two lines.
//   Milestone 3, task 9b (the owner's TV: with NATURALGAS 325 CE 23 Dec the Symbol row read
//   "Sym..." with its value on two lines): a row's label is never cut, and its value gives way, on
//   one line, its words ending in an ellipsis; the title names the contract whole.
// - C3: the hint on a number or a choice offers "OK: apply" only once something on the panel
//   changed; until then OK does nothing there.
// - C4: a setting its study turns off dims what it says, never its focus ring.
// - C7: a colour's swatch has an outline that reads at 3 m in both themes (Black, White).
// - A change the TV made and Sync now go through the page (GridControls), which keeps the TV's
//   desk (tvDesk.ts): Sync now lets the TV's changes go and builds the chart over the web's setup.
//
// M2 final review (finding 1): a study's Apply and Back are one focus guide across the panel,
// inset as the rows are, entered at Apply, so Left and Right on a row only step its value and Down
// from the last row reaches Apply, never Back; once something changed, the hints say Back cancels
// the changes.
//
// Task 11b (ruling M2-R23, the owner's TV: Trend lists about 41 studies, Momentum about 30, one
// D-pad step a row):
// - Add indicator has a Type to find field at its top, typed with the TV keyboard: what is typed
//   finds studies by name in every group, whatever the case, and they take the groups' place
//   under it (Down goes into them, OK adds one); words that find nothing say so. Back closes the
//   TV keyboard (the system's), then the panel. With the field empty the groups are as before.
//   While the field has the focus no row is made as the preferred one, so the rows the words make
//   never take the focus out of it (fix round 1, finding 2).
// - Task 11c (the owner's TV: Add indicator opened with the focus on the top bar's symbol): the
//   field is framed (TvTextField). Its box, a View, is the panel's preferred view as Add indicator
//   opens, so it takes the focus there, with no keyboard; OK in it gives the focus to the field's
//   TextInput, which opens the TV keyboard. Back on Add indicator from a group, or Page Up and
//   Page Down there, give the focus to that row instead, not to the field.
// - Task 11c fix round 1: the keyboard's Done key closes the keyboard and gives the focus back to
//   the field's box (made again as the preferred view: Done blurs the field, and Android would
//   give the focus to the top bar's symbol, out of the menu); the box's edge at rest is told from
//   its focus ring (3:1), and the box grows as it takes the focus, as the rows do.
// - Page Up and Page Down (the channel keys, where the remote has them) move the focus a page,
//   PAGE_ROWS rows, along a list: the row there is made again as the preferred one, as a panel
//   that shows again gives the focus back to its row.
import { useRouter } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  type HostInstance,
  ScrollView,
  StyleSheet,
  TVFocusGuideView,
  type TVRemoteEvent,
  useTVEventHandler,
  View,
} from 'react-native'
import { useChartSync } from '~/core/chartsync/contract'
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
import { TvTextField } from '~/ui/tv/TvTextField'
import { whenShown } from './changes'
import { activeSettings } from './conditions'
import { useGridControls } from './controls'
import {
  colourName,
  findNone,
  HINT_COPY,
  intervalName,
  MENU_COPY,
  NAMED_COLOURS,
  paneLine,
  REFUSED_COPY,
  symbolLabel,
  syncNowOffered,
} from './copy'
import { useGridStore } from './gridStore'
import { keyOf } from './remote'
import { searchHref } from './SearchScreen'

/** The menu's width, in dp: a side panel over the chart's right edge. */
export const PANE_MENU_WIDTH = 380
/**
 * How far the lists inset their rows, in dp: at least what the focus grow (1.05) adds on each side
 * of a row as wide as the panel's (task 9b).
 */
export const ROW_INSET = 10

/** The rows Page Up and Page Down move the focus by (task 11b): about a panel's height. */
export const PAGE_ROWS = 7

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

/** Where the focus is on a study's settings panel: a kind of row, Apply or Back. */
type SettingsSpot = 'stepper' | 'toggle' | 'colour' | 'inactive' | 'apply' | 'back'
/**
 * The settings panel's hint for each spot: with nothing changed, then once something changed,
 * when OK on a number or a choice applies (task 10, C3) and Back, the key or the button, lets the
 * change go (final review, finding 1).
 */
const SETTINGS_HINT: Readonly<Record<SettingsSpot, readonly [string, string]>> = {
  stepper: [HINT_COPY.stepper, HINT_COPY.stepperApply],
  toggle: [HINT_COPY.toggle, HINT_COPY.toggleChanged],
  colour: [HINT_COPY.colour, HINT_COPY.colourChanged],
  inactive: [HINT_COPY.inactive, HINT_COPY.inactiveChanged],
  apply: [HINT_COPY.apply, HINT_COPY.applyChanged],
  back: [HINT_COPY.back, HINT_COPY.backChanged],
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

export function PaneMenu({
  pane,
  start = 'root',
  closing = false,
  onClose,
  onHint,
  onSearch,
}: {
  pane: string
  start?: PanePanel
  /** The screen is closing the menu: it stays until the focus is back where it came from. */
  closing?: boolean
  onClose: () => void
  /** Symbol: the search for this pane (the screen's; without it, the router's). */
  onSearch?: (pane: string) => void
  /** What the keys do where the focus is in the menu. */
  onHint?: (hint: string) => void
}) {
  const { c } = useTheme()
  const router = useRouter()
  const controls = useGridControls()
  const sync = useChartSync()
  // Decided as the menu opens: a row that went while it had the focus would leave the focus
  // nowhere, and a Sync now pressed once chart sync has nothing to bring leaves the chart as it is.
  const [offerSync] = useState(() => syncNowOffered(sync?.getState().status ?? null))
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
  /** Add indicator's field: what is typed, and whether it has the focus (task 11b). */
  const [find, setFind] = useState('')
  const [onFind, setOnFind] = useState(false)
  /** Type to find's TV keyboard is up (final review (g)). */
  const [findTyping, setFindTyping] = useState(false)
  /** The row of a list that has the focus, by id, for Page Up and Page Down. */
  const listRow = useRef<string | null>(null)
  /** Page Up and Page Down made the panel's rows again this many times. */
  const [jumps, setJumps] = useState(0)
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
    if (gone?.kind === 'add') setFind('')
    setOnFind(false)
    setFindTyping(false)
    listRow.current = null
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
    if (next.kind === 'add') setFind('')
    setOnFind(false)
    setFindTyping(false)
    listRow.current = null
  }

  /**
   * Posts a change and closes; the TV's change once the page shows it, and "Could not change
   * <thing>" if the page refuses it.
   */
  const change = (
    c: GridCommand & { pane: string },
    shows: (p: PaneInfo) => boolean,
    thing: string,
  ) => {
    onClose()
    if (controls === null || !controls.ready) return
    controls.post(c)
    whenShown(c.pane, shows, controls.markTvChange, thing)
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
  /** Whether each setting can be changed now, at the draft's values (task 9b). */
  const active = activeSettings(inputs, Object.fromEntries(inputs.map((i) => [i.key, draftOf(i)])))
  const isActive = (i: StudyInput) => active.get(i.key) !== false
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
    change(
      { op: 'studySettings', pane, instanceId: id, settings: p },
      (now) => {
        const s = now.studies.find((x) => x.instanceId === id)
        return (
          s !== undefined &&
          Object.entries(p).every(([k, v]) => s.inputs?.find((i) => i.key === k)?.value === v)
        )
      },
      REFUSED_COPY.settings(study.name),
    )
  }

  // Left and Right on a number or a choice: its draft moves by one, from the latest draft (a held
  // key repeats faster than the screen draws).
  const stepRef = useRef<(dir: -1 | 1) => void>(() => {})
  stepRef.current = (dir) => {
    if (panel.kind !== 'settings' || row === null || study === null) return
    const input = inputs.find((i) => i.key === row)
    if (input === undefined || (input.kind !== 'number' && input.kind !== 'choice')) return
    if (!isActive(input)) return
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
  /** Page Up and Page Down: the focus a page along the list (task 11b). */
  const pageRef = useRef<(dir: -1 | 1) => void>(() => {})
  const onKey = useCallback((e: TVRemoteEvent) => {
    if (closingRef.current) return
    const key = keyOf(e)
    if (key === 'left') stepRef.current(-1)
    if (key === 'right') stepRef.current(1)
    if (key === 'pageUp') pageRef.current(-1)
    if (key === 'pageDown') pageRef.current(1)
  }, [])
  useTVEventHandler(onKey)

  // The hint line: what the keys do where the focus is here.
  const focusedInput = panel.kind === 'settings' ? inputs.find((i) => i.key === row) : undefined
  const [onButton, setOnButton] = useState<'apply' | 'back' | null>(null)
  /** Something on the settings panel changed: OK on a number or a choice applies it (C3). */
  const toApply = study !== null && Object.keys(patch()).length > 0
  // where the focus is on the settings panel, for its hint
  const where: SettingsSpot =
    onButton === 'back'
      ? 'back'
      : focusedInput === undefined
        ? 'apply'
        : !isActive(focusedInput)
          ? 'inactive'
          : focusedInput.kind === 'boolean'
            ? 'toggle'
            : focusedInput.kind === 'color'
              ? 'colour'
              : 'stepper'
  /** What Add indicator's field finds: studies by name in every group (task 11b). */
  const words = panel.kind === 'add' ? find.trim() : ''
  const found =
    words === ''
      ? []
      : (catalog?.studies ?? [])
          .filter((st) => st.name.toLowerCase().includes(words.toLowerCase()))
          .sort((a, b) => a.name.localeCompare(b.name))
  const hint =
    panel.kind === 'add' && onFind
      ? findTyping
        ? HINT_COPY.findTyping
        : words === ''
          ? HINT_COPY.findGroups
          : found.length > 0
            ? HINT_COPY.find
            : HINT_COPY.findEmpty
      : panel.kind === 'root'
        ? HINT_COPY.menu
        : panel.kind !== 'settings'
          ? HINT_COPY.submenu
          : SETTINGS_HINT[where][toApply ? 1 : 0]
  const hinted = useRef(onHint)
  hinted.current = onHint
  useEffect(() => hinted.current?.(hint), [hint])

  if (info === null) return null

  const rows: MenuItem[] = []
  let title = ''
  /** A study as a row: OK adds it to the pane (a group's list, or what the field found). */
  const studyRow = (st: { id: string; name: string }): MenuItem => {
    const count = (p: PaneInfo) => p.studies.filter((x) => x.indicatorId === st.id).length
    const before = count(info)
    return {
      id: `pane-menu-study-${st.id}`,
      label: st.name,
      onPress: () =>
        change(
          { op: 'addStudy', pane, indicatorId: st.id },
          (p) => count(p) > before,
          REFUSED_COPY.indicators,
        ),
    }
  }
  switch (panel.kind) {
    case 'root': {
      title = paneLine(info, catalog)
      const typeName = catalog?.chartTypes.find((t) => t.id === info.chartType)?.name
      rows.push(
        {
          id: 'pane-menu-symbol',
          label: MENU_COPY.symbol,
          value: symbolLabel(info.symbol),
          onPress: () => {
            onClose()
            if (onSearch !== undefined) onSearch(pane)
            else router.push(searchHref(pane))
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
      rows.push({
        id: 'pane-menu-reset',
        label: MENU_COPY.reset,
        onPress: () => run({ op: 'fit', pane }),
      })
      if (offerSync) {
        rows.push({
          id: 'pane-menu-sync',
          label: MENU_COPY.syncNow,
          onPress: () => {
            onClose()
            void controls?.syncNow()
          },
        })
      }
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
              : change(
                  { op: 'interval', pane, interval: code },
                  (p) => p.interval === code,
                  REFUSED_COPY.interval,
                ),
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
              : change(
                  { op: 'chartType', pane, chartType: t.id },
                  (p) => p.chartType === t.id,
                  REFUSED_COPY.chartType,
                ),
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
      if (words !== '') {
        rows.push(...found.map(studyRow))
        break
      }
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
      rows.push(...studies.map(studyRow))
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
              REFUSED_COPY.indicators,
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

  // Add indicator's field is its first focus (its box is the preferred view, task 11c); a row the
  // panel gives the focus back to wins. While the field has the focus no row is the preferred one
  // (fix round 1, finding 2): the words typed there make rows again, and a preferred one would
  // take the focus out of the field as it is made.
  const fieldFirst = panel.kind === 'add' && top.focus === undefined
  const preferredId =
    fieldFirst || onFind
      ? undefined
      : (top.focus ?? rows.find((r) => r.prefer ?? r.current)?.id ?? rows[0]?.id)
  const panelKey = `${stack.length}:${JSON.stringify(panel)}:${jumps}`
  pageRef.current = (dir) => {
    if (panel.kind === 'settings') return
    const at = rows.findIndex((r) => r.id === listRow.current)
    if (at === -1) return
    const to = Math.min(rows.length - 1, Math.max(0, at + dir * PAGE_ROWS))
    const target = rows[to]
    if (to === at || target === undefined) return
    // the row a page on, made again as the preferred one: it takes the focus
    const s = stackRef.current
    stackRef.current = [...s.slice(0, -1), { ...(s[s.length - 1] as Step), focus: target.id }]
    setStack(stackRef.current)
    setJumps((n) => n + 1)
  }
  const onListRow = (id: string) => {
    listRow.current = id
    setOnFind(false)
    setFindTyping(false)
  }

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
        <Text testID="pane-menu-title" variant="heading" numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        <View key={panelKey} testID="pane-menu-panel" collapsable={false} style={styles.body}>
          {panel.kind === 'settings' ? (
            <SettingsPanel
              inputs={inputs}
              focus={top.focus}
              draftOf={draftOf}
              isActive={isActive}
              onRow={(key) => {
                setRow(key)
                setOnButton(null)
              }}
              onButton={(b) => {
                setRow(null)
                setOnButton(b)
              }}
              onPressRow={(input) => {
                if (!isActive(input)) return
                if (input.kind === 'boolean') setDraft(input.key, !draftOf(input))
                else if (input.kind === 'color') {
                  push(
                    { kind: 'colour', instanceId: study?.instanceId ?? '', key: input.key },
                    `study-input-${input.key}`,
                  )
                } else if (Object.keys(patch()).length > 0) apply()
                // OK on a number or a choice with nothing changed: the menu stays
              }}
              onApply={apply}
              onBack={back}
            />
          ) : (
            <>
              {panel.kind === 'add' ? (
                <View testID="pane-menu-find-row" style={styles.find}>
                  <TvTextField
                    testID="pane-menu-find"
                    label={MENU_COPY.find}
                    value={find}
                    framed
                    preferred={fieldFirst}
                    onFocus={() => {
                      listRow.current = null
                      setOnFind(true)
                    }}
                    onTyping={setFindTyping}
                    onChangeText={setFind}
                    // Done: the field gives the focus back to its box (TvTextField's framed)
                    onSubmit={() => {}}
                  />
                  {words !== '' && found.length === 0 ? (
                    <Text testID="pane-menu-find-none" tone="muted" style={styles.none}>
                      {findNone(words)}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <ScrollView
                testID="pane-menu-list"
                style={styles.list}
                contentContainerStyle={styles.inset}
              >
                {rows.map((r) => (
                  <MenuRow
                    key={r.id}
                    item={r}
                    preferred={r.id === preferredId}
                    onFocus={onListRow}
                  />
                ))}
              </ScrollView>
            </>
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

function MenuRow({
  item,
  preferred,
  onFocus,
}: {
  item: MenuItem
  preferred: boolean
  /** The row took the focus (Page Up and Page Down start from it). */
  onFocus: (id: string) => void
}) {
  const { c } = useTheme()
  // decided as the row is made, never after: a panel's rows are made again with each panel
  const [pref] = useState(preferred)
  const right: ReactNode = item.current ? (
    <Text variant="caption" tone="muted">
      {MENU_COPY.current}
    </Text>
  ) : item.value !== undefined ? (
    <Text
      testID={`${item.id}-value`}
      tone="muted"
      numberOfLines={1}
      ellipsizeMode="tail"
      style={styles.rowValue}
    >
      {item.value}
    </Text>
  ) : null
  return (
    <Focusable
      testID={item.id}
      preferred={pref}
      onFocus={() => onFocus(item.id)}
      onPress={item.onPress}
      style={styles.item}
    >
      <View style={styles.row}>
        {item.swatch === undefined ? null : (
          <View
            testID={`swatch-${item.id}`}
            style={[
              styles.swatch,
              { backgroundColor: item.swatch, borderColor: c.mutedForeground },
            ]}
          />
        )}
        {/* beside a value the label is never cut: the value gives way (task 9b) */}
        <Text
          numberOfLines={1}
          style={item.value !== undefined && !item.current ? styles.labelWhole : styles.label}
        >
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
  isActive,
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
  /** The setting can be changed now (its study does not turn it off). */
  isActive: (i: StudyInput) => boolean
  onRow: (key: string) => void
  onButton: (b: 'apply' | 'back') => void
  onPressRow: (i: StudyInput) => void
  onApply: () => void
  onBack: () => void
}) {
  const first = focus ?? (inputs[0] === undefined ? 'study-apply' : `study-input-${inputs[0].key}`)
  /** Apply's view: where the focus enters Apply and Back from the rows. */
  const [apply, setApply] = useState<HostInstance | null>(null)
  // One array while Apply's view stays (task 11a): react-native-tvos sends the guide's destinations
  // to Android by a command each time it is handed a new one, and a stepped value renders again.
  const destinations = useMemo(() => (apply === null ? undefined : [apply]), [apply])
  return (
    <>
      <ScrollView testID="study-list" style={styles.list} contentContainerStyle={styles.inset}>
        {inputs.map((i) => {
          const id = `study-input-${i.key}`
          const on = isActive(i)
          return (
            <Focusable
              key={i.key}
              testID={id}
              preferred={id === first}
              onFocus={() => onRow(i.key)}
              onPress={() => onPressRow(i)}
              style={styles.item}
            >
              {/* an inactive setting dims what it says; its focus ring stays whole (C4) */}
              <View testID={`content-${id}`} style={[styles.row, on ? null : styles.off]}>
                <Text numberOfLines={1} style={styles.label}>
                  {i.label}
                </Text>
                <Control input={i} value={draftOf(i)} />
              </View>
            </Focusable>
          )
        })}
      </ScrollView>
      {/*
        Apply and Back (final review, finding 1): one focus guide across the panel's width, its
        buttons inset as the rows are, entered at Apply. Inside the menu's trap Android's focus
        search sees only the trap's children; from a row it sees this guide as one view (a guide
        with destinations, the focus outside it), whose rect spans the panel: never left or right
        of a row, so Left and Right stay on the row (they step its value), and Down from the last
        row enters at Apply, never at Back, which would let the change go. Inside, Left and Right
        move between Apply and Back, and Up goes back to the rows.
      */}
      <TVFocusGuideView testID="study-buttons" destinations={destinations} style={styles.buttons}>
        <TvButton
          ref={setApply}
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
      </TVFocusGuideView>
    </>
  )
}

/**
 * A setting's value drawn as its control (task 9b): a number or a choice between its Left and Right
 * arrows (shapes, not text; an arrow is dimmed where a number can go no further), a switch as its
 * words beside a track and knob, a colour as its swatch beside its name.
 */
function Control({ input, value }: { input: StudyInput; value: StudySettings[string] }) {
  const theme = useTheme()
  const { c } = theme
  const key = input.key
  const words = (
    <Text testID={`study-input-${key}-value`} tone="muted" numberOfLines={1} style={styles.value}>
      {shown(input, value)}
    </Text>
  )
  switch (input.kind) {
    case 'number':
    case 'choice': {
      const n = Number(value)
      const atLeast = input.kind === 'number' && input.min !== undefined && n <= input.min
      const atMost = input.kind === 'number' && input.max !== undefined && n >= input.max
      return (
        <View style={styles.control}>
          <View
            testID={`study-less-${key}`}
            style={[styles.less, { borderRightColor: c.foreground }, atLeast ? styles.dim : null]}
          />
          {words}
          <View
            testID={`study-more-${key}`}
            style={[styles.more, { borderLeftColor: c.foreground }, atMost ? styles.dim : null]}
          />
        </View>
      )
    }
    case 'boolean':
      return (
        <View style={styles.control}>
          {words}
          <View
            testID={`study-switch-${key}`}
            style={[
              styles.track,
              { backgroundColor: value === true ? theme.entered : c.mutedForeground },
            ]}
          >
            <View
              testID={`study-knob-${key}`}
              style={[styles.knob, { alignSelf: value === true ? 'flex-end' : 'flex-start' }]}
            />
          </View>
        </View>
      )
    case 'color':
      return (
        <View style={styles.control}>
          <View
            testID={`study-swatch-${key}`}
            style={[
              styles.swatch,
              { backgroundColor: String(value), borderColor: c.mutedForeground },
            ]}
          />
          {words}
        </View>
      )
  }
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: PANE_MENU_WIDTH,
    padding: spacing.md,
    borderLeftWidth: 1,
  },
  trap: { flex: 1 },
  title: { marginBottom: spacing.sm },
  body: { flexShrink: 1 },
  // Add indicator's field, inset as the rows are: its box's focus grow (1.05) is never cut
  find: { paddingHorizontal: ROW_INSET, marginBottom: spacing.xs },
  none: { marginTop: spacing.sm },
  list: { flexGrow: 0, flexShrink: 1 },
  // the rows' focus grow fits inside the list (task 9b)
  inset: { paddingHorizontal: ROW_INSET, paddingVertical: ROW_INSET / 2 },
  off: { opacity: 0.4 },
  dim: { opacity: 0.3 },
  control: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  less: {
    width: 0,
    height: 0,
    borderTopWidth: 7,
    borderBottomWidth: 7,
    borderRightWidth: 10,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  more: {
    width: 0,
    height: 0,
    borderTopWidth: 7,
    borderBottomWidth: 7,
    borderLeftWidth: 10,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  track: { width: 40, height: 22, borderRadius: 11, padding: 3, justifyContent: 'center' },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#ffffff' },
  item: { marginVertical: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  label: { flex: 1 },
  // a row's label beside its value: its own width, and the room left over (task 9b)
  labelWhole: { flexGrow: 1, flexShrink: 0 },
  value: { flexShrink: 1, maxWidth: 160, textAlign: 'right' },
  // a row's value (the Symbol's, an interval's name): it gives way on one line, never the label
  rowValue: { flexShrink: 1, minWidth: 0, textAlign: 'right' },
  // an outline in the muted foreground reads at 3 m around Black and White in both themes (C7)
  swatch: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  // across the panel, its buttons inset as the rows are (final review, finding 1)
  buttons: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: ROW_INSET,
  },
})
