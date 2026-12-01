// A change the TV asked the page for (the pane menu's, or a symbol picked in the search) is the
// TV's change only once the page shows it on the pane (Task 7's review: never for one the page
// refused); one the page refuses, with an error that names the pane, is said on one line instead
// of nothing at all (task 9b, from task 9a's review).
import type { PaneInfo } from '~/dom/bridge/protocol'
import { refusedLine } from './copy'
import { useGridStore } from './gridStore'

/** How long a change waits for the page to show it, or refuse it. */
export const CHANGE_WAIT_MS = 5_000

/**
 * Calls `mark` once the page shows the change on `pane` (`shows`), within CHANGE_WAIT_MS. If the
 * page says first that it could not make it (an error naming the pane), the screen says "Could not
 * change <thing>" and nothing is marked.
 */
export function whenShown(
  pane: string,
  shows: (p: PaneInfo) => boolean,
  mark: () => void,
  thing: string,
) {
  const start = useGridStore.getState()
  const done = (p: PaneInfo | undefined) => p !== undefined && shows(p)
  if (done(start.panes[pane])) {
    mark()
    return
  }
  const before = start.paneError?.n ?? 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const finish = () => {
    if (timer !== null) clearTimeout(timer)
    off()
  }
  const off = useGridStore.subscribe((s) => {
    if (done(s.panes[pane])) {
      finish()
      mark()
      return
    }
    const e = s.paneError
    if (e === null || e.n <= before || e.pane !== pane) return
    finish()
    useGridStore.getState().say(refusedLine(thing))
  })
  timer = setTimeout(off, CHANGE_WAIT_MS)
}
