import type { SecureKV } from './secureKV'

/**
 * The web build's secure store (Tizen design D2), in place of bindings.ts on web: expo-secure-store
 * has no web store. On the TV, Tizen's Key Manager, as the M70B answered the probe: an alias is
 * `{ name }`, and a save never overwrites, so the old item is removed first. In a browser without
 * Tizen (the desktop check), memory only: a token lasts until the page closes and is never
 * written anywhere. Named as bindings.ts names it, so deps.ts is the same on both.
 */

type Alias = { name: string }
export type KeyManager = {
  saveData(
    name: string,
    data: string,
    password: null,
    ok: () => void,
    fail: (e: Error) => void,
  ): void
  getData(alias: Alias, password: null): string
  removeData(alias: Alias): void
}

const isNotFound = (e: unknown) => (e as { name?: unknown } | null)?.name === 'NotFoundError'

/** A key as a Key Manager name: letters and digits as they are, anything else `_<hex>_`. */
const nameOf = (key: string) =>
  key.replace(/[^A-Za-z0-9]/g, (c) => `_${(c.codePointAt(0) ?? 0).toString(16)}_`)

export function keyManagerKV(km: KeyManager): SecureKV {
  const remove = (name: string) => {
    try {
      km.removeData({ name })
    } catch (e) {
      if (!isNotFound(e)) throw e
    }
  }
  return {
    get: async (key) => {
      try {
        return km.getData({ name: nameOf(key) }, null)
      } catch (e) {
        if (isNotFound(e)) return null
        throw e
      }
    },
    set: (key, value) =>
      new Promise((resolve, reject) => {
        const name = nameOf(key)
        remove(name)
        km.saveData(name, value, null, resolve, reject)
      }),
    del: async (key) => remove(nameOf(key)),
  }
}

export function memoryKV(): SecureKV {
  const items = new Map<string, string>()
  return {
    get: async (key) => items.get(key) ?? null,
    set: async (key, value) => {
      items.set(key, value)
    },
    del: async (key) => {
      items.delete(key)
    },
  }
}

const km = (globalThis as { tizen?: { keymanager?: KeyManager } }).tizen?.keymanager
export const expoSecureKV: SecureKV = km ? keyManagerKV(km) : memoryKV()
