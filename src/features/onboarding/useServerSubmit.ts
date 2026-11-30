// The server step as the screens run it (design 5.1): check the address, then go where discovery
// says. Copied from the phone's hook and trimmed to the TV's five routes. An answer counts only
// while the screen that asked is still there and asked nothing since: one that comes after its
// screen has gone changes nothing and goes nowhere.
import { type Href, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { log } from '~/core/log/logger'
import { useOnboarding } from './context'
import { COPY } from './copy'
import { checkServer, type ServerRoute } from './flow'

export type SubmitOptions = {
  /** `replace` swaps the screen that asked for the next one (Check again). */
  nav?: 'push' | 'replace'
  /** The route the caller is on: a result that leads there updates the draft and stays. */
  here?: ServerRoute
}

export function useServerSubmit() {
  const { deps, update } = useOnboarding()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const step = useRef(0)
  useEffect(
    () => () => {
      step.current += 1
    },
    [],
  )

  const submit = async (input: string, o: SubmitOptions = {}) => {
    const mine = ++step.current
    const current = () => step.current === mine
    setError(null)
    setBusy(true)
    try {
      const r = await checkServer(input, deps)
      if (!current()) return
      if ('error' in r) {
        setError(r.error)
        return
      }
      const { route, ...server } = r
      update({ server })
      if (route === o.here) return
      if (o.nav === 'replace') router.replace(route as Href)
      else router.push(route as Href)
    } catch (e) {
      log.warn('onboarding', 'server step failed', e)
      if (current()) setError(COPY.failed)
    } finally {
      if (current()) setBusy(false)
    }
  }

  return { busy, error, setError, submit }
}
