import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react'
import {
  Animated,
  type HostInstance,
  Pressable,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native'
import { useTheme } from '../theme'
import { focus } from '../tokens'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * A TV-focusable control: Select presses it, and while it has focus it shows a 3 dp ring in the
 * theme's focus colour and grows to 1.05 over 150 ms (design 5.0's gentle grow, on the native
 * driver so a busy JS thread never stutters it; `grow={false}` keeps it at its size: a chart
 * pane's overlay, which must stay on its cell). At rest its edge is `restBorderColor` (none by
 * default). `preferred` takes the screen's initial focus. `onFocus` hears the focus arrive,
 * `onBlur` hears it leave. `ref` is its view's, for a focus guide's destination; `nextFocusUp` is
 * the native tag of the view Up goes to (Android's focus engine), when the nearest one is not it,
 * and so are `nextFocusDown`, `nextFocusLeft` and `nextFocusRight` (its own tag keeps the focus on
 * it that way: a chart pane the remote is inside, task 11b).
 * `ringWidth` and `ringColor` change the ring (a chart pane the remote is inside, task 9a), and
 * `skip` takes it out of the focus engine's moves (a control that cannot act yet, task 9a).
 * `held` keeps the ring and the grow while the focus is in something the control holds (a framed
 * field's TextInput, typing; Milestone 3, task 6b): the control still has the focus to the eye.
 * Its children reach the animated Pressable as one Fragment, so array children (a ticking tile)
 * keep the same animated node and ref across renders (final review (l)).
 */
export function Focusable({
  onPress,
  onFocus,
  onBlur,
  preferred = false,
  disabled = false,
  skip = false,
  grow = true,
  held = false,
  restBorderColor = 'transparent',
  ringWidth = focus.ringWidth,
  ringColor,
  nextFocusUp,
  nextFocusDown,
  nextFocusLeft,
  nextFocusRight,
  testID,
  children,
  style,
  ref,
}: {
  onPress: () => void
  onFocus?: () => void
  onBlur?: () => void
  preferred?: boolean
  disabled?: boolean
  skip?: boolean
  grow?: boolean
  held?: boolean
  restBorderColor?: string
  ringWidth?: number
  ringColor?: string
  nextFocusUp?: number
  nextFocusDown?: number
  nextFocusLeft?: number
  nextFocusRight?: number
  testID: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
  ref?: Ref<HostInstance>
}) {
  const t = useTheme()
  const [focused, setFocused] = useState(false)
  const [scale] = useState(() => new Animated.Value(1))
  const growTo = (to: number) => {
    if (!grow) return
    Animated.timing(scale, { toValue: to, duration: focus.growMs, useNativeDriver: true }).start()
  }
  // Held or let go without the control's own focus: grow or shrink as a focus or a blur would.
  // With its own focus it is grown already, and its blur, while held, keeps the grow.
  const heldBefore = useRef(held)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of `held` grows
  useEffect(() => {
    if (heldBefore.current === held) return
    heldBefore.current = held
    if (!focused) growTo(held ? focus.scale : 1)
  }, [held])
  return (
    <AnimatedPressable
      ref={ref}
      testID={testID}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      onFocus={() => {
        setFocused(true)
        if (!held) growTo(focus.scale)
        onFocus?.()
      }}
      onBlur={() => {
        setFocused(false)
        if (!held) growTo(1)
        onBlur?.()
      }}
      hasTVPreferredFocus={preferred}
      focusable={skip ? false : undefined}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      nextFocusLeft={nextFocusLeft}
      nextFocusRight={nextFocusRight}
      style={[
        styles.base,
        style,
        {
          borderWidth: ringWidth,
          borderColor: focused || held ? (ringColor ?? t.focus) : restBorderColor,
          transform: [{ scale: grow ? scale : 1 }],
        },
      ]}
    >
      {/* biome-ignore lint/complexity/noUselessFragments: one Fragment, never an array: the animated props key an array child by identity, so array children (a ticking tile) made a new node and set the ref again on every render (final review (l)) */}
      <>{children}</>
    </AnimatedPressable>
  )
}

const styles = StyleSheet.create({ base: { borderWidth: focus.ringWidth, borderRadius: 8 } })
