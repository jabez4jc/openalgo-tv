// The app's native bindings. Only the app shell imports this file, so the rest of core stays free
// of native modules. Copied from the phone's deps and trimmed: no app lock, no chart sync files
// yet, and no expo-crypto (`core/config/uuid.ts` makes the profile id).
import { deviceModelName, openInBrowserTab, openInSystemBrowser } from '~/core/auth/bindings'
import type { DeviceKit } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { asyncStorageKV } from '~/core/config/bindings'
import { expoSecureKV } from '~/core/credentials/bindings'
import type { PlatformDeps } from './services'

/** What the signed-in services are built from; the app group adds its `onSignedOut`. */
export const defaultAppDeps: PlatformDeps = {
  // A wrapper, so fetch is never called unbound.
  fetch: (input, init) => fetch(input, init),
  WebSocketImpl: WebSocket,
  secureKV: expoSecureKV,
  kv: asyncStorageKV,
  now: () => Date.now(),
  allowDevHosts: __DEV__,
}

/** Device sign-in outside an app group (onboarding); the root layout provides it. */
export const defaultDeviceKit: DeviceKit = createDeviceKit({
  fetch: defaultAppDeps.fetch,
  secureKV: defaultAppDeps.secureKV,
  kv: defaultAppDeps.kv,
  now: defaultAppDeps.now,
  WebSocketImpl: defaultAppDeps.WebSocketImpl,
  allowDevHosts: defaultAppDeps.allowDevHosts,
  openBrowser: openInBrowserTab,
  openURL: openInSystemBrowser,
  modelName: deviceModelName,
})

/** What the signed-in screens need to sign out (the same stores and fetch as the kit). */
export const defaultAccountDeps = {
  fetch: defaultAppDeps.fetch,
  secureKV: defaultAppDeps.secureKV,
  kv: defaultAppDeps.kv,
  now: defaultAppDeps.now,
  allowDevHosts: defaultAppDeps.allowDevHosts,
}
