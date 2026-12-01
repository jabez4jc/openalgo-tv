// The app's native bindings. Only the app shell imports this file, so the rest of core stays free
// of native modules. Copied from the phone's deps and trimmed: no app lock, and the profile id from
// `core/config/uuid.ts` (expo-crypto is chart sync's, for its SHA-256 only).
import { deviceModelName, openInBrowserTab, openInSystemBrowser } from '~/core/auth/bindings'
import type { DeviceKit } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { expoChartSyncFiles } from '~/core/chartsync/bindings'
import { asyncStorageKV } from '~/core/config/bindings'
import { expoSecureKV } from '~/core/credentials/bindings'
import type { XhrLike } from '~/core/http/conditional'
import type { PlatformDeps } from './services'

/** What the signed-in services are built from; the app group adds its `onSignedOut`. */
export const defaultAppDeps: PlatformDeps = {
  // A wrapper, so fetch is never called unbound.
  fetch: (input, init) => fetch(input, init),
  WebSocketImpl: WebSocket,
  secureKV: expoSecureKV,
  kv: asyncStorageKV,
  now: () => Date.now(),
  // Not moved by a date change, so a clock set back cannot skip an open.
  monotonicNow: () => performance.now(),
  allowDevHosts: __DEV__,
  // Chart sync (chart sync design 6, 7): React Native's XMLHttpRequest, whose progress events the
  // idle timeout needs, and the TV's files. The TV is an Android TV only.
  chartSync: {
    files: expoChartSyncFiles,
    // The standard object; its handlers are typed with the event they ignore here.
    xhr: () => new XMLHttpRequest() as unknown as XhrLike,
    os: 'android',
  },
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
