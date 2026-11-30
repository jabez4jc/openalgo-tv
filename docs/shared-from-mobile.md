# Code shared with openalgo-mobile

Every file OpenAlgo TV copied from [openalgo-mobile](https://github.com/marketcalls/openalgo-mobile), with the commit it
came from and what changed on the way. When a shared file changes in either app, carry the fix across and say in the
commit whether the other app needs it (CLAUDE.md).

`77b8a83` is openalgo-mobile's v0.2.0 release candidate (branch `phase1/v0.2.0`). Once the phone's v0.2.0 merge lands on
its `main`, diff these paths between `77b8a83` and that merge and carry any change (ruling R4 of the milestone 1 plan).

## Sign-in core (milestone 1, task 3)

Device sign-in, discovery, OpenAlgo Desktop detection, tokens, the HTTP client and what they need, as the `openalgo-tv`
client: it asks for `read:market read:charts` only, never `read:account` or `write:orders` (design 3 and 9).

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/log/logger.ts` | `77b8a83` | `src/core/log/logger.ts` | Unchanged. |
| `src/core/log/logger.test.ts` | `77b8a83` | `src/core/log/logger.test.ts` | Unchanged. |
| `src/core/config/bindings.ts` | `77b8a83` | `src/core/config/bindings.ts` | Unchanged. |
| `src/core/config/constants.ts` | `77b8a83` | `src/core/config/constants.ts` | `DEFAULT_LOCK_AFTER_MS` removed (no app lock). |
| `src/core/config/constants.test.ts` | `77b8a83` | `src/core/config/constants.test.ts` | Unchanged. |
| `src/core/config/prefs.ts` | `77b8a83` | `src/core/config/prefs.ts` | Theme changed (ruling R7): `z.enum(['dark', 'light']).catch('dark')`, default dark, so a stored `system` reads as dark (the TV is dark by default and has no system scheme). Removed: `appLock`, `lockAfterMs` (no app lock), `chartOneTap`, `oneTapDefaults` with its types, `liveRiskAck` (trading), `volSurfaceMode` (no tools). Kept: `theme`, `hideContentAndroid`, `updateCheck`, `disclosureAck`. |
| `src/core/config/prefs.test.ts` | `77b8a83` | `src/core/config/prefs.test.ts` | Test changed: the default theme is dark, a stored `system` reads as dark, the invalid-theme case loads dark; the cases of the removed prefs left with them; the defaults, `setPrefs` and invalid-values cases use the prefs the TV keeps. |
| `src/core/config/product.ts` | `77b8a83` | `src/core/config/product.ts` | Unchanged. |
| `src/core/config/product.test.ts` | `77b8a83` | `src/core/config/product.test.ts` | Unchanged. |
| `src/core/config/profile.ts` | `77b8a83` | `src/core/config/profile.ts` | Unchanged. |
| `src/core/config/profile.test.ts` | `77b8a83` | `src/core/config/profile.test.ts` | Unchanged. |
| `src/core/config/storage.ts` | `77b8a83` | `src/core/config/storage.ts` | Unchanged. |
| `src/core/config/storage.test.ts` | `77b8a83` | `src/core/config/storage.test.ts` | Unchanged. |
| `src/core/config/urlRules.ts` | `77b8a83` | `src/core/config/urlRules.ts` | Unchanged. |
| `src/core/config/urlRules.test.ts` | `77b8a83` | `src/core/config/urlRules.test.ts` | Unchanged. |
| `src/core/config/version.ts` | `77b8a83` | `src/core/config/version.ts` | Unchanged. |
| `src/core/config/version.test.ts` | `77b8a83` | `src/core/config/version.test.ts` | Unchanged. |
| `src/core/credentials/bindings.ts` | `77b8a83` | `src/core/credentials/bindings.ts` | `expoSecureKV` only: `expoConfirm`, `expoAuthenticate`, `canUseAppLock` and the `expo-local-authentication` import removed (no app lock on the TV; `lock.ts` is not copied). |
| `src/core/credentials/bindings.test.ts` | `77b8a83` | `src/core/credentials/bindings.test.ts` | Test changed: the `expo-local-authentication` cases left with the code they tested. |
| `src/core/credentials/secureKV.ts` | `77b8a83` | `src/core/credentials/secureKV.ts` | Unchanged. |
| `src/core/credentials/status.ts` | `77b8a83` | `src/core/credentials/status.ts` | `check` asks `ping` for the broker session (the phone asks `funds`, which needs `read:account`). `FundsSchema` import removed. |
| `src/core/credentials/status.test.ts` | `77b8a83` | `src/core/credentials/status.test.ts` | Test changed: `check` cases answer on `POST /api/v1/ping`; the first also checks that nothing but ping is sent. |
| `src/core/http/api.ts` | `77b8a83` | `src/core/http/api.ts` | Unchanged. |
| `src/core/http/api.test.ts` | `77b8a83` | `src/core/http/api.test.ts` | Unchanged. |
| `src/core/http/client.ts` | `77b8a83` | `src/core/http/client.ts` | Unchanged. |
| `src/core/http/client.test.ts` | `77b8a83` | `src/core/http/client.test.ts` | Unchanged. |
| `src/core/http/client.bearer.test.ts` | `77b8a83` | `src/core/http/client.bearer.test.ts` | Unchanged. |
| `src/core/http/clients.ts` | `77b8a83` | `src/core/http/clients.ts` | Unchanged. |
| `src/core/http/clients.test.ts` | `77b8a83` | `src/core/http/clients.test.ts` | Unchanged. |
| `src/core/http/coerce.ts` | `77b8a83` | `src/core/http/coerce.ts` | Unchanged. |
| `src/core/http/coerce.test.ts` | `77b8a83` | `src/core/http/coerce.test.ts` | Unchanged. |
| `src/core/http/conditional.ts` | `77b8a83` | `src/core/http/conditional.ts` | Unchanged. |
| `src/core/http/conditional.test.ts` | `77b8a83` | `src/core/http/conditional.test.ts` | Unchanged. |
| `src/core/http/endpoints.ts` | `77b8a83` | `src/core/http/endpoints.ts` | Unchanged. |
| `src/core/http/endpoints.test.ts` | `77b8a83` | `src/core/http/endpoints.test.ts` | Unchanged. |
| `src/core/http/errors.ts` | `77b8a83` | `src/core/http/errors.ts` | Sentences: "this phone" is "this TV"; "tap Try again" is "select Try again"; `NotPermitted` is "This TV signs in for market data and charts only, so it cannot do this." (the phone's invites signing in again with Trading ticked); `AuthRetry` ends "Try again." |
| `src/core/http/errors.test.ts` | `77b8a83` | `src/core/http/errors.test.ts` | Test changed: the TV's sentences (see `errors.ts`). |
| `src/core/http/scheduler.ts` | `77b8a83` | `src/core/http/scheduler.ts` | Unchanged. |
| `src/core/http/scheduler.test.ts` | `77b8a83` | `src/core/http/scheduler.test.ts` | Unchanged. |
| `src/core/http/schemas.ts` | `77b8a83` | `src/core/http/schemas.ts` | Unchanged. |
| `src/core/http/schemas.test.ts` | `77b8a83` | `src/core/http/schemas.test.ts` | Unchanged. |
| `src/core/http/serverClock.ts` | `77b8a83` | `src/core/http/serverClock.ts` | Unchanged. |
| `src/core/http/serverClock.test.ts` | `77b8a83` | `src/core/http/serverClock.test.ts` | Unchanged. |
| `src/core/auth/bindings.ts` | `77b8a83` | `src/core/auth/bindings.ts` | Unchanged. |
| `src/core/auth/contract.ts` | `77b8a83` | `src/core/auth/contract.ts` | `DEVICE_CLIENT_ID` is `'openalgo-tv'`. New `TV_SCOPES = ['read:market', 'read:charts']`, also all the TV keeps of a grant (`TokenSet.scopes`, final review fix). `REQUIRED_SCOPES` is `['read:market']` (the phone's also needs `read:account`, which the TV never asks for). `DeviceKit.start` takes `{ deviceName }` only: no caller chooses scopes. Docs of `check`, `deviceName`, `viewOnly` (always true on a signed-in TV). `DEVICE_SCOPES`, `DeviceScope`, `SCOPE_LABELS` and `AuthState.viewOnly` kept: they name what a server may offer or grant. |
| `src/core/auth/contract.test.tsx` | `77b8a83` | `src/core/auth/contract.test.tsx` | Unchanged. |
| `src/core/auth/control.ts` | `77b8a83` | `src/core/auth/control.ts` | Unchanged. |
| `src/core/auth/deviceName.ts` | `77b8a83` | `src/core/auth/deviceName.ts` | `FALLBACK_DEVICE_NAME` is `'OpenAlgo TV'`; `deviceNameFrom` gives `'OpenAlgo TV (<model>)'` within 40 characters (the phone sends the bare model). |
| `src/core/auth/discovery.ts` | `77b8a83` | `src/core/auth/discovery.ts` | Unchanged. |
| `src/core/auth/discovery.test.ts` | `77b8a83` | `src/core/auth/discovery.test.ts` | Test changed: `clients_supported: ['openalgo-mobile']` is unusable (the phone's case was `['openalgo-tv']`); `unusable: scopes` only without `read:market`, and a server without `read:account` is on. |
| `src/core/auth/kit.ts` | `77b8a83` | `src/core/auth/kit.ts` | `check` sends `ping` alone (the phone: `funds`, then `ping`); a 403 "Invalid openalgo apikey" from ping is the broker logged out. `FundsSchema` import removed. |
| `src/core/auth/kit.test.ts` | `77b8a83` | `src/core/auth/kit.test.ts` | Test changed: device-name expectations are the TV's; `start` without scopes; an approval of `read:market read:account` keeps `read:market` only; `check` expects `ping` alone and reads the broker logged out from ping's 403; the `funds` route left the setup. |
| `src/core/auth/notice.ts` | `77b8a83` | `src/core/auth/notice.ts` | Unchanged. |
| `src/core/auth/scopes.ts` | `77b8a83` | `src/core/auth/scopes.ts` | Unchanged. |
| `src/core/auth/scopes.test.ts` | `77b8a83` | `src/core/auth/scopes.test.ts` | Test changed: the phone's view-only case (Trading sentence) is the TV's grant: with `TV_SCOPES` every order write and every account read is refused unsent; market reads and `ping` are sent. |
| `src/core/auth/session.ts` | `77b8a83` | `src/core/auth/session.ts` | Unchanged. |
| `src/core/auth/session.test.ts` | `77b8a83` | `src/core/auth/session.test.ts` | Unchanged. |
| `src/core/auth/tokenStore.ts` | `77b8a83` | `src/core/auth/tokenStore.ts` | Unchanged. |
| `src/core/auth/tokenStore.test.ts` | `77b8a83` | `src/core/auth/tokenStore.test.ts` | Unchanged. |
| `src/core/auth/wire.ts` | `77b8a83` | `src/core/auth/wire.ts` | New `requestedScopes(e)`: `TV_SCOPES` the server offers, and always `REQUIRED_SCOPES`, so `scope` is never empty. The code request sends it; `DeviceWire.start` takes `{ deviceName }` only (the phone sends the caller's `scopes`). `scopesOf` keeps `TV_SCOPES` of the granted `scope` (the phone keeps every `DEVICE_SCOPES` name), on the first token and on every refresh, so a server that grants `read:account` or `write:orders` is never taken up on it and the session's `onScopes` never adopts them (defence in depth, final review fix). |
| `src/core/auth/wire.test.ts` | `77b8a83` | `src/core/auth/wire.test.ts` | Test changed: `client_id=openalgo-tv`; the code request's `scope` is `read:market` of what the fixture offers (no `read:account`, no `write:orders`); `start` without scopes; an approval granting all four keeps `read:market read:charts`. |
| `src/core/services/connection.ts` | `77b8a83` | `src/core/services/connection.ts` | Unchanged. |
| `src/core/services/connection.test.ts` | `77b8a83` | `src/core/services/connection.test.ts` | Unchanged. |
| `src/core/realtime/handshake.ts` | `77b8a83` | `src/core/realtime/handshake.ts` | Unchanged. |
| `src/core/realtime/handshake.test.ts` | `77b8a83` | `src/core/realtime/handshake.test.ts` | Unchanged. |
| `src/core/realtime/protocol.ts` | `77b8a83` | `src/core/realtime/protocol.ts` | Unchanged. |
| `src/core/realtime/protocol.test.ts` | `77b8a83` | `src/core/realtime/protocol.test.ts` | Unchanged. |
| `src/core/realtime/types.ts` | `77b8a83` | `src/core/realtime/types.ts` | Unchanged. |
| `src/core/chartsync/contract.ts` | `77b8a83` | `src/core/chartsync/contract.ts` | Constants and state types only: `ChartRecordsCopy`, `ChartSync`, `ChartSyncContext`, `useChartSync`, `useChartSyncState` and the `~/dom` type imports removed until the chart (milestone 2) copies the whole file. |
| `src/core/chartsync/contract.test.tsx` | `77b8a83` | `src/core/chartsync/contract.test.tsx` | Test changed: assertions that need `src/dom` (`CHART_NATIVE_PATHS`, `DROPPED_REASONS`, `MAX_VALUE`) and the React-seam cases left until the whole file is copied. |
| `test/helpers/memoryKV.ts` | `77b8a83` | `test/helpers/memoryKV.ts` | Unchanged. |
| `test/helpers/fakeFetch.ts` | `77b8a83` | `test/helpers/fakeFetch.ts` | Unchanged. |
| `test/helpers/fakeDeviceAuth.ts` | `77b8a83` | `test/helpers/fakeDeviceAuth.ts` | `fixedSocketAuth` and its `~/core/realtime/wsClient` type import removed until `wsClient` is copied. |
| `test/helpers/fakeSocket.ts` | `77b8a83` | `test/helpers/fakeSocket.ts` | Unchanged. |
| `test/helpers/consoleLogs.ts` | `77b8a83` | `test/helpers/consoleLogs.ts` | Unchanged. |
| `test/fixtures/openalgo-docs/funds.json` | `77b8a83` | `test/fixtures/openalgo-docs/funds.json` | Unchanged. |
| `test/fixtures/openalgo-docs/multiquotes.json` | `77b8a83` | `test/fixtures/openalgo-docs/multiquotes.json` | Unchanged. |
| `test/fixtures/openalgo-docs/analyzer-analyze.json` | `77b8a83` | `test/fixtures/openalgo-docs/analyzer-analyze.json` | Unchanged. |
| `test/fixtures/openalgo-docs/analyzer-live.json` | `77b8a83` | `test/fixtures/openalgo-docs/analyzer-live.json` | Unchanged. |
| `test/fixtures/openalgo-docs/depth.json` | `77b8a83` | `test/fixtures/openalgo-docs/depth.json` | Unchanged. |

Written for the TV (not a copy): `src/core/auth/tv.test.ts` (with the scopes a TV keeps when a server grants all four).

Not copied, on purpose: `src/core/credentials/lock.ts` and `lock.test.ts` (the app lock's biometrics; the TV has none),
and `test/helpers/signedIn.ts` (only `lock.test.ts` uses it).

## Tooling (milestone 1, task 1)

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `babel.config.js` | `77b8a83` | `babel.config.js` | The React Compiler's `sources` filter for the pinned web frontend removed (the TV has no copy of the frontend). |
| `metro.config.js` | `77b8a83` | `metro.config.js` | The `~/` alias only: the `@/` frontend alias, its watch folder, the frontend check and the two frontend stubs removed. |
| `tsconfig.json` | `77b8a83` | `tsconfig.json` | The `@/*` path and the `spike`, `dev`, `openalgo` excludes removed. |
| `biome.json` | `77b8a83` | `biome.json` | Excludes of phone-only files (`src/ui/tokens.ts`, the registries, the frontend CSS, `spike`, `test/golden`, `public/chart-runtime`, `openalgo`) and the CSS Tailwind option removed. |
| `jest.config.js` | `77b8a83` | `jest.config.js` | One `jest-expo` project (the phone has a native and a DOM project), no Reanimated resolver, no `@/` mapper, no ESM transform list. |
| `jest.setup.ts` | `77b8a83` | `jest.setup.ts` | The AsyncStorage mock only (the phone's NetInfo, gesture handler, worklets, Reanimated and expo-symbols mocks removed). |
| `.dependency-cruiser.cjs` | `77b8a83` | `.dependency-cruiser.cjs` | The rules `core-no-features`, `no-cross-feature`, `no-unresolvable`, `no-circular` and (task 3) `core-logic-pure`, word for word; the DOM, market, frontend and chart-library rules come with those folders. |
| `expo-env.d.ts` | `77b8a83` | `expo-env.d.ts` | Unchanged. |
| `plugins/withGwpAsanNever.js` | `77b8a83` | `plugins/withGwpAsanNever.js` | Unchanged. |
| `plugins/gwpAsan.js` | `77b8a83` | `plugins/gwpAsan.js` | Unchanged. |
| `plugins/gwpAsan.test.js` | `77b8a83` | `plugins/gwpAsan.test.js` | Unchanged. |

## Brand (milestone 1, task 2)

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `scripts/gen-brand.mjs` | `77b8a83` | `scripts/gen-brand.mjs` | The favicon output removed; the Android TV banner (`TV_BANNER`, `bannerSvg()`, 640x360) added. |
| `assets/brand/README.md` | `77b8a83` | `assets/brand/README.md` | The banner row added, the favicon row removed, the test sentence and the BrandMark note changed. |
| `assets/brand/openalgo-logo.svg` | `77b8a83` | `assets/brand/openalgo-logo.svg` | Unchanged. |
| `assets/brand/openalgo-logo-white.svg` | `77b8a83` | `assets/brand/openalgo-logo-white.svg` | Unchanged (regenerated, identical). |
| `assets/brand/openalgo-mark.svg` | `77b8a83` | `assets/brand/openalgo-mark.svg` | Unchanged (regenerated, identical). |
| `assets/brand/openalgo-mark.png` | `77b8a83` | `assets/brand/openalgo-mark.png` | Unchanged (regenerated, identical). |
| `assets/brand/openalgo-mark@2x.png` | `77b8a83` | `assets/brand/openalgo-mark@2x.png` | Unchanged (regenerated, identical). |
| `assets/brand/openalgo-mark@3x.png` | `77b8a83` | `assets/brand/openalgo-mark@3x.png` | Unchanged (regenerated, identical). |
| `assets/images/icon.png` | `77b8a83` | `assets/images/icon.png` | Unchanged (regenerated, identical). |
| `assets/images/android-icon-foreground.png` | `77b8a83` | `assets/images/android-icon-foreground.png` | Unchanged (regenerated, identical). |
| `assets/images/android-icon-monochrome.png` | `77b8a83` | `assets/images/android-icon-monochrome.png` | Unchanged (regenerated, identical). |
| `assets/images/splash-icon.png` | `77b8a83` | `assets/images/splash-icon.png` | Unchanged (regenerated, identical). |

## Repository files (first commit)

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `.gitignore` | matches `77b8a83` | `.gitignore` | Unchanged. |
| `.gitleaks.toml` | matches `77b8a83` | `.gitleaks.toml` | The title is `openalgo-tv`; a comment names openalgo-mobile's commit 462599c. |

## Interface kit (milestone 1, task 4)

The colours, theme, text and QR code the TV screens use. The TV-only components (`src/ui/tv/Screen.tsx`, `Focusable.tsx`,
`TvTextField.tsx`) are new, not copied.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/ui/tokens.ts` | `77b8a83` | `src/ui/tokens.ts` | Kept `light`, `dark` and `trade`; the `analyzer` and `status` groups are removed. Added `spacing` (48/27 dp safe area), `type` (10-foot sizes) and `focus` (3 dp ring, scale 1.05). |
| `src/ui/theme.tsx` | `77b8a83` | `src/ui/theme.tsx` | No `useColorScheme` or `system` (dark by default, the preference is the scheme); `analyzer` and `status` removed; `focus` colour added (the palette's `primary`: the phone's `accent` is `#262626` on a `#0a0a0a` background, too faint for a ring). |
| `src/ui/Text.tsx` | `77b8a83` | `src/ui/Text.tsx` | Sizes from the TV `type` tokens; `mono` variant replaced by `code` (large, for the device code). |
| `src/ui/QrCode.tsx` | `77b8a83` | `src/ui/QrCode.tsx` | Unchanged. |
| `src/ui/QrCode.test.tsx` | `77b8a83` | `src/ui/QrCode.test.tsx` | Unchanged. |
| `src/ui/qr/encode.ts` | `77b8a83` | `src/ui/qr/encode.ts` | Unchanged. |
| `src/ui/qr/encode.test.ts` | `77b8a83` | `src/ui/qr/encode.test.ts` | Unchanged. |
| `src/ui/qr/vectors.json` | `77b8a83` | `src/ui/qr/vectors.json` | Unchanged. |

## Server address and discovery outcomes (milestone 1, task 5)

Copied and trimmed from the phone's onboarding; the screens (`src/app/(onboarding)/*`, `src/features/onboarding/Notice.tsx`)
are new for the TV, built with the TV kit. `src/ui/tv/TvTextField.tsx` (not a copy) gained a `preferred` prop.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/features/onboarding/flow.ts` | `77b8a83` | `src/features/onboarding/flow.ts` | Trimmed to the server step: `checkServer` reads discovery, then app-info. With no discovery app-info decides the route and its failure is the error line; when discovery answers, app-info is read for the full version only (discovery's `openalgo_version` is major.minor, and Settings shows the version), best effort: a failure leaves the version unknown and never shows an error line (final review fix). New `routeForDiscovery` gives `/device`, `/device-off`, `/desktop-not-yet`, `/not-ready`, `/update` (the phone's version floor, fix round 1) or one error line. The phone's probe and feed test are not copied; its save is `saveSignIn.ts`. |
| `src/features/onboarding/flow.test.ts` | `77b8a83` | `src/features/onboarding/flow.test.ts` | Written for the TV's `routeForDiscovery` and `checkServer`. |
| `src/features/onboarding/copy.ts` | `77b8a83` | `src/features/onboarding/copy.ts` | Server, URL-error, device-off (`deviceOffVariant`, `deviceOffText`, `deviceOffAdmin`) and Desktop-not-yet copy only. "phone" is "TV", "tap" is "select", "OpenAlgo Mobile" is "OpenAlgo TV"; no browser button (new `deviceOffPageLine` names the page's address); the scopes sentence names Market data only; new `COPY.prefill`, `COPY.hint`, `NOT_READY_COPY`. |
| `src/features/onboarding/copy.test.ts` | `77b8a83` | `src/features/onboarding/copy.test.ts` | Written for the TV's copy (Admin and Device sign-in, `/admin` for Desktop, no phone wording). |
| `src/features/onboarding/context.tsx` | `77b8a83` | `src/features/onboarding/context.tsx` | Draft holds the server step's answer only (no saved profile, signed-out notice or sign-in yet). |
| `src/features/onboarding/useServerSubmit.ts` | `77b8a83` | `src/features/onboarding/useServerSubmit.ts` | The TV's five routes (`/device`, `/device-off`, `/desktop-not-yet`, `/not-ready`, `/update`), one error line, the same stale-answer guard; no http warning or iOS. |
| `src/features/onboarding/screens/{ServerScreen,DeviceOffScreen,DesktopNotYetScreen}.tsx`, `components/UrlField.tsx`, `screens/screens.test.tsx` | `77b8a83` | `src/app/(onboarding)/{server,device-off,desktop-not-yet,not-ready}.tsx`, `src/features/onboarding/screens.test.tsx` | Behaviour and wording only; built new with the TV kit (not copied). The server field is pre-filled with the last profile's address, which sign-out keeps (the phone's `draft.existing?.restOrigin`), else `http://192.168.` (final review fix). |
| `src/features/onboarding/screens/UpdateScreen.tsx`, `copy.ts` (`COPY.updateFloor`, `tooOldNative`, `tooOldDocker`, `updateVersionText`), `flow.ts` (`serverStep`'s floor) | `77b8a83` | `src/app/(onboarding)/update.tsx`, `src/features/onboarding/copy.ts` (`UPDATE_COPY`, `updateVersionText`), `flow.ts` (`routeForDiscovery`) | Fix round 1 (ruling R9): a web server with no discovery below `MIN_SERVER_VERSION` (or naming no version) routes to `/update` with the phone's floor sentence, version line and native/Docker steps; no Back-only button: Check again (first focus) and Change server. At or above the floor it stays `/device-off` (missing). |
| `src/features/onboarding/devicePoll.ts`, `devicePoll.test.ts` | `77b8a83` | `src/features/onboarding/devicePoll.ts`, `devicePoll.test.ts` | Copied unchanged (the poll loop: interval, slow_down, 429 doubling, expiry, abort). |
| `src/features/onboarding/components/DeviceCodePanel.tsx`, `screens/DeviceScreen.tsx`, `copy.ts` (`DEVICE_COPY`, `expiresInText`, `startErrorText`, `pollFailedText`, `scopesMissingText`) | `77b8a83` | `src/features/onboarding/DeviceCodeTv.tsx`, `src/app/(onboarding)/device.tsx`, `src/features/onboarding/copy.ts` | Behaviour and wording only; built new with the TV kit: code left, QR right, buttons bottom right, no "open approval page" button, the TV's fixed scopes (no scopes argument to `start`), the remote's Back ends the poll, no broker check or live-feed step (a later task), save then replace to `/(app)`. |
| `src/features/onboarding/flow.ts` (`saveOnboarding`) | `77b8a83` | `src/features/onboarding/saveSignIn.ts` | Trimmed: the profile, then `kit.save`; no capability store, feed mode test or http warning. |
| `src/core/services/deps.ts` (`defaultDeviceKit`) | `77b8a83` | `src/core/services/deps.ts` | Only the device kit is built (no app deps, lock, chart sync files or expo-crypto: `core/config/uuid.ts` makes the profile id). |
