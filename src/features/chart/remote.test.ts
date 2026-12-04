// The remote on the chart (TV design 5.3, 6.2; Review Focus 3): a pure reducer turns each key into
// the page's commands and what the screen does next. In the grid the Android focus engine moves
// between the panes; Select enters one, where the arrows scroll and zoom; Back always goes one
// step back, and in the grid with nothing maximized it is the app's to leave.
import type { GridCommand } from '~/dom/bridge/protocol'
import {
  keyOf,
  onCoverFocus,
  onPaneFocus,
  onRemoteKey,
  onToolbarFocus,
  onTopBarFocus,
  REMOTE_START,
  type RemoteKey,
  type RemoteState,
  syncMaximized,
} from './remote'

const grid = (focused: string | null = 'p1', maximized: string | null = null): RemoteState => ({
  mode: { kind: 'grid' },
  focused,
  maximized,
})
const inPane = (pane = 'p1', maximized: string | null = null): RemoteState => ({
  mode: { kind: 'pane', pane },
  focused: pane,
  maximized,
})
const topBar: RemoteState = { mode: { kind: 'topBar' }, focused: 'p1', maximized: null }
const toolbar: RemoteState = { mode: { kind: 'toolbar' }, focused: 'p1', maximized: null }

const pan = (pane: string, dir: -1 | 1): GridCommand => ({ op: 'pan', pane, dir })
const zoom = (pane: string, dir: -1 | 1): GridCommand => ({ op: 'zoom', pane, dir })

describe('each key in each place (Review Focus 3)', () => {
  test.each<[string, RemoteState, RemoteKey, Partial<ReturnType<typeof onRemoteKey>>]>([
    [
      'grid, focused p1: Select enters p1',
      grid('p1'),
      'select',
      { state: inPane('p1'), commands: [], effect: null, handled: true },
    ],
    ['pane p1: Left scrolls back', inPane(), 'left', { commands: [pan('p1', -1)], handled: true }],
    ['pane p1: Right scrolls on', inPane(), 'right', { commands: [pan('p1', 1)], handled: true }],
    ['pane p1: Up zooms in', inPane(), 'up', { commands: [zoom('p1', 1)], handled: true }],
    ['pane p1: Down zooms out', inPane(), 'down', { commands: [zoom('p1', -1)], handled: true }],
    ['pane: Select opens the menu', inPane(), 'select', { commands: [], effect: 'openMenu' }],
    ['pane: Menu opens the menu', inPane(), 'menu', { commands: [], effect: 'openMenu' }],
    [
      'pane: Back leaves to the grid',
      inPane('p1'),
      'back',
      { state: grid('p1'), commands: [], effect: null, handled: true },
    ],
    [
      'grid, p2 maximized: Back restores the grid',
      grid('p2', 'p2'),
      'back',
      { state: grid('p2', null), commands: [{ op: 'maximize', pane: null }], handled: true },
    ],
    [
      'grid, not maximized: Back is the app leaving',
      grid('p1'),
      'back',
      { commands: [], effect: 'leaveApp', handled: false },
    ],
    [
      'top bar: Back returns to the pane',
      topBar,
      'back',
      { commands: [], effect: 'focusPane', handled: true },
    ],
    [
      'toolbar: Back returns to the pane',
      toolbar,
      'back',
      { commands: [], effect: 'focusPane', handled: true },
    ],
    [
      'grid: Menu reaches the top bar',
      grid('p1'),
      'menu',
      { commands: [], effect: 'focusTopBar', handled: true },
    ],
  ])('%s', (_name, s, key, expected) => {
    expect(onRemoteKey(s, key)).toMatchObject(expected)
  })

  test.each<RemoteKey>(['up', 'down', 'left', 'right'])(
    "grid: %s is the focus engine's, not handled, no command",
    (key) => {
      expect(onRemoteKey(grid('p1'), key)).toEqual({
        state: grid('p1'),
        commands: [],
        effect: null,
        handled: false,
      })
    },
  )

  // Up from the tools is the focus engine's too: each tool names the pane it came from as its
  // native Up (ChartToolbar), so the remote must not make the overlays again under that move.
  test.each<RemoteKey>(['up', 'left', 'right', 'select'])(
    "top bar and toolbar: %s is the focus engine's or the button's",
    (key) => {
      for (const s of [topBar, toolbar]) {
        const r = onRemoteKey(s, key)
        expect(r.commands).toEqual([])
        expect(r.effect).toBeNull()
        expect(r.handled).toBe(false)
      }
    },
  )

  test("toolbar: Down is the focus engine's (the row keeps it)", () => {
    expect(onRemoteKey(toolbar, 'down')).toEqual({
      state: toolbar,
      commands: [],
      effect: null,
      handled: false,
    })
  })

  // 0.1.1, the owner's TV: Down from the top bar went to the pane under the button and made it
  // active. Each top bar button names the active pane's overlay as its native Down (TopBar), and the
  // screen asks that overlay as it is (`askPane`): never the overlays made again, as Back makes them,
  // which would take the focus from the pane the focus engine just put it on.
  test('top bar: Down asks the focus back to the active pane, as it is; the focus engine moves on the key down', () => {
    expect(onRemoteKey(topBar, 'down')).toEqual({
      state: topBar,
      commands: [],
      effect: 'askPane',
      handled: false,
    })
  })

  test('grid, p2: Play/Pause twice maximizes p2, then restores', () => {
    const first = onRemoteKey(grid('p2'), 'playPause')
    expect(first.commands).toEqual([{ op: 'maximize', pane: 'p2' }])
    expect(first.handled).toBe(true)
    expect(first.state.maximized).toBe('p2')
    const second = onRemoteKey(first.state, 'playPause')
    expect(second.commands).toEqual([{ op: 'maximize', pane: null }])
    expect(second.state.maximized).toBeNull()
  })

  test('pane p1: Play/Pause toggles p1 full screen', () => {
    const on = onRemoteKey(inPane('p1'), 'playPause')
    expect(on.commands).toEqual([{ op: 'maximize', pane: 'p1' }])
    expect(on.state.mode).toEqual({ kind: 'pane', pane: 'p1' })
    const off = onRemoteKey(on.state, 'playPause')
    expect(off.commands).toEqual([{ op: 'maximize', pane: null }])
  })

  test('grid with no pane focused yet: Select and Play/Pause do nothing', () => {
    for (const key of ['select', 'playPause'] as const) {
      expect(onRemoteKey(grid(null), key)).toMatchObject({ commands: [], handled: false })
    }
  })

  test('pane p1 maximized: Back leaves the pane first, and the next Back restores the grid', () => {
    const out = onRemoteKey(inPane('p1', 'p1'), 'back')
    expect(out).toMatchObject({ state: grid('p1', 'p1'), commands: [], handled: true })
    const restore = onRemoteKey(out.state, 'back')
    expect(restore).toMatchObject({ commands: [{ op: 'maximize', pane: null }], handled: true })
  })
})

describe('where the focus is', () => {
  test('the screen starts in the grid with no pane focused', () => {
    expect(REMOTE_START).toEqual({ mode: { kind: 'grid' }, focused: null, maximized: null })
  })

  test("a pane's overlay focused is the grid with that pane; the top bar and the toolbar keep it", () => {
    const s = onPaneFocus(REMOTE_START, 'p3')
    expect(s).toEqual(grid('p3'))
    expect(onTopBarFocus(s)).toEqual({ mode: { kind: 'topBar' }, focused: 'p3', maximized: null })
    expect(onToolbarFocus(s)).toEqual({ mode: { kind: 'toolbar' }, focused: 'p3', maximized: null })
    expect(onPaneFocus(onToolbarFocus(s), 'p3')).toEqual(grid('p3'))
  })

  test('the loading cover focused is the grid again, the pane it knew kept (task 9a)', () => {
    const s = onTopBarFocus(onPaneFocus(REMOTE_START, 'p3'))
    expect(onCoverFocus(s)).toEqual(grid('p3'))
    expect(onCoverFocus(REMOTE_START)).toBe(REMOTE_START)
  })

  test('inside a pane, its own view taking the focus changes nothing', () => {
    expect(onPaneFocus(inPane('p1'), 'p1')).toEqual(inPane('p1'))
  })

  test('the page maximizing or restoring is followed', () => {
    expect(syncMaximized(grid('p2'), 'p2')).toEqual(grid('p2', 'p2'))
    expect(syncMaximized(grid('p2', 'p2'), null)).toEqual(grid('p2', null))
  })
})

describe('keyOf', () => {
  test('a key down is the key; its key up is nothing', () => {
    expect(keyOf({ eventType: 'left', eventKeyAction: 0 })).toBe('left')
    expect(keyOf({ eventType: 'left', eventKeyAction: 1 })).toBeNull()
    expect(keyOf({ eventType: 'playPause', eventKeyAction: 0 })).toBe('playPause')
    expect(keyOf({ eventType: 'menu' })).toBe('menu')
  })

  test('what is not a remote key the chart uses is nothing', () => {
    for (const eventType of ['focus', 'blur', 'info', 'longSelect', 'longChannelUp', '']) {
      expect(keyOf({ eventType, eventKeyAction: 0 })).toBeNull()
    }
  })

  test('the channel keys are Page Up and Page Down (task 11b, ruling M2-R23), which the chart passes on', () => {
    expect(keyOf({ eventType: 'channelUp', eventKeyAction: 0 })).toBe('pageUp')
    expect(keyOf({ eventType: 'channelDown', eventKeyAction: 0 })).toBe('pageDown')
    expect(keyOf({ eventType: 'channelDown', eventKeyAction: 1 })).toBeNull()
    // in the grid and inside a pane they are not the chart's: a long list (the pane menu) takes them
    for (const s of [grid('p1'), inPane('p1')]) {
      expect(onRemoteKey(s, 'pageDown')).toMatchObject({ state: s, commands: [], handled: false })
    }
  })

  test('the search and microphone keys are nothing to the chart (in-app voice search removed, ruling M2-R21)', () => {
    for (const eventType of ['search', 'voiceAssist', 'voice', 'mic', 'assist']) {
      expect(keyOf({ eventType, eventKeyAction: 0 })).toBeNull()
    }
  })

  test('five repeated Left key-downs in a pane are five pans', () => {
    let s = inPane('p1')
    const commands: GridCommand[] = []
    for (let i = 0; i < 5; i++) {
      const key = keyOf({ eventType: 'left', eventKeyAction: 0 })
      if (key === null) throw new Error('left is a key')
      const r = onRemoteKey(s, key)
      s = r.state
      commands.push(...r.commands)
    }
    expect(commands).toEqual(Array.from({ length: 5 }, () => pan('p1', -1)))
  })
})
