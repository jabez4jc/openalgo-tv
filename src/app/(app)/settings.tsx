// Settings (design 5.5, as far as the sign-in milestone goes): the server, its version, this app's
// version, the theme and Sign out. Sign out asks first (Cancel has the focus, and Back cancels),
// then signs this TV out on OpenAlgo, deletes its tokens and opens the server address step; when
// OpenAlgo could not be told (ruling R3) the tokens are deleted all the same and the screen says
// so, with the device's name for the web's Connected devices page, before the server step. The
// sign-out goes through the app group's own services (ruling M2-R5), so the server's answer to its
// own revoke never sends the TV to the server step a second time.
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { useSignedInState } from '~/features/account/context'
import { SETTINGS_COPY } from '~/features/account/copy'
import { signOut } from '~/features/account/signOut'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import pkg from '../../../package.json'

const APP_VERSION: string = pkg.version

function Row({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text tone="muted" style={styles.label}>
        {label}
      </Text>
      <Text testID={id}>{value}</Text>
    </View>
  )
}

export default function SettingsRoute() {
  const router = useRouter()
  const { c } = useTheme()
  const services = useServices()
  const { profile, markWiped } = useSignedInState()
  const theme = usePrefs((s) => s.theme)
  const setPrefs = usePrefs((s) => s.setPrefs)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The device's name, once the server could not be told and the tokens are deleted. */
  const [unreachable, setUnreachable] = useState<string | null>(null)
  /** Sign out was selected: the confirm shows in its place. */
  const [confirming, setConfirming] = useState(false)
  /** A Cancel took the confirm (and the focus) away: Sign out takes the focus back. */
  const [signOutFocus, setSignOutFocus] = useState(false)
  const running = useRef(false)

  const cancel = useCallback(() => {
    setConfirming(false)
    setError(null)
    setSignOutFocus(true)
  }, [])

  // Back on the confirm is Cancel. Not while the sign-out runs: Back then leaves Settings, and the
  // chart route opens the server step once the tokens are gone.
  const backCancels = confirming && !busy
  useEffect(() => {
    if (!backCancels) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel()
      return true
    })
    return () => sub.remove()
  }, [backCancels, cancel])

  // The tokens are gone while the notice shows: Back does what Continue does, so no path leads
  // back into the app group.
  const noticeShown = unreachable !== null
  useEffect(() => {
    if (!noticeShown) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.replace('/server')
      return true
    })
    return () => sub.remove()
  }, [noticeShown, router])

  const run = async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      const r = await signOut(services)
      markWiped()
      if (r === 'unreachable') {
        setUnreachable(profile.auth.deviceName)
        setBusy(false)
        return
      }
      router.replace('/server')
    } catch (e) {
      log.warn('account', 'sign-out failed', e)
      setError(SETTINGS_COPY.failed)
      setBusy(false)
    } finally {
      running.current = false
    }
  }

  if (unreachable !== null) {
    return (
      <Screen title={SETTINGS_COPY.title}>
        <Text testID="settings-unreachable" accessibilityRole="alert">
          {SETTINGS_COPY.revokeFailed(unreachable)}
        </Text>
        <View style={styles.actions}>
          <Focusable testID="settings-continue" preferred onPress={() => router.replace('/server')}>
            <Text style={styles.button}>{SETTINGS_COPY.continue}</Text>
          </Focusable>
        </View>
      </Screen>
    )
  }

  return (
    <Screen title={SETTINGS_COPY.title}>
      <Row id="settings-server" label={SETTINGS_COPY.server} value={profile.restOrigin} />
      <Row
        id="settings-openalgo"
        label={SETTINGS_COPY.openalgo}
        value={profile.serverVersion ?? SETTINGS_COPY.unknown}
      />
      <Row id="settings-app" label={SETTINGS_COPY.app} value={APP_VERSION} />
      <View style={styles.row}>
        <Text tone="muted" style={styles.label}>
          {SETTINGS_COPY.theme}
        </Text>
        <Focusable
          testID="settings-theme"
          preferred={!confirming && !signOutFocus}
          onPress={() => setPrefs({ theme: theme === 'dark' ? 'light' : 'dark' })}
        >
          <Text style={styles.button}>{theme === 'dark' ? 'Dark' : 'Light'}</Text>
        </Focusable>
      </View>
      {error ? (
        <Text
          testID="settings-error"
          accessibilityRole="alert"
          style={[styles.line, { color: c.destructive }]}
        >
          {error}
        </Text>
      ) : null}
      {confirming ? (
        <>
          <Text testID="settings-confirm" style={styles.line}>
            {SETTINGS_COPY.confirm}
          </Text>
          <View style={styles.actions}>
            <Focusable testID="settings-cancel" preferred disabled={busy} onPress={cancel}>
              <Text style={styles.button}>{SETTINGS_COPY.cancel}</Text>
            </Focusable>
            <Focusable
              testID="settings-confirm-sign-out"
              disabled={busy}
              onPress={() => void run()}
            >
              <Text style={[styles.button, { color: c.destructive }]}>
                {busy ? SETTINGS_COPY.signingOut : SETTINGS_COPY.signOut}
              </Text>
            </Focusable>
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <Focusable
            testID="settings-sign-out"
            preferred={signOutFocus}
            onPress={() => setConfirming(true)}
          >
            <Text style={[styles.button, { color: c.destructive }]}>{SETTINGS_COPY.signOut}</Text>
          </Focusable>
        </View>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
  label: { width: 280 },
  line: { marginTop: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
})
