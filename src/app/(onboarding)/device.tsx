// First run, step 2 (design 5.1): sign in with a code. The code and QR are on the left and right,
// the buttons bottom right. An approved sign-in is saved (the profile, then the tokens through the
// kit into the secure store) and the app group opens. One that is not saved is revoked on the way
// out. A code endpoint gone since discovery runs the server step again, which says where to go.
import { type Href, Redirect, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { type DeviceSignIn, useDeviceKit } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useOnboarding } from '~/features/onboarding/context'
import { DEVICE_COPY } from '~/features/onboarding/copy'
import { DeviceCodeTv } from '~/features/onboarding/DeviceCodeTv'
import { saveSignIn } from '~/features/onboarding/saveSignIn'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Screen } from '~/ui/tv/Screen'

export default function DeviceRoute() {
  const { draft, deps } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c } = useTheme()
  const recheck = useServerSubmit()
  // A new panel (a new code) after a failed save.
  const [panel, setPanel] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  // An approval not yet saved: leaving the screen ends it on the server, best effort.
  const unsaved = useRef<DeviceSignIn | null>(null)
  // True once a save has begun: its own outcome decides (the panel keeps Back and Change server
  // still meanwhile), so leaving never revokes a grant a save may still store.
  const saving = useRef(false)
  // False once the screen is gone: a save that finishes after that goes nowhere.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      const s = unsaved.current
      unsaved.current = null
      if (!s || saving.current) return
      kit.revoke(s.endpoints, s.tokens.refreshToken).catch(() => {
        log.warn('onboarding', 'could not revoke an unused sign-in')
      })
    }
  }, [kit])

  const server = draft.server
  if (server?.availability.kind !== 'on') return <Redirect href="/server" />
  const endpoints = server.availability.endpoints

  const toServer = () => router.dismissTo('/server')

  const approved = async (s: DeviceSignIn) => {
    unsaved.current = s
    saving.current = true
    try {
      await saveSignIn(
        { origin: server.url, product: server.product, version: server.version, signIn: s },
        { kv: deps.kv, uuid: deps.uuid, now: Date.now, kit },
      )
      unsaved.current = null
      saving.current = false
      if (live.current) router.replace('/(app)' as Href)
    } catch {
      log.warn('onboarding', 'could not save the sign-in')
      // the grant is not kept: it ends on the server, and a new code is asked for
      unsaved.current = null
      saving.current = false
      kit.revoke(s.endpoints, s.tokens.refreshToken).catch(() => {
        log.warn('onboarding', 'could not revoke an unused sign-in')
      })
      if (!live.current) return
      setProblem(DEVICE_COPY.saveFailed)
      setPanel((n) => n + 1)
    }
  }

  return (
    <Screen title="Sign in with a code">
      {problem ? (
        <Text testID="device-error" style={[styles.problem, { color: c.destructive }]}>
          {problem}
        </Text>
      ) : null}
      <DeviceCodeTv
        key={panel}
        kit={kit}
        endpoints={endpoints}
        onApproved={(s) => void approved(s)}
        onChangeServer={toServer}
        onGone={() => {
          // discovery is read again; a server whose device sign-in is now off goes to its screen
          void recheck.submit(server.url, { nav: 'replace', here: '/device' })
          setProblem(DEVICE_COPY.gone)
        }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({ problem: { marginBottom: spacing.sm } })
