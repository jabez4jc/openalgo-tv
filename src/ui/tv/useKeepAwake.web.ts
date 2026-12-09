// useKeepAwake on Tizen (Tizen plan T2, task 5): expo-keep-awake's web form asks for a Wake Lock,
// which does not hold off a Samsung TV's screensaver. Samsung's product API does: the screensaver is
// off while any screen holds its tag, and on again when the last lets go, so one screen's release
// never lets it over another (as useKeepAwake.ts keeps per tag). A TV that refuses (a forum report
// says some 6.5 models ignore the call) costs only the screensaver: it is logged under the screen's
// name, and the screen goes on. A browser has no such API, and nothing happens.
import { useEffect } from 'react'
import { log } from '~/core/log/logger'

type AppCommon = {
  AppCommonScreenSaverState: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number }
  setScreenSaver(state: number, ok?: () => void, fail?: (e: unknown) => void): void
}

const held = new Set<string>()

function setScreenSaver(off: boolean, area: string): void {
  const api = (globalThis as { webapis?: { appcommon?: AppCommon } }).webapis?.appcommon
  if (!api) return
  const what = `the screensaver could not be turned ${off ? 'off' : 'on'}`
  const fail = (e: unknown) => log.warn(area, what, e)
  const states = api.AppCommonScreenSaverState
  try {
    api.setScreenSaver(off ? states.SCREEN_SAVER_OFF : states.SCREEN_SAVER_ON, undefined, fail)
  } catch (e) {
    fail(e)
  }
}

/** Keeps the screen awake under `tag` while `on` (the screen in front and shown, the app active). */
export function useKeepAwake(tag: string, on: boolean): void {
  useEffect(() => {
    if (!on) return
    const area = tag.replace(/^openalgo-tv-/, '')
    held.add(tag)
    if (held.size === 1) setScreenSaver(true, area)
    return () => {
      held.delete(tag)
      if (held.size === 0) setScreenSaver(false, area)
    }
  }, [tag, on])
}
