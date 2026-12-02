import type { HostInstance } from 'react-native'

/**
 * Asks a mounted view for the focus, as it is (task 9b): react-native-tvos 0.88.1 gives every View's
 * instance (a Pressable's too) `requestTVFocus`, the view manager's command of that name. On Android
 * a view in the window requests the focus at once; one that is not attached yet (its screen being
 * put back) asks again as it is attached (ReactViewGroup's focusOnAttach). Unlike a view made again
 * with `hasTVPreferredFocus`, which asks as its props are set, before it is in any window, this
 * never gives a focus to a view that is not on screen, and the view keeps its place (Android's own
 * restore can still find it). False when there is no view or it has no such call (tests).
 */
export function requestTVFocus(view: HostInstance | null | undefined): boolean {
  const ask = (view as { requestTVFocus?: unknown } | null | undefined)?.requestTVFocus
  if (typeof ask !== 'function') return false
  ask.call(view)
  return true
}
