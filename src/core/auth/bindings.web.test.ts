// The device kit's model on web (Tizen): the browser names no model for a Samsung TV, so the name
// OpenAlgo web lists comes from Samsung's product info, as Android's comes from expo-device.
import { deviceModelName } from './bindings.web'
import { deviceNameFrom } from './deviceName'

const g = globalThis as { webapis?: unknown }
afterEach(() => {
  delete g.webapis
})

test("on Samsung the model is the TV's full model name, from its product info", () => {
  g.webapis = { productinfo: { getRealModel: () => 'LS43BM700U' } }
  expect(deviceModelName()).toBe('LS43BM700U')
  expect(deviceNameFrom(deviceModelName())).toBe('OpenAlgo TV (LS43BM700U)')
})

test('without Samsung’s API, or when it refuses or names none, no model: the name is OpenAlgo TV', () => {
  expect(deviceModelName()).toBeNull()
  g.webapis = {}
  expect(deviceModelName()).toBeNull()
  g.webapis = {
    productinfo: {
      getRealModel: () => {
        throw Object.assign(new Error('no privilege'), { name: 'SecurityError' })
      },
    },
  }
  expect(deviceModelName()).toBeNull()
  g.webapis = { productinfo: { getRealModel: () => '' } }
  expect(deviceModelName()).toBeNull()
  expect(deviceNameFrom(deviceModelName())).toBe('OpenAlgo TV')
})
