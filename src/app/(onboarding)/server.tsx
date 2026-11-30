// First run, step 1 (design 5.1): the server address. One field, pre-filled, with the TV keyboard;
// Continue (or the keyboard's Done) reads what the server says and goes to the matching screen.
import { useState } from 'react'
import { StyleSheet } from 'react-native'
import { COPY } from '~/features/onboarding/copy'
import { useServerSubmit } from '~/features/onboarding/useServerSubmit'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { spacing } from '~/ui/tokens'
import { Focusable } from '~/ui/tv/Focusable'
import { Screen } from '~/ui/tv/Screen'
import { TvTextField } from '~/ui/tv/TvTextField'

export default function ServerRoute() {
  const { c } = useTheme()
  const [input, setInput] = useState<string>(COPY.prefill)
  const { busy, error, setError, submit } = useServerSubmit()
  const go = () => {
    if (!busy) void submit(input)
  }
  return (
    <Screen title="Connect to OpenAlgo">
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
