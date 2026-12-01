// A TV left on all day (TV design 5.3.1, task 10; the owner saw the TV's screensaver cover the
// chart): while the chart is in front and the app is active, the screen stays awake
// (expo-keep-awake, which keeps the activity's window on), so the screensaver never starts over
// live prices. Settings or the search over the chart, the app in the background, or the chart gone
// let the screensaver run again. Keep-awake needs no setting. A platform that refuses it costs
// only the screensaver: it is logged, and the chart goes on.
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useEffect } from 'react'
import { log } from '~/core/log/logger'

/** The keep-awake's tag: the chart's own, so nothing else's keep-awake is released with it. */
export const KEEP_AWAKE_TAG = 'openalgo-tv-chart'

/** Keeps the screen awake while `active` (the chart in front and shown, the app active). */
export function useChartKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active) return
    Promise.resolve()
      .then(() => activateKeepAwakeAsync(KEEP_AWAKE_TAG))
      .catch((e: unknown) => log.warn('chart', 'the screen could not be kept awake', e))
    return () => {
      Promise.resolve()
        .then(() => deactivateKeepAwake(KEEP_AWAKE_TAG))
        .catch((e: unknown) => log.warn('chart', 'the screen keep-awake could not be released', e))
    }
  }, [active])
}
