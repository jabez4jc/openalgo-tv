import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Animated, StyleSheet, TextInput, TVEventHandler } from 'react-native'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { fakeKeyboard } from '../../../test/helpers/fakeKeyboard'
import { buildTheme, ThemeProvider } from '../theme'
import { focus, outline, tokens } from '../tokens'
import { TvTextField } from './TvTextField'

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never)

test('shows its label and value, and reports typed text', async () => {
  const onChangeText = jest.fn()
  await render(
    <TvTextField
      testID="field"
      label="Server address"
      value="http://192.168.1.20:5000"
      onChangeText={onChangeText}
      onSubmit={() => {}}
    />,
  )
  expect(screen.getByText('Server address')).toBeTruthy()
  expect(screen.getByTestId('field').props.value).toBe('http://192.168.1.20:5000')
  await fireEvent.changeText(screen.getByTestId('field'), 'x')
  expect(onChangeText).toHaveBeenCalledWith('x')
})

test('the on-screen keyboard Done key submits', async () => {
  const onSubmit = jest.fn()
  await render(
    <TvTextField testID="field" label="L" value="v" onChangeText={() => {}} onSubmit={onSubmit} />,
  )
  await fireEvent(screen.getByTestId('field'), 'submitEditing')
  expect(onSubmit).toHaveBeenCalledTimes(1)
})

test('focus shows the accent ring, blur drops it', async () => {
  await render(
    <TvTextField testID="field" label="L" value="" onChangeText={() => {}} onSubmit={() => {}} />,
  )
  expect(flat(screen.getByTestId('field')).borderColor).toBe(tokens.dark.border)
  await fireEvent(screen.getByTestId('field'), 'focus')
  const on = flat(screen.getByTestId('field'))
  expect(on.borderWidth).toBe(3)
  expect(on.borderColor).toBe(tokens.dark.primary)
  await fireEvent(screen.getByTestId('field'), 'blur')
  expect(flat(screen.getByTestId('field')).borderColor).toBe(tokens.dark.border)
})

test('it does not capitalise or correct what is typed (an address)', async () => {
  await render(
    <TvTextField testID="field" label="L" value="" onChangeText={() => {}} onSubmit={() => {}} />,
  )
  const p = screen.getByTestId('field').props
  expect(p.autoCapitalize).toBe('none')
  expect(p.autoCorrect).toBe(false)
  expect(p.returnKeyType).toBe('done')
})

test('takes the screen first focus when preferred', async () => {
  await render(
    <TvTextField
      testID="field"
      label="Server address"
      value=""
      onChangeText={() => {}}
      onSubmit={() => {}}
      preferred
    />,
  )
  expect(screen.getByTestId('field').props.hasTVPreferredFocus).toBe(true)
})

// ── framed (task 11c): a field that takes a panel's first focus on Android TV ────────────────────
// react-native-tvos 0.88.1 applies hasTVPreferredFocus only to a View (ReactViewManager's
// setTVPreferredFocus requests the focus); ReactTextInputManager has no such prop, so a TextInput
// marked preferred takes nothing. A framed field's box is a View that takes the D-pad focus (and
// the preferred focus); OK in it gives the focus to its TextInput, which opens the TV keyboard.

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const framed = (preferred: boolean, onFocus = () => {}) =>
  render(
    <ThemeProvider>
      <TvTextField
        testID="find"
        label="Type to find"
        value=""
        framed
        preferred={preferred}
        onFocus={onFocus}
        onChangeText={() => {}}
        onSubmit={() => {}}
      />
    </ThemeProvider>,
  )

test('framed: its box, a View, takes the first focus when preferred; the TextInput is inside it', async () => {
  await framed(true)
  const box = screen.getByTestId('find')
  expect(box.type).toBe('View')
  expect(box.props.hasTVPreferredFocus).toBe(true)
  const input = screen.getByTestId('find-input')
  expect(input.type).toBe('TextInput')
  // nothing rests on the TextInput's own flag: Android TV ignores it
  expect(input.props.hasTVPreferredFocus).not.toBe(true)
  expect(input.props.accessibilityLabel).toBe('Type to find')
  let p = input.parent
  while (p !== null && typeof p.type !== 'string') p = p.parent
  expect(p?.props.testID).toBe('find')
})

test('framed: the preferred focus is decided as the field is made (a flag turned true later would pull the focus)', async () => {
  const { rerender } = await framed(false)
  expect(screen.getByTestId('find').props.hasTVPreferredFocus).toBe(false)
  await rerender(
    <ThemeProvider>
      <TvTextField
        testID="find"
        label="Type to find"
        value=""
        framed
        preferred
        onChangeText={() => {}}
        onSubmit={() => {}}
      />
    </ThemeProvider>,
  )
  expect(screen.getByTestId('find').props.hasTVPreferredFocus).toBe(false)
})

test('framed: OK in the box gives the focus to the TextInput (the TV keyboard); the D-pad focus alone does not', async () => {
  const typing = jest.spyOn(TextInput.prototype as unknown as { focus: () => void }, 'focus')
  const onFocus = jest.fn()
  try {
    await framed(true, onFocus)
    await fireEvent(screen.getByTestId('find'), 'focus')
    expect(onFocus).toHaveBeenCalledTimes(1)
    expect(typing).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByTestId('find'))
    expect(typing).toHaveBeenCalledTimes(1)
    const into = typing.mock.contexts[0] as { props: { testID?: string } }
    expect(into.props.testID).toBe('find-input')
    // the TextInput's focus is the field's too (the hint line hears it)
    await fireEvent(screen.getByTestId('find-input'), 'focus')
    expect(onFocus).toHaveBeenCalledTimes(2)
  } finally {
    typing.mockRestore()
  }
})

test('framed: typed text and the keyboard Done key go through its TextInput', async () => {
  const onChangeText = jest.fn()
  const onSubmit = jest.fn()
  await render(
    <TvTextField
      testID="find"
      label="L"
      value="rsi"
      framed
      onChangeText={onChangeText}
      onSubmit={onSubmit}
    />,
  )
  expect(screen.getByTestId('find-input').props.value).toBe('rsi')
  await fireEvent.changeText(screen.getByTestId('find-input'), 'rsi d')
  expect(onChangeText).toHaveBeenCalledWith('rsi d')
  await fireEvent(screen.getByTestId('find-input'), 'submitEditing')
  expect(onSubmit).toHaveBeenCalledTimes(1)
})

// Done on the TV keyboard (fix round 1, findings 2 and 3): a single-line field blurs as it submits
// (blurAndSubmit), and ReactTextInputManager's editor action then calls clearFocusAndMaybeRefocus:
// View.clearFocus, and Android gives the focus to the first focusable on screen (the chart's top
// bar, outside the open pane menu), and the TV keyboard hides. A framed field takes it back: its
// box is made again (a new key) as the preferred view, which asks for the focus as it is made.
test('framed: the keyboard Done key submits, closes the keyboard and gives the focus back to the box, made again as the preferred view each time', async () => {
  const onSubmit = jest.fn()
  await render(
    <ThemeProvider>
      <TvTextField
        testID="find"
        label="Type to find"
        value="super"
        framed
        onChangeText={() => {}}
        onSubmit={onSubmit}
      />
    </ThemeProvider>,
  )
  const box = screen.getByTestId('find')
  expect(box.props.hasTVPreferredFocus).toBe(false)
  // Done blurs as it submits: the TV keyboard closes (ReactEditText hides it as the focus goes)
  expect(screen.getByTestId('find-input').props.submitBehavior).toBe('blurAndSubmit')
  await fireEvent.press(box)
  await fireEvent(screen.getByTestId('find-input'), 'focus')
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
  // Done: the blur that comes with it is for a TextInput made again, so it may never be heard
  await fireEvent(screen.getByTestId('find-input'), 'submitEditing')
  expect(onSubmit).toHaveBeenCalledTimes(1)
  const again = screen.getByTestId('find')
  expect(again).not.toBe(box)
  expect(again.props.hasTVPreferredFocus).toBe(true)
  expect(screen.getByTestId('find-input').props.value).toBe('super')
  // the box takes the focus: the ring; Down to a row: the edge at rest, not a ring left behind
  await fireEvent(again, 'focus')
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
  await fireEvent(screen.getByTestId('find'), 'blur')
  expect(flat(screen.getByTestId('find')).borderColor).toBe('transparent')
  expect(flat(screen.getByTestId('find-edge')).borderColor).toBe(outline.dark)
  // OK, Done again: made again once more (a flag already true would ask for nothing)
  await fireEvent.press(screen.getByTestId('find'))
  await fireEvent(screen.getByTestId('find-input'), 'focus')
  await fireEvent(screen.getByTestId('find-input'), 'submitEditing')
  expect(onSubmit).toHaveBeenCalledTimes(2)
  const third = screen.getByTestId('find')
  expect(third).not.toBe(again)
  expect(third.props.hasTVPreferredFocus).toBe(true)
})

test('a plain field keeps the default Done (its screen decides what follows)', async () => {
  await render(
    <TvTextField testID="field" label="L" value="" onChangeText={() => {}} onSubmit={() => {}} />,
  )
  expect(screen.getByTestId('field').props.submitBehavior).toBeUndefined()
})

describe.each(['dark', 'light'] as const)('framed, %s', (scheme) => {
  const c = tokens[scheme]
  const ring = buildTheme(scheme).focus
  beforeEach(() => usePrefs.setState({ ...PREFS_DEFAULTS, theme: scheme }))
  afterEach(() => usePrefs.setState(PREFS_DEFAULTS))

  test("at rest a thin edge in the outline token, 3:1 on the card and against the focus ring, with the ring's place clear; focused, the box or its TextInput, the standard 3 dp ring and the grow of every control (task 6b)", async () => {
    const grows = jest.spyOn(Animated, 'timing')
    const lastGrow = () => grows.mock.calls.at(-1)?.[1].toValue
    try {
      await framed(false)
      const box = () => flat(screen.getByTestId('find'))
      const edge = () => flat(screen.getByTestId('find-edge'))
      // at rest: the ring's place is clear, and inside it the quieter edge, thin as a tile's
      expect(box()).toMatchObject({ borderWidth: focus.ringWidth, borderColor: 'transparent' })
      expect(box().backgroundColor).toBe(c.card)
      expect(edge()).toMatchObject({ borderWidth: 1, borderColor: outline[scheme] })
      expect(edge().borderWidth as number).toBeLessThan(focus.ringWidth)
      // WCAG 1.4.11's 3:1 for a control's edge, against the card the pane menu is drawn in
      expect(contrast(outline[scheme], c.card)).toBeGreaterThanOrEqual(3)
      // WCAG 2.4.13's 3:1 between the focused and the unfocused state, and design 5.0 item 3
      // (a large, unmistakable ring): the ring that replaces the edge is told from it at 3 m
      expect(contrast(outline[scheme], ring)).toBeGreaterThanOrEqual(3)
      // what is typed, and the placeholder colour, read from 3 m too (WCAG 1.4.3's 4.5:1 for text)
      const input = screen.getByTestId('find-input')
      expect(flat(input).color).toBe(c.foreground)
      expect(input.props.placeholderTextColor).toBe(c.mutedForeground)
      expect(contrast(c.mutedForeground, c.card)).toBeGreaterThanOrEqual(4.5)
      // the box's focus: the standard ring, three times the edge, and the gentle grow
      await fireEvent(screen.getByTestId('find'), 'focus')
      expect(box()).toMatchObject({ borderWidth: focus.ringWidth, borderColor: ring })
      expect(screen.queryByTestId('find-edge')).toBeNull()
      expect(grows.mock.calls.map(([, to]) => to.toValue)).toEqual([focus.scale])
      // OK: the focus goes to the TextInput; the field still has it, so the ring and the grow stay
      await fireEvent(screen.getByTestId('find'), 'blur')
      await fireEvent(screen.getByTestId('find-input'), 'focus')
      expect(box().borderColor).toBe(ring)
      expect(lastGrow()).toBe(focus.scale)
      expect(screen.queryByTestId('find-edge')).toBeNull()
      // the TextInput lets go (Down to the results): back to rest
      await fireEvent(screen.getByTestId('find-input'), 'blur')
      expect(box().borderColor).toBe('transparent')
      expect(lastGrow()).toBe(1)
      expect(edge().borderColor).toBe(outline[scheme])
    } finally {
      grows.mockRestore()
    }
  })
})

test('framed: OK holds the ring and the grow across the box-to-keyboard hand-off: no dip, no edge, between the box blur and the TextInput focus (final review (f))', async () => {
  const grows = jest.spyOn(Animated, 'timing')
  try {
    await render(
      <ThemeProvider>
        <TvTextField
          testID="find"
          label="L"
          value=""
          framed
          onChangeText={() => {}}
          onSubmit={() => {}}
        />
      </ThemeProvider>,
    )
    await fireEvent(screen.getByTestId('find'), 'focus')
    // OK: the box's blur comes before the TextInput's focus
    await fireEvent.press(screen.getByTestId('find'))
    await fireEvent(screen.getByTestId('find'), 'blur')
    expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
    expect(screen.queryByTestId('find-edge')).toBeNull()
    await fireEvent(screen.getByTestId('find-input'), 'focus')
    expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
    // one grow, never a shrink and a grow again
    expect(grows.mock.calls.map(([, to]) => to.toValue)).toEqual([focus.scale])
  } finally {
    grows.mockRestore()
  }
})

// ── onTyping: whether the TV keyboard is up (final review (g); task 9a) ──────────────────────────
// The hint lines follow it: while the keyboard is up, Down moves among its keys and Back closes it.
// On Android, Back hides the keyboard but leaves the focus in the TextInput: the keyboard takes Back
// before the app sees it, and react-native-tvos 0.88.1's ReactEditText.onKeyUp only flips a private
// flag, so no blur comes. What is heard instead: Keyboard's keyboardDidHide (from the root's IME
// insets, which a TV may never change), and any D-pad key or OK that reaches the app, since the
// keyboard takes those while it is up. OK on a TextInput that has the focus with the keyboard down
// raises it again (TextView.onKeyUp), after its key up has reached the app.

/** Every remote key listener (useTVEventHandler), as Android keeps them. */
let keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void> = []
let keyboard: ReturnType<typeof fakeKeyboard>
beforeEach(() => {
  keys = []
  jest.spyOn(TVEventHandler, 'addListener').mockImplementation((cb) => {
    const key = cb as (typeof keys)[number]
    keys.push(key)
    return {
      remove: () => {
        const at = keys.indexOf(key)
        if (at !== -1) keys.splice(at, 1)
      },
    } as ReturnType<typeof TVEventHandler.addListener>
  })
  keyboard = fakeKeyboard()
})
afterEach(() => jest.restoreAllMocks())

/** A remote key as the app hears it: its key down (0), or its key up (1). */
const remote = (eventType: string, eventKeyAction: 0 | 1) =>
  act(() => {
    for (const k of [...keys]) k({ eventType, eventKeyAction })
  })
/** A press of a remote key: its key down, then its key up. */
const pressKey = async (eventType: string) => {
  await remote(eventType, 0)
  await remote(eventType, 1)
}
const tvKeyboard = (name: 'keyboardDidShow' | 'keyboardDidHide') => act(() => keyboard.emit(name))

const typingField = (framed: boolean, onTyping: (typing: boolean) => void) =>
  render(
    <ThemeProvider>
      <TvTextField
        testID="find"
        label="L"
        value=""
        framed={framed}
        onTyping={onTyping}
        onChangeText={() => {}}
        onSubmit={() => {}}
      />
    </ThemeProvider>,
  )
/** A framed field: OK in its box gives the focus to its TextInput, which opens the keyboard. */
const okInBox = async () => {
  await fireEvent(screen.getByTestId('find'), 'focus')
  await pressKey('select')
  await fireEvent.press(screen.getByTestId('find'))
  await fireEvent(screen.getByTestId('find'), 'blur')
  await fireEvent(screen.getByTestId('find-input'), 'focus')
}

test('framed: onTyping says the keyboard is up from OK in the box until Done closes it', async () => {
  const onTyping = jest.fn()
  await typingField(true, onTyping)
  // the box has the focus: nothing types until OK
  await fireEvent(screen.getByTestId('find'), 'focus')
  expect(onTyping).not.toHaveBeenCalled()
  await okInBox()
  expect(onTyping).toHaveBeenLastCalledWith(true)
  await fireEvent(screen.getByTestId('find-input'), 'submitEditing')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  expect(onTyping).toHaveBeenCalledTimes(2)
})

test('framed: Back closes the keyboard and leaves the focus in the TextInput: keyboardDidHide says it is down, the ring stays, and OK raises it again', async () => {
  const onTyping = jest.fn()
  await typingField(true, onTyping)
  await okInBox()
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // Back: the keyboard hides, and no blur comes
  await tvKeyboard('keyboardDidHide')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  // the field still has the focus: the ring and the grow stay on the box
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
  expect(screen.queryByTestId('find-edge')).toBeNull()
  // OK on the TextInput raises the keyboard again: its key up reaches the app first
  await pressKey('select')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // the keyboard says it is up as well: once is enough
  await tvKeyboard('keyboardDidShow')
  expect(onTyping).toHaveBeenCalledTimes(3)
})

test('framed: with no keyboardDidHide (it may never come on the TV), the next D-pad key or OK that reaches the app says the keyboard is down', async () => {
  const onTyping = jest.fn()
  await typingField(true, onTyping)
  await okInBox()
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // Back hid the keyboard, unheard; Down then reaches the app, its key down first
  await remote('down', 0)
  expect(onTyping).toHaveBeenLastCalledWith(false)
  // OK raises it again; Back, unheard; Left's key up alone (no key downs) says it is down
  await pressKey('select')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  await remote('left', 1)
  expect(onTyping).toHaveBeenLastCalledWith(false)
  // OK again, Back unheard, and OK once more: its key down says down, its key up says up again
  await pressKey('select')
  await remote('select', 0)
  expect(onTyping).toHaveBeenLastCalledWith(false)
  await remote('select', 1)
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // a media or channel key can pass the keyboard while it is up: it says nothing
  await pressKey('playPause')
  await pressKey('channelDown')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // Down to the results: the TextInput's blur says it as well
  await fireEvent(screen.getByTestId('find-input'), 'blur')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  expect(flat(screen.getByTestId('find')).borderColor).toBe('transparent')
})

test('keyboardDidShow says the keyboard is up only while the TextInput has the focus; OK in the box before it has it says nothing', async () => {
  const onTyping = jest.fn()
  await typingField(true, onTyping)
  await fireEvent(screen.getByTestId('find'), 'focus')
  // another field's keyboard, or OK in the box itself: this field types nothing
  await tvKeyboard('keyboardDidShow')
  await pressKey('select')
  expect(onTyping).not.toHaveBeenCalled()
  await okInBox()
  await tvKeyboard('keyboardDidHide')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  // the keyboard comes up again over the focused TextInput: typing
  await tvKeyboard('keyboardDidShow')
  expect(onTyping).toHaveBeenLastCalledWith(true)
})

test('a plain field: the D-pad focus on its TextInput is not typing; OK on it raises the keyboard; keyboardDidHide, a key, the blur and Done each say it is down', async () => {
  const onTyping = jest.fn()
  await typingField(false, onTyping)
  await fireEvent(screen.getByTestId('find'), 'focus')
  expect(onTyping).not.toHaveBeenCalled()
  // the focused TextInput keeps its ring
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
  await pressKey('select')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  // Back: hidden, no blur; the ring stays
  await tvKeyboard('keyboardDidHide')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.primary)
  await pressKey('select')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  await remote('down', 0)
  expect(onTyping).toHaveBeenLastCalledWith(false)
  await pressKey('select')
  await fireEvent(screen.getByTestId('find'), 'submitEditing')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  await pressKey('select')
  expect(onTyping).toHaveBeenLastCalledWith(true)
  await fireEvent(screen.getByTestId('find'), 'blur')
  expect(onTyping).toHaveBeenLastCalledWith(false)
  expect(flat(screen.getByTestId('find')).borderColor).toBe(tokens.dark.border)
  // OK with the focus elsewhere types nothing
  await pressKey('select')
  expect(onTyping).toHaveBeenCalledTimes(8)
})

test('the field hears the remote and the keyboard only while it is mounted; a field that goes while typing says the keyboard is down', async () => {
  const onTyping = jest.fn()
  expect(keys).toHaveLength(0)
  const view = await typingField(true, onTyping)
  expect(keys).toHaveLength(1)
  expect(keyboard.count('keyboardDidShow')).toBe(1)
  expect(keyboard.count('keyboardDidHide')).toBe(1)
  await okInBox()
  expect(onTyping).toHaveBeenLastCalledWith(true)
  await view.unmount()
  expect(keys).toHaveLength(0)
  expect(keyboard.count('keyboardDidShow')).toBe(0)
  expect(keyboard.count('keyboardDidHide')).toBe(0)
  expect(onTyping).toHaveBeenLastCalledWith(false)
})
