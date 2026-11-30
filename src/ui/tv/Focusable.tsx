import { type ReactNode, useState } from 'react'
import { Pressable, type StyleProp, StyleSheet, type ViewStyle } from 'react-native'
import { useTheme } from '../theme'
import { focus } from '../tokens'

/**
 * A TV-focusable control: Select presses it, and while it has focus it shows a 3 dp ring in the
 * theme's focus colour and grows to 1.05. `preferred` takes the screen's initial focus.
 */
export function Focusable({
  onPress,
  preferred = false,
  disabled = false,
  testID,
  children,
  style,
}: {
  onPress: () => void
  preferred?: boolean
  disabled?: boolean
  testID: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <Pressable
      testID={testID}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hasTVPreferredFocus={preferred}
      style={[
        styles.base,
        style,
        {
          borderColor: focused ? t.focus : 'transparent',
          transform: [{ scale: focused ? focus.scale : 1 }],
        },
      ]}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({ base: { borderWidth: focus.ringWidth, borderRadius: 8 } })
