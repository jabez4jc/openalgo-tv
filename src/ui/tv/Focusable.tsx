import { type ReactNode, useState } from 'react'
import { Pressable, type StyleProp, StyleSheet, type ViewStyle } from 'react-native'
import { useTheme } from '../theme'
import { focus } from '../tokens'

/**
 * A TV-focusable control: Select presses it, and while it has focus it shows a 3 dp ring in the
 * theme's focus colour and grows to 1.05 (`grow={false}` keeps it at its size: a chart pane's
 * overlay, which must stay on its cell). `preferred` takes the screen's initial focus. `onFocus`
 * hears the focus arrive.
 */
export function Focusable({
  onPress,
  onFocus,
  preferred = false,
  disabled = false,
  grow = true,
  testID,
  children,
  style,
}: {
  onPress: () => void
  onFocus?: () => void
  preferred?: boolean
  disabled?: boolean
  grow?: boolean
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
      onFocus={() => {
        setFocused(true)
        onFocus?.()
      }}
      onBlur={() => setFocused(false)}
      hasTVPreferredFocus={preferred}
      style={[
        styles.base,
        style,
        {
          borderColor: focused ? t.focus : 'transparent',
          transform: [{ scale: focused && grow ? focus.scale : 1 }],
        },
      ]}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({ base: { borderWidth: focus.ringWidth, borderRadius: 8 } })
