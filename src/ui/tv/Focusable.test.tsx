import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet, Text } from 'react-native'
import { tokens } from '../tokens'
import { Focusable } from './Focusable'

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never)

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

test('focus shows a 3 dp accent ring and scale 1.05; blur drops both', async () => {
  await render(
    <Focusable testID="f" onPress={() => {}}>
      <Text>Go</Text>
    </Focusable>,
  )
  await fireEvent(screen.getByTestId('f'), 'focus')
  const on = flat(screen.getByTestId('f'))
  expect(on.borderWidth).toBe(3)
  expect(on.borderColor).toBe(tokens.dark.primary)
  expect(on.transform).toEqual([{ scale: 1.05 }])
  await fireEvent(screen.getByTestId('f'), 'blur')
  const off = flat(screen.getByTestId('f'))
  expect(off.borderColor).toBe('transparent')
  expect(off.transform).toEqual([{ scale: 1 }])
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
