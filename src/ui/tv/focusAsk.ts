// A focus ask that is made again until the view it asks reports the focus (task 9b, from the owner's
// TV, build 08ffe70: every return to the chart left no view focused).
//
// Why once is not enough on Android TV (react-native-tvos 0.88.1, react-native-screens 4.30.1): a
// screen pushed over the chart removes the chart's fragment, so the chart's views leave the window.
// On Back the navigation state, and with it `useIsFocused`, changes first; the native stack puts the
// chart's fragment back only in a task it posts after that commit is mounted. A focus asked in
// between lands in views that are not attached: a view made preferred takes a focus Android clears
// when the stack moves the chart's Screen into its new fragment (`View.recycle`, a removeView), and
// the fragment's onStart then asks again for the view it saved when it was covered (Android TV
// only), which a remake has taken away (no view focused at all) or which is still there (after a
// leg pick, the Option chain button). So the ask is made at once and again every
// FOCUS_ASK_EVERY_MS until the target holds the focus at a look, the remote has moved on from it
// (`done`), or FOCUS_ASK_BOUND_MS has passed: then `onBound`, the screen's safety net.

/** How often a focus ask is made again while its target does not hold the focus. */
export const FOCUS_ASK_EVERY_MS = 100

/** How long a focus ask goes on with no focus at its target before the safety net. */
export const FOCUS_ASK_BOUND_MS = 1_500

export type FocusAskRun = {
  /** Asks the target's view for the focus once (nothing while it has no view). */
  ask(): void
  /** The target holds the focus now: its last report was a focus, with no blur since. */
  holds(): boolean
  /** The ask is over for another reason: the remote moved on from the target. */
  done(): boolean
  /** The bound passed and the target did not hold the focus. */
  onBound(): void
}

/**
 * Starts a focus ask: a look at once, then one every `every` ms; each look stops it when the target
 * holds the focus or the run is done, calls `onBound` once `bound` ms have passed, and asks again
 * otherwise. Returns its stop: nothing more is asked, and `onBound` is not called.
 */
export function startFocusAsk(
  run: FocusAskRun,
  every = FOCUS_ASK_EVERY_MS,
  bound = FOCUS_ASK_BOUND_MS,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let waited = 0
  const look = () => {
    timer = null
    if (stopped) return
    if (run.holds() || run.done()) {
      stopped = true
      return
    }
    if (waited >= bound) {
      stopped = true
      run.onBound()
      return
    }
    run.ask()
    waited += every
    timer = setTimeout(look, every)
  }
  look()
  return () => {
    stopped = true
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
}
