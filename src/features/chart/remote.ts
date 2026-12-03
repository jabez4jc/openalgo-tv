// The remote on the chart (TV design 5.3, 6.2; ruling M2-R16): a pure reducer from a key to the
// page's commands and what the screen does next. The screen keeps the state and follows the focus
// (onPaneFocus, onTopBarFocus, onToolbarFocus) and the page (syncMaximized).
// - The grid: the Android focus engine moves between the panes (arrows are not handled here).
//   Select enters the focused pane; Menu takes the focus to the top bar; Play/Pause maximizes the
//   focused pane or restores it; Back restores a maximized pane, else it is the app's to leave.
// - Inside a pane: Left and Right scroll, Up zooms in and Down out, Select and Menu open the pane
//   menu, Play/Pause toggles the pane's full screen, Back leaves to the grid.
// - The top bar (and the pane notice's Reload, which sits above the chart): Back returns the focus
//   to the pane. Down from a top bar button goes to the active pane too (0.1.1, from the owner's TV:
//   it went to the pane under the button and made that one active): each top bar button names the
//   active pane's overlay as its native Down (TopBar), so the focus engine moves there on the key
//   down, and the screen asks that overlay for the focus as it is (`askPane`, task 9b's ask), never
//   making the overlays again as Back does, which would take the focus from where it just landed.
//   While the line under the top bar shows a button (Reload, Sync now), that button is the top
//   bar's Down instead, and its own native Down is the active pane (ChartScreen).
// - The chart tools: Back returns the focus to the pane it came from. Up is the focus engine's:
//   each tool names that pane's view as its native Up (ChartToolbar), so the focus moves on the
//   key down with no round through here; along the row the focus engine moves too.
// - The channel keys (Page Up and Page Down) are nothing to the chart: a long list takes them
//   (the pane menu, task 11b, ruling M2-R23).
import type { GridCommand } from '~/dom/bridge/protocol'

export type RemoteKey =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'back'
  | 'playPause'
  | 'menu'
  /** The channel keys, where the remote has them: a page in a long list (task 11b, M2-R23). */
  | 'pageUp'
  | 'pageDown'

export type RemoteMode =
  | { kind: 'grid' }
  | { kind: 'pane'; pane: string }
  | { kind: 'topBar' }
  | { kind: 'toolbar' }

/** Where the focus is, the pane it was last on, and the pane the page has maximized. */
export type RemoteState = { mode: RemoteMode; focused: string | null; maximized: string | null }

export type RemoteEffect = null | 'openMenu' | 'focusTopBar' | 'focusPane' | 'askPane' | 'leaveApp'

/** `handled` false lets Android's Back go on: out of the app. */
export type RemoteResult = {
  state: RemoteState
  commands: GridCommand[]
  effect: RemoteEffect
  handled: boolean
}

/** The chart opens in the grid, with no pane focused yet. */
export const REMOTE_START: RemoteState = Object.freeze({
  mode: Object.freeze({ kind: 'grid' as const }),
  focused: null,
  maximized: null,
})

const done = (
  state: RemoteState,
  commands: GridCommand[] = [],
  effect: RemoteEffect = null,
): RemoteResult => ({ state, commands, effect, handled: true })
const passOn = (state: RemoteState): RemoteResult => ({
  state,
  commands: [],
  effect: null,
  handled: false,
})

/** Full screen for `pane`, or the grid again when it is the one maximized. */
function fullScreen(s: RemoteState, pane: string): RemoteResult {
  const next = s.maximized === pane ? null : pane
  return done({ ...s, maximized: next }, [{ op: 'maximize', pane: next }])
}

export function onRemoteKey(s: RemoteState, key: RemoteKey): RemoteResult {
  const m = s.mode
  switch (m.kind) {
    case 'pane': {
      const pane = m.pane
      switch (key) {
        case 'left':
          return done(s, [{ op: 'pan', pane, dir: -1 }])
        case 'right':
          return done(s, [{ op: 'pan', pane, dir: 1 }])
        case 'up':
          return done(s, [{ op: 'zoom', pane, dir: 1 }])
        case 'down':
          return done(s, [{ op: 'zoom', pane, dir: -1 }])
        case 'select':
        case 'menu':
          return done(s, [], 'openMenu')
        case 'back':
          return done({ ...s, mode: { kind: 'grid' }, focused: pane })
        case 'playPause':
          return fullScreen(s, pane)
      }
      return passOn(s)
    }
    case 'grid':
      switch (key) {
        case 'select':
          return s.focused === null
            ? passOn(s)
            : done({ ...s, mode: { kind: 'pane', pane: s.focused } })
        case 'back':
          if (s.maximized !== null) {
            return done({ ...s, maximized: null }, [{ op: 'maximize', pane: null }])
          }
          return { ...passOn(s), effect: 'leaveApp' }
        case 'menu':
          return done(s, [], 'focusTopBar')
        case 'playPause':
          return s.focused === null ? passOn(s) : fullScreen(s, s.focused)
        default:
          // the arrows: the focus engine moves between the panes
          return passOn(s)
      }
    case 'topBar':
      if (key === 'back') return done(s, [], 'focusPane')
      // the focus engine's move comes first (the button's native Down): the ask follows it there
      if (key === 'down') return { ...passOn(s), effect: 'askPane' }
      return passOn(s)
    case 'toolbar':
      if (key === 'back') return done(s, [], 'focusPane')
      if (key === 'menu') return done(s, [], 'focusTopBar')
      return passOn(s)
  }
}

/**
 * A pane's overlay took the focus: the grid, on that pane. Inside a pane its own view taking the
 * focus changes nothing.
 */
export function onPaneFocus(s: RemoteState, pane: string): RemoteState {
  if (s.mode.kind === 'pane' && s.mode.pane === pane) return s
  return { ...s, mode: { kind: 'grid' }, focused: pane }
}

/**
 * The chart's cover took the focus while the page loads (task 9a): the grid, with no pane yet, so
 * the remote is never left thinking the focus is in the top bar or the tools.
 */
export const onCoverFocus = (s: RemoteState): RemoteState =>
  s.mode.kind === 'grid' ? s : { ...s, mode: { kind: 'grid' } }

/** The top bar (or the pane notice's Reload) took the focus. */
export const onTopBarFocus = (s: RemoteState): RemoteState => ({ ...s, mode: { kind: 'topBar' } })

/** The chart tools took the focus. */
export const onToolbarFocus = (s: RemoteState): RemoteState => ({
  ...s,
  mode: { kind: 'toolbar' },
})

/** The pane the page has maximized now. */
export const syncMaximized = (s: RemoteState, id: string | null): RemoteState =>
  s.maximized === id ? s : { ...s, maximized: id }

const KEYS: Readonly<Record<string, RemoteKey>> = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  select: 'select',
  playPause: 'playPause',
  menu: 'menu',
  channelUp: 'pageUp',
  channelDown: 'pageDown',
}

/**
 * A remote event as a key: a key down only (Android sends `eventKeyAction` 0 for a key down, again
 * while it is held, and 1 for its key up). Back is not one: Android's BackHandler has it.
 */
export function keyOf(e: {
  eventType: string
  eventKeyAction?: number | string
}): RemoteKey | null {
  if (e.eventKeyAction !== undefined && Number(e.eventKeyAction) === 1) return null
  return Object.hasOwn(KEYS, e.eventType) ? (KEYS[e.eventType] as RemoteKey) : null
}
