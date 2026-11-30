import { expoSecureKV } from './bindings'

// The expo modules are reached only through jest's mock registry, so this test, like the rest
// of the pure core outside bindings.ts, imports no expo-* module (core-logic-pure).
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(async () => 'stored'),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}))

const secure: {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: number
  getItemAsync: jest.Mock
  setItemAsync: jest.Mock
  deleteItemAsync: jest.Mock
} = jest.requireMock('expo-secure-store')

const THIS_DEVICE = { keychainAccessible: secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

afterEach(() => jest.clearAllMocks())

describe('expoSecureKV', () => {
  test('every call uses WHEN_UNLOCKED_THIS_DEVICE_ONLY', async () => {
    expect(await expoSecureKV.get('oa.p1.device')).toBe('stored')
    await expoSecureKV.set('oa.p1.device', 'v')
    await expoSecureKV.del('oa.p1.device')
    expect(secure.getItemAsync).toHaveBeenCalledWith('oa.p1.device', THIS_DEVICE)
    expect(secure.setItemAsync).toHaveBeenCalledWith('oa.p1.device', 'v', THIS_DEVICE)
    expect(secure.deleteItemAsync).toHaveBeenCalledWith('oa.p1.device', THIS_DEVICE)
  })
})
