// OpenAlgo Desktop without device sign-in (owner 2026-11-30): it answers as OpenAlgo does, but the
// TV signs in only with device sign-in, which Desktop does not offer yet. Check again asks again.
import { Redirect, useRouter } from 'expo-router'
import { useOnboarding } from '~/features/onboarding/context'
import { DESKTOP_COPY, desktopNotYetFix } from '~/features/onboarding/copy'
import { Notice } from '~/features/onboarding/Notice'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'

export default function DesktopNotYetRoute() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { busy, error, submit } = useServerSubmit()
  const server = draft.server
  if (!server) return <Redirect href="/server" />
  return (
    <Notice
      prefix="desktop-not-yet"
      reason={DESKTOP_COPY.reason}
      fix={desktopNotYetFix(server.version)}
      busy={busy}
      error={error}
      checkLabel={DESKTOP_COPY.check}
      backLabel={DESKTOP_COPY.back}
      onCheck={() => void submit(server.url, { nav: 'replace', here: '/desktop-not-yet' })}
      onBack={() => router.dismissTo('/server')}
    />
  )
}
