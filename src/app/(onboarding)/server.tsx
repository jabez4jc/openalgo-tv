// First run, step 1 (design 5.1): the server address. One field with the TV keyboard; Continue (or
// the keyboard's Done) reads what the server says and goes to the matching screen. After a sign-out
// the field holds the last server's address (sign-out keeps the profile, as the phone's server step
// pre-fills `draft.existing?.restOrigin`); else it starts empty, and a bare address is completed
// (https for a public name, http and :5000 on the home network: urlRules.normalizeServerUrl).
import { useEffect, useState } from 'react'
import { StyleSheet } from 'react-native'
import { createProfileRepo } from '~/core/config/profile'
import { useOnboarding } from '~/features/onboarding/context'
import { COPY } from '~/features/onboarding/copy'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { TvTextField } from '~/ui/tv/TvTextField'

const TITLE = 'Connect to OpenAlgo'

export default function ServerRoute() {
  const { c } = useTheme()
  const { deps } = useOnboarding()
  // null while the last address is read: the field mounts once, with its value and the focus
  const [input, setInput] = useState<string | null>(null)
  const { busy, error, setError, submit } = useServerSubmit()
  useEffect(() => {
    let live = true
    createProfileRepo(deps.kv)
      .load()
      .then((p) => p?.restOrigin ?? '')
      .catch(() => '')
      .then((value) => {
        if (live) setInput((now) => now ?? value)
      })
    return () => {
      live = false
    }
  }, [deps.kv])
  if (input === null) return <Screen title={TITLE}>{null}</Screen>
  const go = () => {
    if (!busy) void submit(input)
  }
  return (
    <Screen title={TITLE}>
      <TvTextField
        testID="server-url"
        label="Server address"
        value={input}
        preferred
        onChangeText={(next) => {
          setInput(next)
          setError(null)
        }}
        onSubmit={go}
      />
      <Text variant="caption" tone="muted" style={styles.line}>
        {COPY.hint}
      </Text>
      {error ? (
        <Text
          testID="server-error"
          accessibilityRole="alert"
          style={[styles.line, { color: c.destructive }]}
        >
          {error}
        </Text>
      ) : null}
      <Focusable testID="server-continue" onPress={go} style={styles.button}>
        <Text style={styles.label}>{busy ? 'Checking…' : 'Continue'}</Text>
      </Focusable>
    </Screen>
  )
}

const styles = StyleSheet.create({
  line: { marginTop: spacing.sm },
  button: { alignSelf: 'flex-start', marginTop: spacing.lg },
  label: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
})
