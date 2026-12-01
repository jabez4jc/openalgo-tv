// The remote on the chart screen (TV design 5.3, 6.2): the reducer (remote.ts) wired to the keys.
// - `useTVEventHandler` brings each remote key down; Select is not taken from it: Select presses
//   the focused control (a pane's overlay enters it, a button does what it says), so a key down
//   never acts twice.
// - Android's Back comes through BackHandler, listened to once for the screen's life: a listener
//   added later (the Layout menu's) is asked first. Not handled, Back goes on to the app's own:
//   out of the app from the grid, as Milestone 1's Home did. It never signs out.
// - While the chart is not the screen in front (Settings over it, the app in the background), the
//   remote is not the chart's: nothing is handled.
// - The page's maximized pane is the one the reducer starts from on each key: a maximize the page
//   refused (a grid of one) is not taken for one it made.
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, type TVRemoteEvent, useTVEventHandler } from 'react-native'
import type { GridCommand } from '~/dom/bridge/protocol'
import { useGridStore } from './gridStore'
import {
  keyOf,
  onCoverFocus,
  onPaneFocus,
  onRemoteKey,
  onToolbarFocus,
  onTopBarFocus,
  REMOTE_START,
  type RemoteEffect,
  type RemoteKey,
  type RemoteResult,
  type RemoteState,
  syncMaximized,
} from './remote'

export type Remote = {
  state: RemoteState
  /** A key, as the reducer takes it; true when the chart handled it. */
  press(key: RemoteKey): boolean
  /** Select on a pane's overlay: that pane, entered. */
  enter(pane: string): void
  /**
   * The focus arrived on a pane's overlay, the top bar (or the notice's Reload), the chart tools,
   * or the chart's cover while it loads.
   */
  paneFocus(pane: string): void
  topBarFocus(): void
  toolbarFocus(): void
  coverFocus(): void
  /** The entered pane is gone (a new page, a layout without it): the grid again. */
  leavePane(): void
}

export function useRemote(o: {
  /** The chart is the screen in front and the app in the foreground. */
  enabled: boolean
  post(c: GridCommand): void
  onEffect(e: Exclude<RemoteEffect, null>): void
}): Remote {
  const [state, setState] = useState<RemoteState>(REMOTE_START)
  const ref = useRef(state)
  const opts = useRef(o)
  opts.current = o

  const set = useCallback((next: RemoteState) => {
    if (next === ref.current) return
    ref.current = next
    setState(next)
  }, [])
  const apply = useCallback(
    (r: RemoteResult): boolean => {
      set(r.state)
      for (const c of r.commands) opts.current.post(c)
      if (r.effect !== null) opts.current.onEffect(r.effect)
      return r.handled
    },
    [set],
  )
  const press = useCallback(
    (key: RemoteKey) =>
      apply(onRemoteKey(syncMaximized(ref.current, useGridStore.getState().maximized), key)),
    [apply],
  )

  const onKey = useCallback(
    (e: TVRemoteEvent) => {
      if (!opts.current.enabled) return
      const key = keyOf(e)
      if (key === null || key === 'select') return
      press(key)
    },
    [press],
  )
  useTVEventHandler(onKey)

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      opts.current.enabled ? press('back') : false,
    )
    return () => sub.remove()
  }, [press])

  const maximized = useGridStore((s) => s.maximized)
  useEffect(() => set(syncMaximized(ref.current, maximized)), [maximized, set])

  return {
    state,
    press,
    enter: useCallback(
      (pane: string) => {
        if (!opts.current.enabled) return
        apply(onRemoteKey(onPaneFocus(ref.current, pane), 'select'))
      },
      [apply],
    ),
    paneFocus: useCallback((pane: string) => set(onPaneFocus(ref.current, pane)), [set]),
    topBarFocus: useCallback(() => set(onTopBarFocus(ref.current)), [set]),
    toolbarFocus: useCallback(() => set(onToolbarFocus(ref.current)), [set]),
    coverFocus: useCallback(() => set(onCoverFocus(ref.current)), [set]),
    leavePane: useCallback(() => {
      const s = ref.current
      if (s.mode.kind === 'pane') set({ ...s, mode: { kind: 'grid' } })
    }, [set]),
  }
}
