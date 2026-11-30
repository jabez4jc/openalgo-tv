// "Device sign-in is turned off on this server" and its kin (device-only design 4.1): the server
// answered but cannot sign this TV in. It says why and which Admin page an admin changes it on;
// the TV has no browser, so the page's address is a line to open on a phone or computer.
import { Redirect, useRouter } from 'expo-router'
import { useRef } from 'react'
import { useOnboarding } from '~/features/onboarding/context'
import {
  DEVICE_OFF_COPY,
  type DeviceOffVariant,
  deviceOffPageLine,
  deviceOffText,
  deviceOffVariant,
} from '~/features/onboarding/copy'
import { Notice } from '~/features/onboarding/Notice'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'
import { Text } from '~/ui/Text'

export default function DeviceOffRoute() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { busy, error, submit } = useServerSubmit()
  // While Check again moves on the draft already says `on`: keep what was shown until replaced.
  const shown = useRef<DeviceOffVariant | null>(null)
  const server = draft.server
  const variant = server
    ? deviceOffVariant(server.availability, { url: server.url, version: server.version })
    : null
  if (variant) shown.current = variant
  const v = variant ?? shown.current
  if (!server || !v) return <Redirect href="/server" />
  const text = deviceOffText(v, server.product)
  return (
    <Notice
      prefix="device-off"
      reason={text.reason}
      fix={text.fix}
      busy={busy}
      error={error}
      checkLabel={DEVICE_OFF_COPY.check}
      backLabel={DEVICE_OFF_COPY.back}
      onCheck={() => void submit(server.url, { nav: 'replace', here: '/device-off' })}
      onBack={() => router.dismissTo('/server')}
    >
      {text.admin ? (
        <Text testID="device-off-page" tone="muted">
          {deviceOffPageLine(server.url, server.product)}
        </Text>
      ) : null}
    </Notice>
  )
}
