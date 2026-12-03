import { fireEvent, render, screen } from '@testing-library/react-native'
import { Animated, StyleSheet, Text } from 'react-native'
import { tokens } from '../tokens'
import { Focusable } from './Focusable'

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never)

/** Each grow the control starts: where to, over how long, on which driver. */
function grows() {
  const timing = jest.spyOn(Animated, 'timing')
  return () =>
    timing.mock.calls.map(([, c]) => ({
      toValue: c.toValue,
      duration: c.duration,
      useNativeDriver: c.useNativeDriver,
    }))
}
afterEach(() => jest.restoreAllMocks())

test('unfocused: no ring and scale 1', async () => {
  await render(
    <Focusable testID="f" onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  const s = flat(screen.getByTestId('f'))
  expect(s.borderColor).toBe('transparent')
  expect(s.transform).toEqual([{ scale: 1 }])
})

test('focus shows a 3 dp accent ring and grows to 1.05 over 150 ms; blur drops both', async () => {
  const started = grows()
  await render(
    <Focusable testID="f" onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  await fireEvent(screen.getByTestId('f'), 'focus')
  const on = flat(screen.getByTestId('f'))
  expect(on.borderWidth).toBe(3)
  expect(on.borderColor).toBe(tokens.dark.primary)
  // the gentle grow of design 5.0, on the native driver so a busy JS thread never stutters it
  expect(started()).toEqual([{ toValue: 1.05, duration: 150, useNativeDriver: true }])
  await fireEvent(screen.getByTestId('f'), 'blur')
  const off = flat(screen.getByTestId('f'))
  expect(off.borderColor).toBe('transparent')
  expect(started()).toEqual([
    { toValue: 1.05, duration: 150, useNativeDriver: true },
    { toValue: 1, duration: 150, useNativeDriver: true },
  ])
})

test('held: the ring and the grow stay while the focus is in what it holds (a framed field typing), and go once it lets go (task 6b)', async () => {
  const started = grows()
  const at = (held: boolean) => (
    <Focusable testID="f" held={held} onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>
  )
  const { rerender } = await render(at(false))
  const last = () => started().at(-1)?.toValue
  // held without its own focus: the ring and the grow
  await rerender(at(true))
  expect(flat(screen.getByTestId('f'))).toMatchObject({
    borderWidth: 3,
    borderColor: tokens.dark.primary,
  })
  expect(last()).toBe(1.05)
  await rerender(at(false))
  expect(flat(screen.getByTestId('f')).borderColor).toBe('transparent')
  expect(last()).toBe(1)
  // focused, then held as the focus goes inside: the blur keeps the ring and the grow
  await fireEvent(screen.getByTestId('f'), 'focus')
  await rerender(at(true))
  const n = started().length
  await fireEvent(screen.getByTestId('f'), 'blur')
  expect(flat(screen.getByTestId('f')).borderColor).toBe(tokens.dark.primary)
  expect(started()).toHaveLength(n)
  expect(last()).toBe(1.05)
  // let go: both go
  await rerender(at(false))
  expect(flat(screen.getByTestId('f')).borderColor).toBe('transparent')
  expect(last()).toBe(1)
})

test('preferred sets hasTVPreferredFocus; otherwise it is off', async () => {
  await render(
    <>
      <Focusable testID="a" preferred onPress={() => {}}>
        <Text>A</Text>
      </Focusable>
      <Focusable testID="b" onPress={() => {}}>
        <Text>B</Text>
      </Focusable>
    </>,
  )
  expect(screen.getByTestId('a').props.hasTVPreferredFocus).toBe(true)
  expect(screen.getByTestId('b').props.hasTVPreferredFocus).toBeFalsy()
})

test('Select (press) calls the handler', async () => {
  const onPress = jest.fn()
  await render(
    <Focusable testID="f" onPress={onPress}>
      <Text>Go</Text>
    </Focusable>,
  )
  await fireEvent.press(screen.getByTestId('f'))
  expect(onPress).toHaveBeenCalledTimes(1)
})

test('a style prop is kept', async () => {
  await render(
    <Focusable testID="f" onPress={() => {}} style={{ marginTop: 7 }}>
      <Text>Go</Text>
    </Focusable>,
  )
  expect(flat(screen.getByTestId('f')).marginTop).toBe(7)
})

test('grow={false} keeps scale 1 when focused; the 3 dp ring still shows (a pane overlay)', async () => {
  const started = grows()
  await render(
    <Focusable testID="f" grow={false} onPress={() => {}}>
      <Text>Pane</Text>
    </Focusable>,
  )
  await fireEvent(screen.getByTestId('f'), 'focus')
  const on = flat(screen.getByTestId('f'))
  expect(on.borderWidth).toBe(3)
  expect(on.borderColor).toBe(tokens.dark.primary)
  expect(on.transform).toEqual([{ scale: 1 }])
  expect(started()).toEqual([])
})

test('onFocus hears each focus that arrives, and the ring still shows', async () => {
  const onFocus = jest.fn()
  await render(
    <Focusable testID="f" onPress={() => {}} onFocus={onFocus}>
      <Text>Go</Text>
    </Focusable>,
  )
  await fireEvent(screen.getByTestId('f'), 'focus')
  await fireEvent(screen.getByTestId('f'), 'blur')
  await fireEvent(screen.getByTestId('f'), 'focus')
  expect(onFocus).toHaveBeenCalledTimes(2)
  expect(flat(screen.getByTestId('f')).borderColor).toBe(tokens.dark.primary)
})

test('onBlur hears each focus that leaves, and the ring goes', async () => {
  const onBlur = jest.fn()
  await render(
    <Focusable testID="f" onPress={() => {}} onBlur={onBlur}>
      <Text>Go</Text>
    </Focusable>,
  )
  await fireEvent(screen.getByTestId('f'), 'focus')
  await fireEvent(screen.getByTestId('f'), 'blur')
  expect(onBlur).toHaveBeenCalledTimes(1)
  expect(flat(screen.getByTestId('f')).borderColor).toBe('transparent')
})

test('restBorderColor is its edge at rest; the focus ring replaces it while focused', async () => {
  await render(
    <Focusable testID="f" onPress={() => {}} restBorderColor="#123456">
      <Text>Go</Text>
    </Focusable>,
  )
  expect(flat(screen.getByTestId('f')).borderColor).toBe('#123456')
  await fireEvent(screen.getByTestId('f'), 'focus')
  expect(flat(screen.getByTestId('f')).borderColor).toBe(tokens.dark.primary)
  await fireEvent(screen.getByTestId('f'), 'blur')
  expect(flat(screen.getByTestId('f')).borderColor).toBe('#123456')
})

test('nextFocusUp is the view Android moves the focus to on Up; unset, the focus engine picks', async () => {
  await render(
    <>
      <Focusable testID="a" onPress={() => {}} nextFocusUp={42}>
        <Text>A</Text>
      </Focusable>
      <Focusable testID="b" onPress={() => {}}>
        <Text>B</Text>
      </Focusable>
    </>,
  )
  expect(screen.getByTestId('a').props.nextFocusUp).toBe(42)
  expect(screen.getByTestId('b').props.nextFocusUp).toBeUndefined()
})

test('a ring of its own (task 9a): wider and in another colour while focused', async () => {
  await render(
    <Focusable testID="f" ringWidth={6} ringColor="#3b82f6" grow={false} onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  expect(flat(screen.getByTestId('f'))).toMatchObject({
    borderWidth: 6,
    borderColor: 'transparent',
  })
  await fireEvent(screen.getByTestId('f'), 'focus')
  expect(flat(screen.getByTestId('f'))).toMatchObject({ borderWidth: 6, borderColor: '#3b82f6' })
})

test('skip takes it out of the focus engine; without it the control is focusable', async () => {
  await render(
    <Focusable testID="f" skip onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  expect(screen.getByTestId('f').props.focusable).toBe(false)
  await render(
    <Focusable testID="g" onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  expect(screen.getByTestId('g').props.focusable).not.toBe(false)
})

test('array children of the same shape keep the view and its ref steady across renders (a ticking tile; final review (l))', async () => {
  const ref = jest.fn()
  const at = (price: string) => (
    <Focusable testID="f" ref={ref} onPress={() => {}}>
      <Text>NIFTY</Text>
      <Text>{price}</Text>
    </Focusable>
  )
  const { rerender } = await render(at('100'))
  const view = screen.getByTestId('f')
  await rerender(at('101'))
  await rerender(at('102'))
  // one call with the view: an array child keyed the animated props by identity, so every render
  // made a new node and set the ref again (null, then the view)
  expect(ref.mock.calls.map(([v]) => v === null)).toEqual([false])
  expect(screen.getByTestId('f')).toBe(view)
  expect(screen.getByText('102')).toBeTruthy()
})
