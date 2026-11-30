// A web server with no device sign-in discovery that names no version at MIN_SERVER_VERSION or
// later (device-only design 3 and 4.2): the release to update to, what the server runs, how to
// update it. The TV has no browser, so the steps are text to read.
import { Redirect, useRouter } from 'expo-router'
import { useOnboarding } from '~/features/onboarding/context'
import { UPDATE_COPY, updateVersionText } from '~/features/onboarding/copy'
import { Notice } from '~/features/onboarding/Notice'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'
import { Text } from '~/ui/Text'

export default function UpdateRoute() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { busy, error, submit } = useServerSubmit()
  const server = draft.server
  if (!server) return <Redirect href="/server" />
  return (
    <Notice
      prefix="update"
      reason={UPDATE_COPY.floor}
      fix={updateVersionText(server.version)}
      busy={busy}
      error={error}
      checkLabel={UPDATE_COPY.check}
      backLabel={UPDATE_COPY.back}
      onCheck={() => void submit(server.url, { nav: 'replace', here: '/update' })}
      onBack={() => router.dismissTo('/server')}
    >
      <Text testID="update-native">{UPDATE_COPY.native}</Text>
      <Text testID="update-docker">{UPDATE_COPY.docker}</Text>
    </Notice>
  )
}
