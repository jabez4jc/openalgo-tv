import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { tokens } from '../tokens'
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
