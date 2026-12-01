import type { Ref } from 'react'
import { type HostInstance, StyleSheet } from 'react-native'
import { Text } from '../Text'
import { useTheme } from '../theme'
import { spacing } from '../tokens'
import { Focusable } from './Focusable'

/**
 * A button on the TV (design 5.0: "beautiful, and even kids can handle it"). At rest it already
 * looks like something to press: a rounded pill with the theme's soft fill (`secondary`) and edge
 * (`border`), its words in `secondaryForeground`, readable in light and dark. Focused, Focusable's
 * large ring in the focus colour replaces the edge and the pill grows to 1.05 over 150 ms. The
 * chart tools and the chart's top bar use it. `disabled` dims it and takes it out of the focus
 * engine's moves (the chart not ready yet, task 9a); `shrink` lets it give up width in a full row,
 * its words ending in an ellipsis.
 */
export function TvButton({
  label,
  testID,
  onPress,
  onFocus,
  preferred = false,
  disabled = false,
  shrink = false,
  nextFocusUp,
  ref,
}: {
  label: string
  testID: string
  onPress: () => void
  onFocus?: () => void
  preferred?: boolean
  disabled?: boolean
  shrink?: boolean
  /** The native tag of the view Up goes to (Focusable). */
  nextFocusUp?: number
  ref?: Ref<HostInstance>
}) {
  const { c } = useTheme()
  return (
    <Focusable
      ref={ref}
      testID={testID}
      preferred={preferred && !disabled}
      disabled={disabled}
      skip={disabled}
      onFocus={onFocus}
      onPress={onPress}
      nextFocusUp={nextFocusUp}
      restBorderColor={c.border}
      style={[
        styles.pill,
        { backgroundColor: c.secondary },
        shrink ? styles.shrink : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <Text numberOfLines={1} style={{ color: c.secondaryForeground }}>
        {label}
      </Text>
    </Focusable>
  )
}

const styles = StyleSheet.create({
  pill: {
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shrink: { flexShrink: 1, minWidth: 0 },
  disabled: { opacity: 0.4 },
})
