// The server says device sign-in is off because the server is not ready (its API_KEY_PEPPER is too
// short): an admin fixes it on the server, then Check again.
import { Redirect, useRouter } from 'expo-router'
import { useOnboarding } from '~/features/onboarding/context'
import { deviceOffText, NOT_READY_COPY } from '~/features/onboarding/copy'
import { Notice } from '~/features/onboarding/Notice'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'

export default function NotReadyRoute() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { busy, error, submit } = useServerSubmit()
  const server = draft.server
  if (!server) return <Redirect href="/server" />
  const text = deviceOffText({ kind: 'not_ready' }, server.product)
  return (
    <Notice
      prefix="not-ready"
      reason={text.reason}
      fix={text.fix}
      busy={busy}
      error={error}
      checkLabel={NOT_READY_COPY.check}
      backLabel={NOT_READY_COPY.back}
      onCheck={() => void submit(server.url, { nav: 'replace', here: '/not-ready' })}
      onBack={() => router.dismissTo('/server')}
    />
  )
}
