import * as SecureStore from 'expo-secure-store'
import type { SecureKV } from './secureKV'

/**
 * Native bindings for credentials: the only file here that touches expo modules. The secure store
 * only: the TV has no app lock, so the phone's biometric prompts (expo-local-authentication) are
 * not here.
 */

const THIS_DEVICE: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
}

/** Keychain this-device-only on iOS (kept out of backups); Keystore-backed on Android. */
export const expoSecureKV: SecureKV = {
  get: (key) => SecureStore.getItemAsync(key, THIS_DEVICE),
  set: (key, value) => SecureStore.setItemAsync(key, value, THIS_DEVICE),
  del: (key) => SecureStore.deleteItemAsync(key, THIS_DEVICE),
}
