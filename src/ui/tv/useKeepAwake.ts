// A TV left on all day (TV design 5.3.1): while a screen that shows live prices is in front and the
// app is active, the screen stays awake (expo-keep-awake keeps the activity's window on), so the
// screensaver never starts over them. Each screen has its own tag (`openalgo-tv-chart`,
// `openalgo-tv-watchlist`, `openalgo-tv-option-chain`), so one screen's release never lets the
// screensaver over another. A platform that refuses it costs only the screensaver: it is logged
// under the screen's name (the tag without `openalgo-tv-`), and the screen goes on. Milestone 3,
// task 3c: the chart's useChartKeepAwake, made per screen.
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useEffect } from 'react'
import { log } from '~/core/log/logger'

/** Keeps the screen awake under `tag` while `on` (the screen in front and shown, the app active). */
export function useKeepAwake(tag: string, on: boolean): void {
  useEffect(() => {
    if (!on) return
    const area = tag.replace(/^openalgo-tv-/, '')
    Promise.resolve()
      .then(() => activateKeepAwakeAsync(tag))
      .catch((e: unknown) => log.warn(area, 'the screen could not be kept awake', e))
    return () => {
      Promise.resolve()
        .then(() => deactivateKeepAwake(tag))
        .catch((e: unknown) => log.warn(area, 'the screen keep-awake could not be released', e))
    }
  }, [tag, on])
}
