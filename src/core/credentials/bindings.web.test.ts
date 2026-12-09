// The web build's secure store (Tizen design D2): Tizen's Key Manager as the M70B answered the probe.
import { keyManagerKV, memoryKV } from './bindings.web'

const notFound = () => Object.assign(new Error('not found'), { name: 'NotFoundError' })

/** Key Manager as Tizen 6.5 behaves: `{ name }` aliases, and a save never overwrites. */
function fakeKeyManager() {
  const items = new Map<string, string>()
  return {
    items,
    saveData(name: string, data: string, _pw: null, ok: () => void, fail: (e: Error) => void) {
      if (items.has(name)) fail(Object.assign(new Error('exists'), { name: 'UnknownError' }))
      else {
        items.set(name, data)
        ok()
      }
    },
    getData(alias: { name: string }, _pw: null) {
      const v = items.get(alias.name)
      if (v === undefined) throw notFound()
      return v
    },
    removeData(alias: { name: string }) {
      if (!items.delete(alias.name)) throw notFound()
    },
  }
}
const secret = () => Math.random().toString(36).slice(2)

test('Key Manager: set, get again, set over, delete; a missing one is null', async () => {
  const km = fakeKeyManager()
  const kv = keyManagerKV(km)
  const [a, b] = [secret(), secret()]
  expect(await kv.get('oa.p-1.device')).toBeNull()
  await kv.set('oa.p-1.device', a)
  expect(await kv.get('oa.p-1.device')).toBe(a)
  await kv.set('oa.p-1.device', b)
  expect(await kv.get('oa.p-1.device')).toBe(b)
  await kv.del('oa.p-1.device')
  await kv.del('oa.p-1.device')
  expect(await kv.get('oa.p-1.device')).toBeNull()
})

test('Key Manager names are letters, digits and underscores, one per key', async () => {
  const km = fakeKeyManager()
  const kv = keyManagerKV(km)
  await kv.set('oa.p-1.device', 'x')
  await kv.set('oa_p-1.device', 'y')
  const names = [...km.items.keys()]
  expect(names).toHaveLength(2)
  for (const n of names) expect(n).toMatch(/^\w+$/)
})

test('Key Manager failures other than not found reach the caller', async () => {
  const km = fakeKeyManager()
  km.getData = () => {
    throw Object.assign(new Error('locked'), { name: 'SecurityError' })
  }
  await expect(keyManagerKV(km).get('k')).rejects.toThrow('locked')
})

test('memory: kept for the page only', async () => {
  const kv = memoryKV()
  const v = secret()
  await kv.set('k', v)
  expect(await kv.get('k')).toBe(v)
  await kv.del('k')
  expect(await kv.get('k')).toBeNull()
  expect(await memoryKV().get('k')).toBeNull()
})
