// The app's native bindings. Only the app shell imports this file, so the rest of core stays free
// of native modules. Copied from the phone's deps and trimmed to what the TV builds before an app
// group: the device kit (the phone's lock, chart sync files and uuid are not here).
import { deviceModelName, openInBrowserTab, openInSystemBrowser } from '~/core/auth/bindings'
import type { DeviceKit } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { asyncStorageKV } from '~/core/config/bindings'
import { expoSecureKV } from '~/core/credentials/bindings'

// A wrapper, so fetch is never called unbound.
const appFetch: typeof fetch = (input, init) => fetch(input, init)

/** Device sign-in outside an app group (onboarding); the root layout provides it. */
export const defaultDeviceKit: DeviceKit = createDeviceKit({
  fetch: appFetch,
  secureKV: expoSecureKV,
  kv: asyncStorageKV,
  now: () => Date.now(),
  WebSocketImpl: WebSocket,
  allowDevHosts: __DEV__,
  openBrowser: openInBrowserTab,
  openURL: openInSystemBrowser,
  modelName: deviceModelName,
})

/** What the signed-in screens need to sign out (the same stores and fetch as the kit). */
export const defaultAccountDeps = {
  fetch: appFetch,
  secureKV: expoSecureKV,
  kv: asyncStorageKV,
  now: () => Date.now(),
  allowDevHosts: __DEV__,
}
