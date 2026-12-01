// A TV left on all day (TV design 5.3.1, task 10; the owner saw the TV's screensaver cover the
// chart): while the chart is in front and the app is active, the screen stays awake
// (expo-keep-awake, which keeps the activity's window on), so the screensaver never starts over
// live prices. Settings or the search over the chart, the app in the background, or the chart gone
// let the screensaver run again. Keep-awake needs no setting. A platform that refuses it costs
// only the screensaver: it is logged, and the chart goes on. Since Milestone 3 (task 3c) the
// keep-awake is the per-screen useKeepAwake, under the chart's own tag.
import { useKeepAwake } from '~/ui/tv/useKeepAwake'

/** The keep-awake's tag: the chart's own, so nothing else's keep-awake is released with it. */
export const KEEP_AWAKE_TAG = 'openalgo-tv-chart'

/** Keeps the screen awake while `active` (the chart in front and shown, the app active). */
export function useChartKeepAwake(active: boolean): void {
  useKeepAwake(KEEP_AWAKE_TAG, active)
}
