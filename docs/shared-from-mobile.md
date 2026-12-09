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
| `src/core/realtime/protocol.ts` | `77b8a83` | `src/core/realtime/protocol.ts` | Milestone 2, task 4: the order stream's subscribe builder (`subscribeOrdersMsg`), its ack's parse case and the `orders_ack` inbound kind are removed (the TV never asks for the order stream; `scripts/no-orders.test.mjs` scans this folder). An `order_update` frame still parses, and the feed drops it. Milestone 3, task 6b (`5e2f0ff`): `depthRestToPatch` drops totals of 0 on both sides (some brokers answer a REST depth read with all zeros after the close), as it drops a 0 price; one side at 0 stays (a stock locked at a circuit); the phone needs the same change. Milestone 3 final review: `depthRestToPatch` and `multiquoteToPatch` take `{ closed }`; closed, a 0 total, volume or OI is dropped field by field (the phone needs the same change). |
| `src/core/realtime/protocol.test.ts` | `77b8a83` | `src/core/realtime/protocol.test.ts` | Milestone 2, task 4: the order subscribe's builder and ack cases left with that code. Milestone 3, task 6b: new case for the all-zero depth reply. Milestone 3 final review (`08ffe70`): new case for `{ closed }` (see that section). |
| `src/core/realtime/types.ts` | `77b8a83` | `src/core/realtime/types.ts` | Unchanged. |
| `src/core/chartsync/contract.ts` | `77b8a83` | `src/core/chartsync/contract.ts` | Milestone 1 kept constants and state types only. Milestone 2, task 3 made it the TV's whole contract (see that section). |
| `src/core/chartsync/contract.test.tsx` | `77b8a83` | `src/core/chartsync/contract.test.tsx` | Milestone 1 left out the cases that need `src/dom` and the React seams. Milestone 2, task 3 brought them back for the TV's contract (see that section). |
| `test/helpers/memoryKV.ts` | `77b8a83` | `test/helpers/memoryKV.ts` | Unchanged. |
| `test/helpers/fakeFetch.ts` | `77b8a83` | `test/helpers/fakeFetch.ts` | Unchanged. |
| `test/helpers/fakeDeviceAuth.ts` | `77b8a83` | `test/helpers/fakeDeviceAuth.ts` | Unchanged since milestone 2, task 2, which put `fixedSocketAuth` and its `~/core/realtime/wsClient` type import back (milestone 1 had left them out until `wsClient` was copied). |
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
| `.dependency-cruiser.cjs` | `77b8a83` | `.dependency-cruiser.cjs` | The rules `core-no-features`, `no-cross-feature`, `no-unresolvable`, `no-circular`, (task 3) `core-logic-pure` and (milestone 2, task 2) `dom-protocol-no-runtime-imports`, word for word, and `market-no-features` with "trading" read as "market" in its comment; the other DOM, frontend and chart-library rules come with those folders. |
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
`TvTextField.tsx`, and from milestone 2 task 8 `TvButton.tsx` and `nativeTag.ts`) are new, not copied. So is
`plugins/withKeyDownEvents.js` with `keyDownEvents.js` (the remote's key downs; the phone has no remote).

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/ui/tokens.ts` | `77b8a83` | `src/ui/tokens.ts` | Kept `light`, `dark` and `trade`; the `analyzer` and `status` groups are removed. Added `spacing` (48/27 dp safe area), `type` (10-foot sizes) and `focus` (3 dp ring, scale 1.05 over 150 ms). |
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
| `src/features/onboarding/copy.ts` | `77b8a83` | `src/features/onboarding/copy.ts` | Server, URL-error, device-off (`deviceOffVariant`, `deviceOffText`, `deviceOffAdmin`) and Desktop-not-yet copy only. "phone" is "TV", "tap" is "select", "OpenAlgo Mobile" is "OpenAlgo TV"; no browser button (new `deviceOffPageLine` names the page's address); the scopes sentence names Market data only; new `COPY.hint`, `NOT_READY_COPY` (and `COPY.prefill`, `http://192.168.`, until the M70B check of 9 Dec 2026). |
| `src/features/onboarding/copy.test.ts` | `77b8a83` | `src/features/onboarding/copy.test.ts` | Written for the TV's copy (Admin and Device sign-in, `/admin` for Desktop, no phone wording). |
| `src/features/onboarding/context.tsx` | `77b8a83` | `src/features/onboarding/context.tsx` | Draft holds the server step's answer only (no saved profile, signed-out notice or sign-in yet). |
| `src/features/onboarding/useServerSubmit.ts` | `77b8a83` | `src/features/onboarding/useServerSubmit.ts` | The TV's five routes (`/device`, `/device-off`, `/desktop-not-yet`, `/not-ready`, `/update`), one error line, the same stale-answer guard; no http warning or iOS. |
| `src/features/onboarding/screens/{ServerScreen,DeviceOffScreen,DesktopNotYetScreen}.tsx`, `components/UrlField.tsx`, `screens/screens.test.tsx` | `77b8a83` | `src/app/(onboarding)/{server,device-off,desktop-not-yet,not-ready}.tsx`, `src/features/onboarding/screens.test.tsx` | Behaviour and wording only; built new with the TV kit (not copied). The server field is pre-filled with the last profile's address, which sign-out keeps (the phone's `draft.existing?.restOrigin`), else empty (final review fix; `http://192.168.` until the M70B check of 9 Dec 2026, where it stood in the way of a public https address). |
| `src/features/onboarding/screens/UpdateScreen.tsx`, `copy.ts` (`COPY.updateFloor`, `tooOldNative`, `tooOldDocker`, `updateVersionText`), `flow.ts` (`serverStep`'s floor) | `77b8a83` | `src/app/(onboarding)/update.tsx`, `src/features/onboarding/copy.ts` (`UPDATE_COPY`, `updateVersionText`), `flow.ts` (`routeForDiscovery`) | Fix round 1 (ruling R9): a web server with no discovery below `MIN_SERVER_VERSION` (or naming no version) routes to `/update` with the phone's floor sentence, version line and native/Docker steps; no Back-only button: Check again (first focus) and Change server. At or above the floor it stays `/device-off` (missing). |
| `src/features/onboarding/devicePoll.ts`, `devicePoll.test.ts` | `77b8a83` | `src/features/onboarding/devicePoll.ts`, `devicePoll.test.ts` | Copied unchanged (the poll loop: interval, slow_down, 429 doubling, expiry, abort). |
| `src/features/onboarding/components/DeviceCodePanel.tsx`, `screens/DeviceScreen.tsx`, `copy.ts` (`DEVICE_COPY`, `expiresInText`, `startErrorText`, `pollFailedText`, `scopesMissingText`) | `77b8a83` | `src/features/onboarding/DeviceCodeTv.tsx`, `src/app/(onboarding)/device.tsx`, `src/features/onboarding/copy.ts` | Behaviour and wording only; built new with the TV kit: code left, QR right, buttons bottom right, no "open approval page" button, the TV's fixed scopes (no scopes argument to `start`), the remote's Back ends the poll, no broker check or live-feed step (a later task), save then replace to `/(app)`. |
| `src/features/onboarding/flow.ts` (`saveOnboarding`) | `77b8a83` | `src/features/onboarding/saveSignIn.ts` | Trimmed: the profile, then `kit.save`; no capability store, feed mode test or http warning. |
| `src/core/services/deps.ts` (`defaultDeviceKit`) | `77b8a83` | `src/core/services/deps.ts` | Only the device kit is built (no app deps, lock, chart sync files or expo-crypto: `core/config/uuid.ts` makes the profile id). |

## Live data, the bridge contract and the signed-in services (milestone 2, task 2)

The phone's live feed with its polling fallback, the chart's calendar and interval reads, the bridge protocol the chart
page and native share, and a services container trimmed to what a charting TV runs. The TV never asks for the order
stream and holds no `read:account`.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/realtime/subscriptions.ts` | `77b8a83` | `src/core/realtime/subscriptions.ts` | Unchanged. |
| `src/core/realtime/subscriptions.test.ts` | `77b8a83` | `src/core/realtime/subscriptions.test.ts` | Unchanged. |
| `src/core/realtime/tickStore.ts` | `77b8a83` | `src/core/realtime/tickStore.ts` | Unchanged. |
| `src/core/realtime/tickStore.test.ts` | `77b8a83` | `src/core/realtime/tickStore.test.ts` | Unchanged. |
| `src/core/realtime/polling.ts` | `77b8a83` | `src/core/realtime/polling.ts` | Milestone 3 final review: the quotes and depth polls tell `multiquoteToPatch` and `depthRestToPatch` whether the symbol's market is closed (`closed`), so a 0 total, volume or OI after the close never replaces the day's value. The phone needs the same change. |
| `src/core/realtime/polling.test.ts` | `77b8a83` | `src/core/realtime/polling.test.ts` | Milestone 3 final review (`08ffe70`): new case for the polls after the close (see that section). |
| `src/core/realtime/marketHours.ts` | `77b8a83` | `src/core/realtime/marketHours.ts` | Unchanged. |
| `src/core/realtime/marketHours.test.ts` | `77b8a83` | `src/core/realtime/marketHours.test.ts` | Unchanged. |
| `src/core/realtime/staleness.ts` | `77b8a83` | `src/core/realtime/staleness.ts` | Unchanged. |
| `src/core/realtime/staleness.test.ts` | `77b8a83` | `src/core/realtime/staleness.test.ts` | Unchanged. |
| `src/core/realtime/useScreenActive.ts` | `77b8a83` | `src/core/realtime/useScreenActive.ts` | Unchanged. |
| `src/core/realtime/wsClient.ts` | `77b8a83` | `src/core/realtime/wsClient.ts` | (Task 4: the dropped `orders_ack` case went with that inbound kind.) `caps` is `Pick<WsCapsStore, 'ws' \| 'setWs'>` from `./wsCaps` (the phone's `CapabilityStore`). No order stream: the order subscribe after `auth_ok`, the `orders_ack` and `order_update` handling (both frames are now dropped), the order-update dedupe and the `onOrderUpdate` dependency are removed; a `NOT_PERMITTED` always leaves the refused symbols to polling (the phone's `account` branch turned the order stream off); an `INVALID_ACTION` only turns ping off. `onResync`'s comment no longer names the books. |
| `src/core/realtime/wsClient.test.ts` | `77b8a83` | `src/core/realtime/wsClient.test.ts` | Test changed: the setup uses `createWsCaps()` (with `close1012` off, as the phone's fixture starts) and passes no `onOrderUpdate`; the B3 `auth_ok` case expects no order subscribe; the phone's order-ack case is "the feed never asks for orders, on every connection"; the order-update dedupe case is "an `order_update` frame is dropped"; the `INVALID_ACTION` case names another action than the order subscribe. |
| `src/core/realtime/wsClient.device.test.ts` | `77b8a83` | `src/core/realtime/wsClient.device.test.ts` | Test changed: the setup uses `createWsCaps()` with ping off and passes no `onOrderUpdate`; the `auth_ok` fixture's scopes are the TV's; the phone's "NOT_PERMITTED on the order subscribe" case is "no order stream is asked for; a NOT_PERMITTED subscribe leaves its symbols to polling". |
| `src/market/instruments/exchanges.ts` | `77b8a83` | `src/market/instruments/exchanges.ts` | Trimmed to `QUOTE_ONLY`, `isQuoteOnly`, `exchangeLabel`, `ALL_EXCHANGES` and `searchExchanges`: `DERIVATIVE_EXCHANGES`, `usesLots`, `productOptionsFor`, `defaultProduct` and the `../types` import are removed (the lot and product rules belong to orders). |
| `src/market/instruments/exchanges.test.ts` | `77b8a83` | `src/market/instruments/exchanges.test.ts` | Test changed: the products and lots cases left with the code they tested. |
| `src/market/chart/calendar.ts` | `77b8a83` | `src/market/chart/calendar.ts` | Unchanged. |
| `src/market/chart/calendar.test.ts` | `77b8a83` | `src/market/chart/calendar.test.ts` | Unchanged. |
| `src/market/chart/intervals.ts` | `77b8a83` | `src/market/chart/intervals.ts` | Unchanged. |
| `src/market/chart/intervals.test.ts` | `77b8a83` | `src/market/chart/intervals.test.ts` | Unchanged. |
| `src/market/chart/schemas.ts` | `77b8a83` | `src/market/chart/schemas.ts` | `optValue` and `lenientRows` are defined here, word for word from the phone's `src/market/books/schemas.ts` (not copied: the books are trading screens); `optNum` is imported for them. |
| `src/market/chart/schemas.test.ts` | `77b8a83` | `src/market/chart/schemas.test.ts` | Unchanged. |
| `src/market/chart/queries.ts` | `77b8a83` | `src/market/chart/sources.ts` | Rewritten without TanStack Query: `createChartSources(api).get(now, polling)` reads `intervals` and the calendars once per IST day, and after a failure keeps the fallback list or the default calendars for 5 minutes (the phone's staleTime for them). |
| `src/dom/bridge/protocol.ts` | `77b8a83` | `src/dom/bridge/protocol.ts` | The TV's contract. Kept: `JSONValue`, `BRIDGE_VERSION`, `NATIVE_KEY`, `DOM_ORIGIN`, `DOM_WS_URL`, `Inst`, `DROPPED_REASONS` (with `DroppedReason`), `DroppedStudy`, `CUSTOM_JS_PROBES` (with `CustomJsProbe`), `DomRequest`, `DomAbort`, `DomSocketMsg`, `DomReply`, `NativeToDom`, `CalendarSpecJson`, `CHART_NATIVE_PATHS`, `ChartModuleRef`, `ChartScriptRef`, `ChartSetupInit`, `DomHandle`, `DomEntryProps`, `isNativeToDomBatch`, unchanged. Removed: `ChartIntent`, `ChartReady`, `DomStorageMsg`, `DomIntentMsg`, `ChartMeta`, `ChartInit`, `ChartOrder`, `ChartPosition`, `CHART_TOPICS`, `ChartDomProps` and every tool-page type (`TOOL_PAGE_IDS`, `TOOL_TOPICS`, `ToolInit`, `ToolReady`, `SAVE_MIMES`, intents and the rest). New: `GRID_TOPICS`, `GridDomProps`, `PaneDrawings`, `GridInit`, `GridCommand`, `PaneStudy`, `PaneInfo`, `CellRect`, `Catalog`, `PaneDropped`, `GridReady`, `MAX_SNAPSHOT_CHARS`; `DomEvent` is the grid's (`loaded`, `ready`, `pane`, `active`, `layout`, `snapshot`, `error` with an optional `pane`, `link`) and `DomToNative` has no storage or intent kind. |
| `src/dom/bridge/protocol.test.ts` | `77b8a83` | `src/dom/bridge/protocol.test.ts` | Test changed: the phone's guard cases without `NativeToDomBatchSchema` (`schemas.ts` comes with the gateway, task 5); the tool-page and broker-caps cases left with that code; new cases for `GRID_TOPICS`, a `grid.command` batch, a `storage` item refused, and (type checks) no storage or intent message. |
| `src/dom/gateway/domStorage.ts` (`utf8Length`) | `77b8a83` | `src/core/http/utf8.ts` | `utf8Length` alone, unchanged, so chart sync and the gateway's chart routes need no page storage. |
| `src/core/services/services.tsx` | `77b8a83` | `src/core/services/services.tsx` | Trimmed `createServices(profile, deps)`: no app lock (the cold start unlocks the session; no stored tokens calls `deps.onSignedOut`), no capability store (request fields kept in memory; the feed's caps are `createWsCaps()`), no query client, books, order events, auth control, server clock, chart sync and minute-by-minute broker recheck (both back in task 3), re-probe, `learnBroker`, `useSession`/`bootSession`/`forgetStoredSignIn` or shell banners. `onBrokerError`, `on1012` and `onSilence` ask `check` (ping); `onResync` does nothing (no books); `isOnline` is always true; `serverReachable` uses the REST evidence as on the phone. Discovery read by the session updates the profile's endpoints and product. The session's sign-out also stops the polls, and `deps.onSignedOut` replaces the phone's `useSession` onboarding switch (once, never after disposal). `Lifecycle` is `coldStart()` and `appState(next)` (no `retryAfterBan`, `forgetSignIn`, `retrySignIn` or `cancelSignOut`: a ban lasts until the app opens again; task 3's `signOut.stay()` is the TV's `cancelSignOut`). New: `PlatformDeps`, `PlatformProvider` and `usePlatformDeps`, so the app group takes its platform from the root layout. Milestone 2, task 8: `Services.storage`, the profile's own `ProfileStorage` (the one chart sync already used), for what the TV keeps per profile (the chart tools' grid lines). |
| `src/core/services/deps.ts` (`defaultDeps`) | `77b8a83` | `src/core/services/deps.ts` (`defaultAppDeps`) | `fetch`, `WebSocket`, the secure store, AsyncStorage, the clock and `allowDevHosts` (no lock or `uuid`); the device kit and the account deps are built from it. Task 3 added the phone's `chartSync` platform (`expoChartSyncFiles`, React Native's XMLHttpRequest, `os: 'android'`, never `Platform.OS`) and `monotonicNow` (`performance.now()`, the phone's `lock.monotonicNow`). |
| `src/app/(app)/_layout.tsx` (`useActiveServices`, `Lifecycle`) | `77b8a83` | `src/app/(app)/_layout.tsx` | One container per signed-in profile from `usePlatformDeps()`, inside the M1 `SignedInProvider`: `coldStart()` once, every AppState change to `appState`, disposed on unmount, `onSignedOut` replaces to `/server`. No lock overlay, splash, start-failed screen, query client or trading providers. |

Written for the TV (not a copy): `src/core/realtime/wsCaps.ts` and `wsCaps.test.ts` (the feed's caps with `orderStream`
always false), `src/core/http/utf8.test.ts`, `src/market/chart/sources.test.ts`, `src/core/services/services.test.ts`,
the `PlatformProvider` in `src/app/_layout.tsx`, and in the tests: the seed's `ping` route, live-feed address and
`platform` (`test/helpers/signedIn.ts`), the app group's services cases (`test/appRoutes.test.tsx`), and the sign-in
cycle's platform and final unmount (`test/signInCycle.test.tsx`).

## Chart sync for the grid (milestone 2, task 3)

The phone's chart sync, adapted to the TV's grid (TV design 7, the plan's decision 4): the web's setup is fetched with
the device token on every app open and projected onto the grid in memory, capped at `TV_MAX_PANES` (1 until task 7;
4 since, provisionally until the TV measures it). The grid page saves nothing, so there is no chart-storage reset,
storage gate, copy from before sync or drawing budget; custom JavaScript is never on.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/chartsync/schemas.ts` | `77b8a83` | `src/core/chartsync/schemas.ts` | Unchanged. |
| `src/core/chartsync/schemas.test.ts` | `77b8a83` | `src/core/chartsync/schemas.test.ts` | Unchanged. |
| `src/core/chartsync/files.ts` | `77b8a83` | `src/core/chartsync/files.ts` | Unchanged. |
| `src/core/chartsync/memoryFiles.ts` | `77b8a83` | `src/core/chartsync/memoryFiles.ts` | Unchanged until 10 Dec 2026, when it began to export its key as `fileKey`, for the web's `storedFiles.ts` (below). The phone needs no change. |
| `src/core/chartsync/bindings.ts` | `77b8a83` | `src/core/chartsync/bindings.ts` | Unchanged. |
| `src/core/chartsync/libraryVersions.ts` | `77b8a83` | `src/core/chartsync/libraryVersions.ts` | Unchanged. |
| `src/core/chartsync/libraryVersions.test.ts` | `77b8a83` | `src/core/chartsync/libraryVersions.test.ts` | Unchanged. It reads the installed `openalgo-charts`, so this task installs `openalgo-charts` `2.7.5` (Global Constraints; task 4 was to add it). |
| `src/core/chartsync/testFiles.ts` | `77b8a83` | `src/core/chartsync/testFiles.ts` | Unchanged. |
| `src/core/chartsync/modules.ts` | `77b8a83` | `src/core/chartsync/modules.ts` | `utf8Length` from `~/core/http/utf8` (the phone's `~/dom/gateway/domStorage`). |
| `src/core/chartsync/modules.test.ts` | `77b8a83` | `src/core/chartsync/modules.test.ts` | Unchanged. |
| `src/core/chartsync/store.ts` | `77b8a83` | `src/core/chartsync/store.ts` | No copy from before sync: `writeBeforeSync`, `readBeforeSync`, the record's `beforeSyncTaken` and `forget`'s `keepBeforeSync` removed; a server move deletes both folders whole. |
| `src/core/chartsync/store.test.ts` | `77b8a83` | `src/core/chartsync/store.test.ts` | Test changed: the before-sync cases left with that code; the server-move case expects no file left. |
| `src/core/chartsync/contract.ts` | `77b8a83` | `src/core/chartsync/contract.ts` | The TV's whole contract. Kept: the envelope, fetch, open and module constants, `ModuleKind`, `ChartSyncStatus`, `SkippedModule`, `ChartSyncState`, `ChartSyncContext`, `useChartSync`, `useChartSyncState`. `ChartSyncReport` gains `panesOnWeb` and `panesShown`. `ChartSync` is the grid's: `prepareGrid()`, `markTvChange()` and `syncNow()` replace `prepareChart(inst)`, `storageHandler` and `beforeSync`. New: `TV_MAX_PANES`, `GridProjection`, `GridPrepared`. Removed: `ChartRecordsCopy`, `CUSTOM_JS_PLATFORMS` and the `PROJECTION_MAX_*` storage budget. Comments say TV. |
| `src/core/chartsync/contract.test.tsx` | `77b8a83` | `src/core/chartsync/contract.test.tsx` | Test changed: the fake `ChartSync` is the grid's; the report has the pane counts; the `MAX_VALUE`, projection budget and custom JavaScript switch assertions left with those constants; new: `TV_MAX_PANES` is 1 (4 since task 7), `LONG_BACKGROUND_MS` is 120 s. |
| `src/core/chartsync/controller.ts` | `77b8a83` | `src/core/chartsync/controller.ts` | The apply bumps the epoch, saves `applied` and keeps `projectGrid(copy, TV_MAX_PANES)` in memory (no chart-storage reset, storage gate, settings marker, rail or before-sync copy). `prepareChart(inst)` is `prepareGrid()`: the applied projection while `synced`, `changed` or `empty` (revision 0's, with no workspace), else null; its setup has `settings: null` (the settings are per pane, in the grid), `customJs: false` and no indicator; in a run that has not applied yet (a start that cannot talk) it applies the copy on the TV. A late answer after a cold or long open is applied unless a mounted grid shows the TV's changes (`markTvChange`), then it waits as `changed` (the phone holds it whenever a chart is mounted). New `syncNow()` (a long open, resolved when it ends). No indicator module is fetched, kept or served (`readModule('indicator', …)` is always null). `admit`, `storageHandler`, `beforeSync` and `forget`'s option removed. `AppStateName` is declared here (the phone's comes from `core/credentials/lock.ts`). |
| `src/core/chartsync/controller.test.ts` | `77b8a83` | `src/core/chartsync/controller.test.ts` | Test changed: the TV's grant (`read:market read:charts`); phone-side changes are `markTvChange()`; the storage, before-sync, settings-marker, rail and drawing-budget cases left with that code; a status that holds an applied setup (no_scope, update_app, off) answers null. New: a cold open answers its projection; the late answer after a cold start, applied and held (Review Focus 4); Sync now; started again without talking yet; `readModule('indicator', …)` always null. |
| `src/core/chartsync/project.ts` (`instrumentKey`, `widgetInstrumentKey`) | `77b8a83` | `src/core/chartsync/projectGrid.ts` | The two key functions, unchanged; the rest of `projectGrid.ts` is new (the single-widget projection is not copied). |
| `src/core/chartsync/project.test.ts` (the key case) | `77b8a83` | `src/core/chartsync/projectGrid.test.ts` | The key case, unchanged; the other cases are new. |
| `test/fixtures/chartSync/README.md` | `77b8a83` | `test/fixtures/chartSync/README.md` | A paragraph for the TV's `state-reply-grid8.json` added. |
| `test/fixtures/chartSync/state-reply.json` | `77b8a83` | `test/fixtures/chartSync/state-reply.json` | Unchanged. |
| `test/fixtures/chartSync/modules/rsi_div.oscript` | `77b8a83` | `test/fixtures/chartSync/modules/rsi_div.oscript` | Unchanged. |
| `test/fixtures/chartSync/modules/vwap_bands.js` | `77b8a83` | `test/fixtures/chartSync/modules/vwap_bands.js` | Unchanged. |
| `src/core/services/services.tsx` (chart sync, `BROKER_RECHECK_MS`, `quiet`, `resume`, `AuthControl.revoke`) | `77b8a83` | `src/core/services/services.tsx` | Chart sync as on the phone: `chartSync.open('cold')` first in `coldStart`, `poke()` after the unlock and on every connection change, `appState` passed on, disposed with the group; `canSend` is unlocked, talking and not signing out; `monotonicNow` falls back to the wall clock. `ServicesProvider` also provides `ChartSyncContext`. The minute broker check is back (ruling M2-R6), asking `ping`, and also stopped while the app signs itself out. The phone's `AuthControl.revoke` and `Lifecycle.cancelSignOut` are `signOut.revokeAtServer()` (with M1's `'no_token'`) and `signOut.stay()` (ruling M2-R5); while the session is leaving, `appState` and the connection listener start nothing again. |

Written for the TV (not a copy): `src/core/chartsync/projectGrid.ts` and its tests (the grid projection, `capLayout`),
`test/fixtures/chartSync/state-reply-grid8.json` (the shared example widened to a 2x4 layout), the chart sync and minute
broker check cases of `src/core/services/services.test.ts`, and, for ruling M2-R5,
`src/features/account/signOut.ts` through the services' session with chart sync's files deleted, `signOut.test.ts`,
Settings' sign-out (`src/app/(app)/settings.tsx`), and the app-group Settings and live-feed sign-out cases in
`test/appRoutes.test.tsx`.

Not copied, on purpose: `src/core/chartsync/project.ts` beyond its two key functions (the phone's single-widget
projection and drawing budget) and `controller.customjs.test.ts` (custom JavaScript is never on the TV).

## The grid page (milestone 2, task 4)

The phone's chart page parts (an Expo DOM page with openalgo-charts' widget over the typed bridge, its feeds, the chart
sync checks and OpenScript), adapted to one page that runs `createChartGrid` with up to `TV_MAX_PANES` cells in one
WebView (TV design 6.1). The page holds no token, no server address and no socket, saves nothing (no `persist`, no
storage or intent message), runs no custom JavaScript indicator and places nothing.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/dom/web/client.ts` | `77b8a83` | `src/dom/web/client.ts` | Unchanged. |
| `src/dom/web/csp.ts` | `77b8a83` | `src/dom/web/csp.ts` | `DOM_CSP_CHART` and `DOM_CSP_CHART_DEV` removed: the TV's one page runs under `DOM_CSP` (no `blob:` script, no worker). Comments say one prelude. |
| `src/dom/web/env.ts` | `77b8a83` | `src/dom/web/env.ts` | Unchanged. |
| `src/dom/web/fetch.ts` | `77b8a83` | `src/dom/web/fetch.ts` | Unchanged. |
| `src/dom/web/socket.ts` | `77b8a83` | `src/dom/web/socket.ts` | Unchanged. |
| `src/dom/web/links.ts` | `77b8a83` | `src/dom/web/links.ts` | Unchanged (native refuses every `link` the page sends, task 5). |
| `src/dom/web/memoryStorage.ts` | `77b8a83` | `src/dom/web/memoryStorage.ts` | Comment only: no `safeLocalStorage` (no chart journal on the TV). |
| `src/dom/web/prelude.ts` | `77b8a83` | `src/dom/web/prelude.ts` | Comment only: the TV's one page imports it (no `preludeChart.ts`). |
| `src/dom/web/web.test.ts` | `77b8a83` | `src/dom/web/web.test.ts` | Test changed: the env, csp (release, dev, WebRTC, prelude, probe), links, client, fetch and socket cases; the chart-policy, chart-prelude and storage cases left with that code; the client case's topics are `GRID_TOPICS`; the entry case expects one entry, `dom/chart/GridDom.tsx`, importing `prelude`; the release policy case also checks `worker-src 'none'` and no `DOM_CSP_CHART`. |
| `src/dom/web/memoryStorage.test.ts` | `77b8a83` | `src/dom/web/memoryStorage.test.ts` | Test changed: the `safeLocalStorage` assertion left with `storage.ts`. |
| `src/dom/chart/feeds.ts` | `77b8a83` | `src/dom/chart/feeds.ts` | Unchanged. |
| `src/dom/chart/eagerChunks.ts` | `77b8a83` | `src/dom/chart/eagerChunks.ts` | Unchanged. |
| `src/dom/chart/tiers.ts` | `77b8a83` | `src/dom/chart/tiers.ts` | Unchanged. |
| `src/dom/chart/theme.ts` | `77b8a83` | `src/dom/chart/theme.ts` | `chartTheme` only: `keepAppPalette` removed (the TV's cells have no Theme control). |
| `src/dom/chart/calendars.ts` | `77b8a83` | `src/dom/chart/calendars.ts` | Unchanged. |
| `src/dom/chart/intervals.ts` | `77b8a83` | `src/dom/chart/intervals.ts` | Unchanged. |
| `src/dom/chart/marker.ts` | `77b8a83` | `src/dom/chart/marker.ts` | Unchanged (`DOM_BUNDLE = 'oa-dom:chart'`). |
| `src/dom/chart/nativeFile.ts` | `77b8a83` | `src/dom/chart/nativeFile.ts` | Unchanged. |
| `src/dom/chart/nativeFile.test.ts` | `77b8a83` | `src/dom/chart/nativeFile.test.ts` | Unchanged. |
| `src/dom/chart/openscript.ts` | `77b8a83` | `src/dom/chart/openscript.ts` | Unchanged. |
| `src/dom/chart/openscript.test.ts` | `77b8a83` | `src/dom/chart/openscript.test.ts` | Unchanged. |
| `src/dom/chart/testCanvas.ts` | `77b8a83` | `src/dom/chart/testCanvas.ts` | Unchanged. |
| `src/dom/chart/runtime.ts` | `77b8a83` | `src/dom/chart/runtime.ts` | `RUNTIME_FILES = { openscript }`: no indicator worker file or its global. |
| `src/dom/chart/runtime.test.ts` | `77b8a83` | `src/dom/chart/runtime.test.ts` | Test changed: the one file is OpenScript's; the worker cases left with it; the "sets no global" case runs on a fresh module. |
| `src/dom/chart/charts.smoke.test.ts` | `77b8a83` | `src/dom/chart/charts.smoke.test.ts` | Unchanged. |
| `src/dom/chart/chart.test.ts` | `77b8a83` | `src/dom/chart/chart.test.ts` | Its registries and tiers, intervals, theme (BUY green and SELL red in both schemes), feeds and calendars sections; the widget options, Theme control, `ChartDom` and chart sync sections left with that code (the grid page's are `grid.test.ts`). |
| `src/dom/chart/testSync.ts` | `77b8a83` | `src/dom/chart/testSync.ts` | No custom indicator worker or module; `fixtureSetup` is `prepareGrid`'s (`settings: null`, custom JavaScript off, no indicator). New: `fixtureProjection` (the shared example's grid by the projection's rules; the contract test holds it to `projectGrid`), `fixtureGridInit`, `NSE`, `INTERVALS`. Removed: the widget-storage helpers (`fixtureState`, `fixtureInfyDrawings`, `fixtureStore`, `storageAnswer`). |
| `src/dom/chart/setup.ts` | `77b8a83` | `src/dom/chart/setup.ts` | Per pane, for the grid: `filterWorkspace(ws, setup, reg, intervals)` (the phone's `filterState` checks pane by pane, with `whyNot`'s order; an unknown interval is the default, comparisons go, `widget.theme` goes, and a link group whose panes disagree on a linked channel has it off), `applyWithRetry(grid, ws, custom)` (the phone's `restoreWithRetry` on `applyWorkspace`, reading `<paneId>: <reason>`, else the pane's whole study list), `applyPaneSettings(grid, settings)` (field by field, every apply). `Registration` has no `modules` and `whyNot` drops every custom id as `custom_js_off`. Removed: the journal, the state taken out of storage, the settings marker and `startSetup` (the page saves nothing). |
| `src/dom/chart/setup.test.ts` | `77b8a83` | `src/dom/chart/setup.test.ts` | Rewritten for the grid: the filter, the retry and the settings as pure cases and on a real grid; the journal, storage and marker cases left with that code. |
| `scripts/lib/pins.mjs` | `77b8a83` | `scripts/lib/pins.mjs` | Unchanged. |
| `scripts/lib/lazy-imports.mjs` | `77b8a83` | `scripts/lib/lazy-imports.mjs` | Unchanged. |
| `scripts/pins.test.mjs` | `77b8a83` | `scripts/pins.test.mjs` | Unchanged. |
| `scripts/eager-chunks.test.mjs` | `77b8a83` | `scripts/eager-chunks.test.mjs` | One eager list, the chart page's (no Strategy Builder copy). |
| `scripts/boundaries.test.mjs` | `77b8a83` | `scripts/boundaries.test.mjs` | The TV's rules: no tool, routes or frontend cases, no `features-dom-bridge-only` yet (task 5); new cases for the gateway off limits to the page, and for `core-no-features`, `market-no-features`, `no-cross-feature` and `no-unresolvable`. |
| `test/fixtures/boundaries/` (the files the TV's rules use) | `77b8a83` | `test/fixtures/boundaries/` | `dom/chart/ChartDom.tsx` is `GridDom.tsx`; `dom/tools/pure.ts` is `dom/web/pure.ts`; new `dom/chart/uses-gateway.ts`; the tool, routes and frontend fixtures are not copied. |
| `.dependency-cruiser.cjs` (the DOM rules) | `77b8a83` | `.dependency-cruiser.cjs` | `dom-content-no-secrets`, `-reachable`, `-allowlist`, `-no-native-packages`, `ui-tokens-no-runtime-imports`, `dom-entries-only`, `dom-no-dynamic-import` and `chart-libraries-in-dom-pages`, with `DOM_CONTENT = src/dom/(chart\|web)/` and the frontend paths left out. |
| `jest.config.js` (the `dom` project) | `77b8a83` | `jest.config.js` | Two projects: `native` (jest-expo, ignoring `src/dom/(web\|chart)/` and `test/contract/`) and `dom` (jsdom, the web caller, `openalgo-charts`, `openalgo-script` and `expo/build/dom` compiled), matching `src/dom/{web,chart}/**` and `test/contract/**`. |
| `public/chart-runtime/openscript-0.9.0.js` | `77b8a83` | `public/chart-runtime/openscript-0.9.0.js` | Unchanged (707,461 bytes, sha256 `68e25d56...`). The page's tests load it as the WebView does. Since task 6 the TV's `scripts/gen-chart-runtime.mjs` builds these bytes exactly and its `--check` runs in CI; `scripts/gen-chart-runtime.test.mjs` also holds it to the phone's size and hash, and biome off it. |

Written for the TV (not a copy): `src/dom/chart/GridDom.tsx` (the phone's `ChartDom.tsx` lifecycle, without its trading,
storage, alerts and footer styles), `grid.ts` (`openGridPage`), `gridOptions.ts` (the phone's `widgetOptions` for a
grid: `maxBars` 10,000, every widget control off, no `persist`), `paneFeeds.ts`, `catalog.ts`, `commands.ts`,
`grid.test.ts`, `paneFeeds.test.ts`, `test/contract/projectGrid.contract.test.ts` and `scripts/no-orders.test.mjs`.
(`scripts/chart-runtime-file.test.mjs`, written here, was folded into `scripts/gen-chart-runtime.test.mjs` in task 6.)
`test/fixtures/chartSync/state-reply-grid8.json`'s `p0` is at 15m like the rest of its interval-linked group (the real
grid refused the first fixture, see its README).

Not copied, on purpose: `src/dom/chart/ChartDom.tsx`, `widgetOptions.ts`, `customModules.ts` and its test (custom
JavaScript is off on devices), `trading/`, `src/dom/web/storage.ts`, `preludeChart.ts`, `downloads.ts`, `network.ts`,
`request.ts`, `webgl.ts`, `websocket.ts`, `xhr.ts`, `tools.test.ts`, and the indicator worker's runtime file.

## The chart as the landing screen, fed over the bridge (milestone 2, task 5)

The phone's native side of a DOM page (the host, its outbox and schemas), the gateway that answers the page (its request
router, the chart's routes and the emulated socket) and the chart screen's page lifecycle, adapted to the TV's grid page
(TV design 5.3, 6): no storage, no intent, no order frame, no link ever opened. The chart replaces milestone 1's Home
placeholder as the signed-in landing screen (ruling M2-R2).

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/dom/bridge/outbox.ts` | `77b8a83` | `src/dom/bridge/outbox.ts` | Unchanged. |
| `src/dom/bridge/DomHost.tsx` | `77b8a83` | `src/dom/bridge/DomHost.tsx` | Every `link` the page sends is refused and logged (`refused link`, under the refusals' 10 s limit, never its address): nothing opens and the screen never hears of it. Removed: `Linking`, the toast, `LinkPolicy`, `LINK_OPEN_EVERY_MS`, `isHttpsLink`, and the `storage` and `intent` handlers and kinds. The WebView defaults are unchanged. |
| `src/dom/bridge/domHost.test.tsx` | `77b8a83` | `src/dom/bridge/domHost.test.tsx` | Test changed: a storage message and an intent are among the refused messages (named `message` in the log); the handler cases are request, socket and event; the handler-failure cases use a request; one link case (every link refused, an https one too, logged once per 10 s without its address, `openURL` never called) replaces the open, policy and rate cases; no `ToastHost`; pushes use `GRID_TOPICS.redraw` and `ready` is a `GridReady`. The outbox, re-render, props, WebView, killed-renderer, remount, constant-outbox and Activity cases are unchanged. |
| `src/dom/bridge/schemas.ts` | `77b8a83` | `src/dom/bridge/schemas.ts` | The TV's messages only: request, abort, socket and the grid's events (`loaded`, `ready` with a strict `GridReady`, `pane`, `active`, `layout`, `snapshot`, `error` with an optional `pane`, `link`). New bounds: `MAX_GRID_PANES` (8), `MAX_CATALOG_STUDIES` (512), `MAX_CHART_TYPES`, `MAX_PANE_MESSAGE` (200), `MAX_PANE_STUDIES`; a `snapshot` is a plain object of at most `MAX_SNAPSHOT_CHARS` characters of JSON, bounded by its text, not its depth. Removed: the storage, intent (`ChartIntentSchema`, `ToolIntentSchema`) and tool-page schemas and their constants (`TOOL_PUSH_TOPICS`, `OPEN_PATH`, `TOOL_SEARCH`, `MAX_KEY`, `MAX_VALUE`, `MAX_ORDERID`, `MAX_DIRECTIVE`, `MAX_ROUTE`, `MAX_PAGE_ERROR`, `MAX_OVERFLOW`). Unchanged: the path rule, the bounded request body, `NativeToDomBatchSchema`, `parseDomToNative`. |
| `src/dom/bridge/schemas.test.ts` | `77b8a83` | `src/dom/bridge/schemas.test.ts` | Test changed: the request, path, size-limit, native-batch and body-bound cases kept; the storage, intent and tool cases left with that code (storage and intent are refused); new cases for each grid event, `ready`'s bounds and strictness, the snapshot's size, `settingsRefused`, and `ready`'s optional `gridLines` (task 8). |
| `src/dom/gateway/requests.ts` | `77b8a83` | `src/dom/gateway/requests.ts` | Unchanged. |
| `src/dom/gateway/requests.test.ts` | `77b8a83` | `src/dom/gateway/requests.test.ts` | Test changed: the order route's path is built at run time (`ORDER_PATH`) and the sign-in kinds' `ApiError` names `history`, so `scripts/no-orders.test.mjs` finds no order word; every case is otherwise the phone's. |
| `src/dom/gateway/chartRoutes.ts` | `77b8a83` | `src/dom/gateway/chartRoutes.ts` | History, search, the OpenScript script route and the instrument route only: no module route (a `/native/chart-module/<hash>` request matches nothing and is a 403), so no `markCustomCode`; no `onHistory` (no order frames to filter); `NOT_ON_PHONE_COPY` is `NOT_ON_TV_COPY` ("This file is not on the TV."); `utf8Length` from `~/core/http/utf8`. |
| `src/dom/gateway/chartRoutes.test.ts` | `77b8a83` | `src/dom/gateway/chartRoutes.test.ts` | Test changed: history forwards only its five fields; search only its query; an unknown path is 403; the module route is refused and reads nothing; the script route serves a listed hash only; the instrument cases kept; new: the instrument facts reach the server with `Authorization: Bearer` and no key, through the real chart sync controller over a fake XMLHttpRequest. The order filter's case left with `onHistory`. |
| `src/dom/gateway/wsEmulation.ts` | `77b8a83` | `src/dom/gateway/wsEmulation.ts` | No order stream: `orderEvents`, `orderFilter`, the socket's `orders`, `orderFrame` and the order subscribe and unsubscribe actions are removed, so a page's order subscribe is an unknown action (`INVALID_ACTION`, as the server answers one) and nothing is forwarded. `MAX_TOOL_SYMBOLS` removed (no tool pages); `maxSymbols` and `onCapped` kept. |
| `src/dom/gateway/wsEmulation.test.ts` | `77b8a83` | `src/dom/gateway/wsEmulation.test.ts` | Test changed: no order bus; the order cases left with that code; the order actions are built at run time; new: a page order subscribe is not forwarded; the tool socket case uses a local cap of 120. |
| `src/features/chart/hooks/useChartGateway.ts` | `77b8a83` | `src/features/chart/useGridGateway.ts` | `useGridGateway({ outbox, active, polling, onEvent })`: no storage handler, intents, setup-write hint or order filter; the chart sync routes answer while chart sync's status gives a page a setup (`synced`, `changed`, `empty`); the emulation's calendars come from `createChartSources` (one reader per services container, `chartSourcesFor`), not TanStack Query. Task 6: once a new page has the outbox, an old page's late event or socket message is dropped (the phone needs the same). |
| `src/features/chart/screens/ChartScreen.tsx` | `77b8a83` | `src/features/chart/useGridPage.ts`, `src/features/chart/ChartScreen.tsx` | The page lifecycle for the grid: keyed `epoch:n`; sources (intervals and calendars, chart sync's `prepareGrid`) read as each page is made; `grid.init` once all are in or `SOURCE_WAIT_MS` after the load, each still out as its fallback; never an init for a stale epoch (a `prepareGrid` answer newer than the page); `grid.visible` and `grid.redraw` as the screen and app come and go; `GRID_READY_TIMEOUT_MS` (45 s; the phone's 20 s); a load error shows the page's message. Removed: the instrument, meta, books, intents, one-tap, setup sheet, badges and banners. The screen is the TV's: top bar, host, one pane overlay, Reload. Task 6: `reload()` clears the hidden-failure flag, so one epoch is never built twice (the phone needs the same). |
| `src/features/chart/hooks/useChartSetupNote.ts` (`SETUP_COPY`, `fetchedWhen`) | `77b8a83` | `src/features/chart/copy.ts` | The line's sentences in `CHART_COPY` and `syncLine(status)`; `changed` says "Select Sync now to see it" (task 9a: the line under the top bar has a Sync now button; no Reopen on the TV). Task 10: `statusLine(status)` (Settings' Chart setup row) and `droppedLine` (the phone's `DROPPED` and `SKIPPED` sheet sentences, "this phone" changed to "this TV"), and `SETUP_COPY.left` as `SETTINGS_COPY.leftOnWeb` in `src/features/account/copy.ts`. `TIMEOUT_COPY` and `GONE_COPY` are the phone's ChartScreen sentences. |
| `src/features/chart/entry.tsx` | `77b8a83` | `src/features/chart/entry.tsx` | Exports `GridDom`; no web-preview entry. |
| `src/features/chart/screen.test.tsx` | `77b8a83` | `src/features/chart/screen.test.tsx` | The harness only (the `DomHost` mock, `expo-router` focus mock, `load`, `event`, `sock`, `request`, `pushes`, `settle`, `gate`); the cases are the TV's: grid.init and its fallbacks, the top bar, the timeout and load error, the epoch, the screen in front, and Review Focus 5. The real services are the TV's, over `seedSignedIn`'s fake OpenAlgo. |
| `test/helpers/fakeChartSync.ts` | `77b8a83` | `test/helpers/fakeChartSync.ts` | The grid's contract: `prepareGrid` (answers or a gate), `markTvChange` (counted), `syncNow`; `fakePrepared(grid, epoch)`. No storage handler or before-sync copy. |
| `.dependency-cruiser.cjs` (`features-dom-bridge-only`) | `77b8a83` | `.dependency-cruiser.cjs` | Unchanged rule. |
| `scripts/boundaries.test.mjs` (the rule's case) | `77b8a83` | `scripts/boundaries.test.mjs` | The phone's case; `features-dom-bridge-only` is in the error rules. |
| `test/fixtures/boundaries/src/features/a/dom.ts` | `77b8a83` | `test/fixtures/boundaries/src/features/a/dom.ts` | Unchanged. |

Written for the TV (not a copy): `src/features/chart/gridStore.ts` (`useGridStore`, from the page's events),
`TopBar.tsx`, `PaneOverlay.tsx`, `gateway.test.ts`; `GridReady.settingsRefused` (the panes whose web chart settings the
library refused a field of) in `src/dom/bridge/protocol.ts`, filled by `src/dom/chart/grid.ts` from
`applyPaneSettings` and tested in `grid.test.ts`; `Focusable`'s `grow`; the chart route `src/app/(app)/index.tsx`
(Home, `HOME_COPY` and its "come in the next update" line removed); `seedSignedIn`'s `routes`; the chart cases of
`test/appRoutes.test.tsx` and the sign-in cycle landing on the chart (`test/signInCycle.test.tsx`).

Not copied, on purpose: `src/dom/bridge/webEntry.web.tsx` and `src/features/chart/entry.web.tsx` (no web preview),
`chartStorage.ts`, `domStorage.ts` (beyond `utf8Length`), `heldWrites.ts`, `optionChainRoute.ts`, `portfolioRoutes.ts`,
`startupRoutes.ts`, `toolAllowlist.ts`, `toolRoutes.ts` and their tests, and the chart's trading and setup-note pieces
(`useChartIntents`, `useOneTap`, `useChartBooks`, `ChartHeader`, `ChartSetupNote`, `ChartSetupSheet`,
`PriceActionSheet`).

## Building, exporting and checking the chart page (milestone 2, task 6)

The phone's build and export checks for its DOM pages, cut down to the TV's one page (the chart grid, held to `DOM_CSP`)
and its one runtime file (OpenScript's; no custom indicator worker), Android only. The phone's
`@expo/dom-webview` navigation lock is copied for Android with one more edit: the WebView never takes the remote's
D-pad focus (TV design 6.1).

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `scripts/gen-chart-runtime.mjs` | `77b8a83` | `scripts/gen-chart-runtime.mjs` | OpenScript only: `RUNTIME_FILES = { openscript }`; the worker's source (`workerSource`, `workerFile`, `asWorkerPart`, `worker-loop.js`) removed; the pin check reads `openalgo-script` alone. The Metro build, the header and `keepPageGlobals` are unchanged, so it writes the phone's bytes (707,461, sha256 `68e25d56...`). |
| `scripts/gen-chart-runtime.test.mjs` | `77b8a83` | `scripts/gen-chart-runtime.test.mjs` | The one-file name (and no worker in `src/dom/chart/runtime.ts`), `--check` clean, `differences`, and the OpenScript compile cases kept; the worker case left with that code; the phone's size and hash, the `chartRuntime` budget and biome's exclude folded in from `scripts/chart-runtime-file.test.mjs`. |
| `scripts/chart-runtime/openscript-entry.js` | `77b8a83` | `scripts/chart-runtime/openscript-entry.js` | Unchanged. |
| `scripts/export.mjs` | `77b8a83` | `scripts/export.mjs` | Android only: no iOS export or `mergeExports`; `expoExportArgs(outDir)` names the one export; then `copyChartRuntime`, which returns its files sorted. |
| `scripts/export.test.mjs` | `77b8a83` | `scripts/export.test.mjs` | The merge case left with `mergeExports`; new: the export is Android only and cold; the runtime case copies one file, and an export without `www.bundle` is refused. |
| `scripts/lib/dom-export.mjs` | `77b8a83` | `scripts/lib/dom-export.mjs` | The needles are `DOM_CSP` and the prelude literal (no `DOM_CSP_CHART`, no `pageNeedles`); `DOM_MARKERS` is the chart's alone; no tool entry; a page that is not the chart page is a problem; `checkChartRuntime` checks OpenScript's file and names any file there the generator does not write. |
| `scripts/lib/dom-load.mjs` | `77b8a83` | `scripts/lib/dom-load.mjs` | The chart page only: `initialProps` is `{ scheme: 'dark' }`; no tool page, `TOOL_PAGE`, `nativePushes` or `tool.init`. |
| `scripts/check-dom-export.mjs` | `77b8a83` | `scripts/check-dom-export.mjs` | One page: loads the chart page in jsdom and fails when there is none; the runtime line names the compiled study only. |
| `scripts/check-dom-export.test.mjs` | `77b8a83` | `scripts/check-dom-export.test.mjs` | The page, needle, prelude, load and runtime cases for one page and one runtime file; the tool-page, per-page-policy and tool-budget cases left with that code; new: the chart page held to `DOM_CSP` (the phone's chart policy fails, in its bytes and at load), a page that is not the chart page fails, and a stray runtime file fails. |
| `scripts/check-bundles.mjs` | `77b8a83` | `scripts/check-bundles.mjs` | Three lines, `android`, `chartDom` and `chartRuntime`: no iOS, no tool pages (`comparePages`, `toolDomPages`) and no per-file runtime lines; `rebaseline` takes every limited part. |
| `scripts/check-bundles.test.mjs` | `77b8a83` | `scripts/check-bundles.test.mjs` | The growth, limit, missing-bundle, skipped, room and rebaseline cases with Android alone; the tool-page cases left with that code; new: an export with the Android bundle, a chart page and the runtime file reports three lines, `chartRuntime` over 742,835 fails, and the committed config holds the Global Constraints limits and a measured baseline. |
| `scripts/check-bundle-keys.mjs` | `77b8a83` | `scripts/check-bundle-keys.mjs` | Unchanged. |
| `scripts/check-bundle-keys.test.mjs` | `77b8a83` | `scripts/check-bundle-keys.test.mjs` | Unchanged. |
| `scripts/patch-dom-webview.mjs` | `77b8a83` | `scripts/patch-dom-webview.mjs` | `MARKER = 'openalgo-tv: navigation lock'`; the iOS edits and `IOS` removed (`EDITS` is the Kotlin's alone); two more Kotlin edits: in `init`, before `this.webView = createWebView()`, `descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS` and `isFocusable = false`; in `createWebView()`'s `apply`, `isFocusable = false` and `isFocusableInTouchMode = false`. |
| `scripts/patch-dom-webview.test.mjs` | `77b8a83` | `scripts/patch-dom-webview.test.mjs` | Android only (the iOS case left with its edits); new: the exports, each edit once, the no-focus edits, nothing written on changed text; the CI case checks the `android-tv` job. |
| `bundle-baseline.json` | `77b8a83` | `bundle-baseline.json` | The TV's: limits `android` 7,000,000, `chartDom` 2,330,000, `chartRuntime` 742,835 (Global Constraints); the baseline is the TV's first export. |
| `.github/workflows/ci.yml` (the export steps) | `77b8a83` | `.github/workflows/ci.yml` | The tree-shaking env, the runtime `--check`, the export, the DOM export check, the budgets, gitleaks over the export and the key scan in Checks; the patch step in `android-tv` before the build. |

Written for the TV (not a copy): `scripts/tv-check.mjs` (launch, screenshot, remote keys, logcat with a token scan, and
meminfo of the app and the WebView renderer), `scripts/tv-check.test.mjs`, `scripts/fixtures/meminfo-sample.txt` (a
made-up sample in the two meminfo forms; task 11 adds one captured on the TV), and the APK check's `www.bundle` page and
runtime file (`.github/actions/android-build/action.yml`).

Not copied, on purpose: `scripts/chart-runtime/worker-loop.js` and the indicator worker's runtime file (no custom
JavaScript), and the phone's iOS build steps.

## Release signing and the release check (release 0.1.0, task R1)

The TV's release APK is signed with the phone's OpenAlgo release key (owner, 2026-12-01; design section 12), so the
phone's signing plugin, release check and CI signing steps are copied. `fa1ae03` and `3462d14` are on openalgo-mobile's
`main`. A row's commit is the phone's version of the file that the TV's copy was made from, with the changes in its row:

- Whole files: `plugins/releaseSigning.js`, `plugins/releaseSigning.test.js`, `plugins/withReleaseSigning.js` and
  the Gradle fixture are the phone's files at `fa1ae03`; `scripts/lib/release.mjs`, `scripts/release-check.mjs` and
  `scripts/release.test.mjs` are its files at `3462d14`. None of these files changed on the phone's `main` after
  those commits, through `f085058` (its v0.3.0 notes).
- Parts, copied into files of the TV's own:
  - `.github/actions/android-build/action.yml` is the TV's own file (written in `e2191e4`, the TV's APK build), with
    three parts copied from the phone's at `3462d14`: the keystore inputs (which came in `fa1ae03`), the build step's
    keystore handling (kept inside the build step since `25575ba`) and the verify step (its certificate check came in
    `3462d14`). The phone's action did not change after `3462d14`, through `f085058`.
  - `.github/workflows/ci.yml` is copied in part: the `android` job's Build APK inputs, `HAS_KEYSTORE` and the four
    secrets as `fa1ae03` wrote them and `expect-cert-sha256` as `3462d14` added it. Those lines are unchanged through
    `f085058`, but the phone's `ci.yml` did change after `3462d14`, in parts the TV did not copy: its `e2e-android`
    job's timeout and its 0.3.0 flows (`c4746d4`, `1ccda89` and `21f29c1`).

Whole files:

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `plugins/releaseSigning.js` | `fa1ae03` | `plugins/releaseSigning.js` | Unchanged. |
| `plugins/releaseSigning.test.js` | `fa1ae03` | `plugins/releaseSigning.test.js` | Unchanged. |
| `plugins/withReleaseSigning.js` | `fa1ae03` | `plugins/withReleaseSigning.js` | Unchanged; registered in `app.config.ts` after `withKeyDownEvents`. |
| `test/fixtures/android/app-build.gradle` | `fa1ae03` | `test/fixtures/android/app-build.gradle` | Its first line names the TV's template, `expo-template-bare-minimum@58.0.36` (the phone's says 58.0.35); the rest is byte for byte the TV's `android/app/build.gradle` from that template, which is the phone's fixture. |
| `scripts/lib/release.mjs` | `3462d14` | `scripts/lib/release.mjs` | `PACKAGE = 'in.openalgo.tv'`; `releaseApkName` gives `openalgo-tv-<version>.apk`; comments name the key as the OpenAlgo release key the phone has signed with since its v0.1.0. `RELEASE_CERT_SHA256` and the readers are unchanged. |
| `scripts/release-check.mjs` | `3462d14` | `scripts/release-check.mjs` | The header names the TV's asset and says 0.1.0's `--min-version-code` is 0 (the TV's first release). The code is unchanged. |
| `scripts/release.test.mjs` | `3462d14` | `scripts/release.test.mjs` | The phone's apksigner captures kept (the same certificate); the badging is the TV's (`in.openalgo.tv`, version code 1, from CI's APK of `57d6a9f`), with a debug-key capture from the same APK; versions are 0.1.0 and 0.1.1. New: `app.config.ts` names `PACKAGE`; the build step is run with a stand-in `gradlew` (the keystore reaches Gradle as `OA_` variables, the inputs are unset first, the keystore file is gone after the step when Gradle passes or fails, and nothing reaches `GITHUB_ENV` or another step); the verify step's names (`openalgo-tv-<version>-<sha7>.apk`, `-debugkey` without the keystore) and its summary; the `android-tv` job passes the four secrets and `expect-cert-sha256`. |

Parts, copied into files of the TV's own:

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `.github/actions/android-build/action.yml` (the keystore inputs, the build step's keystore, the verify step) | `3462d14` | `.github/actions/android-build/action.yml` (the TV's own, since `e2191e4`) | The inputs and the build step's keystore handling as the phone's. The phone's "Verify signature and rename APK" replaces the TV's "Rename APK", after the TV's own APK check: it reads the signer through `scripts/lib/release.mjs` with the keystore and without (the phone's `sed` reads build-tools 36's lines only, so its debug summary is blank on 37); the names have no build number; the summary is headed "Android TV APK (release key)" or "(debug key)". |
| `.github/workflows/ci.yml` (Build APK's signing inputs) | `fa1ae03`, `3462d14` | `.github/workflows/ci.yml` | `HAS_KEYSTORE` and the five inputs as the phone's, in the `android-tv` job. |

The phone needs none of the TV's changes: its verify step's debug summary could read build-tools 37's lines the same
way, which is cosmetic (its release path already reads them through `signerSha`).

## The grid of four and the TV's layouts (milestone 2, task 7)

Nothing was copied from the phone: the phone shows one chart, so the grid of four, its focus overlays and the Layout
menu are the TV's own (TV design 5.3, 6.2, 6.3). `TV_MAX_PANES` in `src/core/chartsync/contract.ts` is 4, provisionally
until the owner's TV measures it (ruling M2-R4). The phone needs none of these changes.

Written for the TV (not a copy):

- The page: `src/dom/chart/commands.ts` runs `focus` (the active pane, `active` sent), `maximize` (or restore),
  `setLayout` (the grid's own `setPreset`, then `pane` for each pane it made) and `fill` (each named pane taken out of
  its link group and set to its instrument and interval, then `pane`), and refuses a command naming a pane the grid
  does not have, changing nothing; `src/dom/chart/grid.ts` sends `active` on the grid's own active events and `layout`
  (the visible cells' rectangles and the page's size) after the grid's layout events, a resize and ready, switches a
  pane hidden behind a maximized one off (live subscription and polls) and back on with one refresh, and puts the panes
  right after the widgets follow the document's visibility in a task of its own (`setTimeout`, not a microtask, which
  a browser runs before the document's listeners). `GRID_PRESETS`, `GridPreset`, `PaneFill` and the `setLayout` and
  `fill` commands are new in `src/dom/bridge/protocol.ts`.
- Native: `src/features/chart/overlay.ts` (`overlayRects`, the page's cells scaled to the host), `PaneOverlay.tsx`
  (one focusable per cell, the active one preferred; a focus on another pane posts `focus` once), `layouts.ts`
  (`TV_LAYOUTS`, `PRESET_OF`, `cellsFor`, `fillDefaults`, `fillOrder`, `frontMonth`, `webLayoutOf`), `LayoutMenu.tsx`
  (the six choices, `setLayout` then `fill` once the page has laid out the panes it made, `markTvChange`; Web layout
  builds the page again under the same epoch), `controls.ts` (`GridControlsContext`: the page's `post` and `reload`),
  the store's `web`, `tvLayout` and the panes a layout dropped (`gridStore.ts`), the top bar's Layout item and capped
  line (`TopBar.tsx`, `copy.ts`), the chart area's size and the menu (`ChartScreen.tsx`), the web layout recorded with
  each init (`useGridPage.ts`), and `Focusable`'s `onFocus`.
- Chart sync: `ChartSync.clearTvChange()` (`contract.ts`, `controller.ts`, `test/helpers/fakeChartSync.ts`): the
  grid shows the web's applied setup again (Web layout, or an app open chart sync did not mark with an epoch), so a
  newer revision is applied again as if the TV had changed nothing. The bridge's `MAX_GRID_PANES` moved to
  `protocol.ts` (re-exported by `schemas.ts`) so the page can read it; `paneFeeds.forget(id)` lets a dropped pane go.
  A layout with fewer cells keeps the active pane; a dropped pane's unfinished first load counts as settled, so ready
  still comes; the menu acts only once the page is ready, and `markTvChange` waits for the page to lay the pick out.
- Tests: `overlay.test.ts`, `layouts.test.ts`, `layoutMenu.test.tsx`, and the new cases in `grid.test.ts`,
  `paneFeeds.test.ts`, `screen.test.tsx`, `projectGrid.test.ts`, `controller.test.ts`, `contract.test.tsx` and
  `Focusable.test.tsx`.

Not done here, on purpose: the memory measurement on the TV and its captured meminfo fixture (the TV was not available;
design 6.3 "Measured" says pending).

## A quiet chart (milestone 2, task 7b)

Nothing was copied from the phone. The phone has the same defect (openalgo-charts 2.7.5, the same `LOADING` with
`refreshWindowBars: 5`, and the same emulation, which frames ws quotes outside the session): before the open a
broker's snapshot tick becomes a candle at the clock, and every 30 s tail poll after it asks history for a day with no
candles yet and toasts "History refresh returned no bars". The phone needs its own guard in its `ChartDom.tsx`
(the same session filter on its feed and the same poll pause); its toasts can be dismissed by touch, so it keeps them.
The root behaviour sits in openalgo-charts (a live bar outside the session; an empty tail refresh read as a failure)
and is reported to the owner for a library release.

Written for the TV (not a copy):

- The page: `src/dom/chart/sessions.ts` (`sessionNow`, `barInSession`, `nextLookMs`) and its test;
  `src/dom/chart/paneFeeds.ts` drops a live bar outside the pane's session and notes an empty tail read
  (`emptyReply`); `src/dom/chart/grid.ts` polls a pane only while its market is in session (refreshing once at the
  open, and once after the close for the last candle), says `stale` for a pane that keeps its candles after a refresh
  failed in session, treats an empty refresh while the market is closed as nothing new, sends each change once, and
  reloads one pane for `grid.redraw { pane }`; `src/dom/chart/GridDom.tsx` hides the widget's toast stack and status
  row (no option in 2.7.5); `catalog.ts` carries the message with `stale`.
- The bridge: `PaneInfo.status` gains `stale` and `GridRedraw` is new (`src/dom/bridge/protocol.ts`); the `pane`
  schema accepts `stale` (`src/dom/bridge/schemas.ts`).
- Native: `src/features/chart/PaneNotice.tsx` (one line over the chart's top edge for the active pane's problem, with
  Reload, which takes the focus; when the notice goes while Reload has it, the screen remakes the pane overlays
  (`PaneOverlay`'s `focusKey`) so the active pane takes it back), `paneProblem` in `copy.ts`, `redraw` in
  `controls.ts` and `useGridPage.ts`, which also reloads the panes in trouble once when OpenAlgo is reachable again
  (`openAlgoReachable`), and `Focusable`'s `onBlur`.
- Fix round 1: a pane shown again while closed refreshes once; the session's first live bar turns its pane on first
  (`onLiveBar`), so the gap repair reaches back; an empty tail read with no closed session bar in its window is quiet
  (`completedBarIn`, `emptyReply` keeps the request); the pane overlays start under the notice (`insetTop`).
- Tests: `sessions.test.ts`, and the new cases in `paneFeeds.test.ts`, `grid.test.ts` (on a clock moved to 10:30 IST
  for every case, so the suite holds at any hour), `schemas.test.ts`, `screen.test.tsx` and `Focusable.test.tsx`.

## The top bar and the pane menu (milestone 2, task 9a)

Nothing was copied from the phone, and the phone needs none of these changes: its chart keeps the widget's own top bar,
pickers and settings dialogs, which a touch reaches; the TV's are native because the remote never reaches the WebView
(rulings M2-R14, M2-R16, M2-R18).

Written for the TV (not a copy):

- The page: `src/dom/chart/commands.ts` runs the pane menu's `symbol`, `interval`, `chartType`, `addStudy`,
  `removeStudy` and the new `studySettings` (each key and value checked against the study's descriptor, then the
  library's `setSettings`), refusing what the widget does not offer, and `isGridCommand` checks each one's fields;
  `src/dom/chart/catalog.ts` says each study's settings the remote can change (`studyInputs`: numbers, switches,
  choices from `select` and `source` inputs, colours; a hidden input left out); `src/dom/chart/grid.ts` sends the
  changed pane (and any its link group moved) at once and the grid's workspace as a `snapshot` 2 s after the last
  change, when it is at most `MAX_SNAPSHOT_CHARS`. `StudyInput`, `StudySettings`, `PaneStudy.inputs`, the
  `studySettings` command and `MAX_STUDY_INPUTS`, `MAX_INPUT_OPTIONS`, `MAX_SETTING_TEXT` are new in
  `src/dom/bridge/protocol.ts`, with their schema in `schemas.ts`.
- Native: `TopBar.tsx` (the active pane's symbol, interval, chart type, Indicators, then Layout and Settings),
  `SyncNote.tsx` (chart sync's line under the top bar, only when it applies), `PaneMenu.tsx` (the seven items, the
  interval, chart type and indicator panels, the settings rows and the named colours; `markTvChange` once the page
  shows a change), `SearchSoon.tsx` and the route `src/app/(app)/search.tsx` (until task 9b; task 9b replaced both), the store's intervals
  and favourites and `targetPane` (`gridStore.ts`), the hint line by the focus's place and the failed page's Back
  (`ChartScreen.tsx`), the entered pane's ring and the cover's focus (`PaneOverlay.tsx`, `remote.ts`), and the copy
  (`copy.ts`: `gridHint`, `intervalName`, `NAMED_COLOURS`, `MENU_COPY`, `syncNote`). `Focusable` gained `ringWidth`,
  `ringColor` and `skip`, `TvButton` `disabled` and `shrink`, and the theme `entered`.
- Tests: `paneMenu.test.tsx`, `searchSoon.test.tsx`, and the new cases in `grid.test.ts`, `schemas.test.ts`,
  `screen.test.tsx`, `remote.test.ts`, `Focusable.test.tsx` and `TvButton.test.tsx`.

Fix round 1 changed one shared file. `src/core/chartsync/controller.ts` (from the phone's
`src/core/chartsync/controller.ts`): `synced` carries `asOf` only after a state read of this run ended with no
answer; before, it carried the stored `fetchedAt` from the moment the local record was read until the first read
answered, so each app open said the copy was an old one while nothing had failed yet. The phone's controller has the
same pre-read `asOf` (its `answered` starts false): its chart setup note says "as fetched on ..." during each open's
first read and then changes to the synced sentence. The phone may want the same change; it is not made there.
Covered by `controller.test.ts` ("a TV that synced before: while the first read of this run is out ...").

Fix round 2 changed two shared files. `src/core/chartsync/contract.ts` (from the phone's
`src/core/chartsync/contract.ts`): `waiting` is `{ kind: 'waiting'; failed: boolean }`, and
`src/core/chartsync/controller.ts` sets `failed` only once a state read of this run ended with no answer. Before, a TV
that had never fetched a setup was `waiting` from the moment its record was read, so the first open after sign-in said
"will appear when OpenAlgo can be reached", with Sync now, while its first read was still out. The phone's controller
has the same pre-read `waiting`: its chart setup note says so during the first open's first read. The phone may want
the same change; it is not made there. Covered by `controller.test.ts` ("a TV that never fetched: while the first read
of this run waits for the unlock or is out ...").

## Symbol search and voice input (milestone 2, task 9b; nothing copied)

Task 9b copies no file from the phone and changes no shared file, so the phone needs nothing from it. It is TV-only:
the search screen (`src/features/chart/SearchScreen.tsx`, `spoken.ts`, `changes.ts`, `conditions.ts`), the local
voice module (`modules/voice-input`: Google's voice input through RecognizerIntent, and the remote's search key;
removed with `spoken.ts` in task 11a, below), the
top bar's derivative label (`copy.ts` `symbolLabel`), the settings rows' controls and the refused-change line
(`PaneMenu.tsx`, `ChartScreen.tsx`), and on the page the guarded `studyInputs` with each setting's `active` and `when`
(`src/dom/chart/catalog.ts`, `StudyInput` in `protocol.ts` and `schemas.ts`). The phone's own symbol search and its
`studyInputs` counterpart are untouched; if the phone shows a study's settings natively later, the defensive reading
of a compiled OpenScript descriptor (an input with no label, a choice with no options) applies there too.

## Sync now, a TV left on all day, and app opens (milestone 2, task 10)

Reused from the phone (openalgo-mobile `77b8a83`), as words only: `src/features/chart/hooks/useChartSetupNote.ts`'s
`SETUP_COPY` status sentences (already in `copy.ts`, now also `statusLine` for Settings), its `DROPPED` and `SKIPPED`
sheet sentences with "this phone" changed to "this TV" (`copy.ts` `droppedLine`), and `SETUP_COPY.left`
(`src/features/account/copy.ts` `SETTINGS_COPY.leftOnWeb`). The phone needs none of them changed.

Two shared files changed:

- `src/core/chartsync/contract.ts` (from the phone's `src/core/chartsync/contract.ts`): `DeskBase`; `ChartSyncState`
  gains `syncedAt` and `tv`; `GridPrepared` gains `base`; `markTvChange(base?)`. The TV keeps its own changes across
  app opens (rulings M2-R12, M2-R13), which the phone does not (its changes last until the app is opened again), so the
  phone needs none of this.
- `src/core/chartsync/controller.ts` (from the phone's `src/core/chartsync/controller.ts`): the TV's changes are held
  as the web setup they were made over (`tvBase`), and a web revision newer than it is `changed`; Sync now lets them
  go. Also a TV fix: when a page asked for its setup before a cold or long open could apply (the open still waiting
  for the unlock or its read, so the page's own wait ended first), `prepareGrid` applied the copy in hand, and then the
  open applied it again, moving the epoch twice and building the page twice. Now the open counts that apply as its own
  (`Run.applied`). The phone does not need it: its `prepareChart` applies only a revision held back (`pendingApply`),
  never the copy in hand for an open that has not applied yet (a TV addition from task 3). Covered by
  `controller.test.ts` ("a page that asks before a cold open can talk ...").

Written for the TV (not a copy): `src/features/chart/tvDesk.ts` (the desk, in memory and per profile on the TV),
`useChartKeepAwake.ts` (expo-keep-awake while the chart is in front), the desk in `useGridPage.ts`, Settings' chart
setup rows (`src/app/(app)/settings.tsx`), and on the page a snapshot after a TV layout and a fill
(`src/dom/chart/grid.ts`).

Fix round 1 (TV only; the phone needs none, as it keeps no desk): Sync now lets the desk go only for the web's charts
(an apply, or with no apply a web setup on the TV that shows charts), and keeps it and the chart otherwise
(`tvDesk.ts`, `useGridPage.ts`); a chart Sync now leaves as it is keeps the TV's later changes; the pane menu and
Settings offer Sync now only where chart sync can bring the web's setup (`PaneMenu.tsx`, `settings.tsx`, and
`syncNowOffered` in `copy.ts`, a TV addition beside the phone's sentences, which are unchanged).

## Milestone 2 final review fix wave

Shared files changed:

- `src/core/chartsync/store.ts` (from the phone's `src/core/chartsync/store.ts`): the record names the sign-in its copy
  was fetched under (`signIn`, the profile's `signedInAt`; null on a record from before, which is kept and named), and
  `load(origin, signIn)` discards a copy made under another sign-in with its files, as it does for a server move. **The
  phone needs the same change:** its profile id is reused by the next sign-in to the same server too, and a sign-in the
  server ended leaves its copy (see the next item), so the next account can be shown the last one's web setup until
  its own read lands.
- `src/core/services/services.tsx` (from the phone's `src/core/services/services.tsx`): a sign-in that ends without
  Settings (the server ended it, or a cold start finds no stored tokens) forgets chart sync (`chartSync.forget()`: its
  copy, record and module cache, and the TV's desk) before the group leaves for the server step. **The phone needs the
  same change** for chart sync's files: its `signedOut.leave` switches to onboarding and leaves them (it has no desk).
- `src/core/chartsync/controller.ts` (from the phone's `src/core/chartsync/controller.ts`): `forget()` deletes the TV's
  desk through the desk's own queue and ends its writes (`src/core/chartsync/desk.ts`, new: `deskInOrder`,
  `forgetDesk`, `deskEnded`), and the record is loaded and made with the profile's sign-in. The phone keeps no desk, so
  only the sign-in part applies there (with `store.ts`).
- `src/dom/chart/feeds.ts` (from the phone's `src/dom/chart/feeds.ts`, until now unchanged): the shared bar cache is
  sized to the TV (`BAR_CACHE_SIZE`: 8 series, 40,000 bars, from `PANE_MAX_BARS` in `gridOptions.ts`) instead of the
  web terminal's defaults (24 series, 250,000 bars). The phone, with one chart of 20,000 bars, may size its own the
  same way (24 series of a 1s chart is past its memory); not required.

Written for the TV (not a copy): the first-load reach cap (`firstLoadFrom` in `src/dom/chart/paneFeeds.ts`: the web's
window, never past `PANE_MAX_BARS` bars of the interval in clock time); Apply and Back as one focus guide entered at
Apply, and the "Back: cancel changes" hints (`PaneMenu.tsx`, `copy.ts`); the Reloads as pills (`PaneNotice.tsx`,
`ChartScreen.tsx`); keep-awake only while a chart shows (`ChartScreen.tsx`); Settings' hints under the sign-out
confirm and while it runs, Back waiting for a running sign-out, and the capped line over the web's layout only
(`src/app/(app)/settings.tsx`, `src/features/account/copy.ts`). The phone's widened first load (if it adopts M2-R15's
`lookbackDays`) would need the same reach cap for seconds intervals.

## Task 11a: voice search removed, the server's version, the countdown outside the session

- In-app voice search is removed at the owner's request (ruling M2-R21): `modules/voice-input`, `spoken.ts`, the
  search screen's microphone and the chart's search-key listener. All TV-only; the phone never had them.
- `src/core/services/services.tsx` (from the phone's `src/core/services/services.tsx`): `serverVersion()` reads
  OpenAlgo's public `/auth/app-info` and keeps a changed version on the profile; Settings
  (`src/app/(app)/settings.tsx`, TV-only) shows it each time it opens. The phone needs nothing: its re-probe already
  reads app-info and updates the profile (`reprobe` in its `services.tsx`).
- `src/dom/chart/countdown.ts` (new, TV-only) and `src/dom/chart/grid.ts`: a countdown to the bar's close that the
  web turned on is switched off while the pane's market is closed and on again in session, and a snapshot keeps the
  web's countdown on. **The phone may want the same:** its `widgetOptions.ts` turns `axisChrome.barCountdown` on for
  every chart, so it counts down on a closed session too; not changed there.
- TV-only and small: the indicator settings guide's `destinations` array is memoized (`PaneMenu.tsx`), and
  `paneFeeds.ts`'s comment names every frame the first-load reach cap shortens.

## Task 11b: a layout pick keeps the TV's chart choices, OK enters a pane, Type to find

From the owner's TV on 2026-12-01 (rulings M2-R12, M2-R13, M2-R22, M2-R23). Nothing was copied from the phone, and
the phone needs none of these changes: it shows one chart with the widget's own controls, which a touch reaches.

- Shared files changed: `src/dom/bridge/protocol.ts` and `src/dom/bridge/schemas.ts` (from the phone's files of the
  same names, already the TV's contract): `GridInit.hidden`, the `snapshot` command, the `layout` event's `fill` and the
  `snapshot` event's `hidden` (at most `MAX_GRID_PANES` plain objects, bounded by their text). The phone's bridge has
  no grid and needs none of it.
- The page (TV-only): `src/dom/chart/commands.ts` keeps the panes a smaller layout drops off screen and brings them
  back into the panes a larger one makes (the widget's own `restoreState`, each out of its link group), and names the
  rest for native's fill; `src/dom/chart/grid.ts` holds the `layout` event until the panes a layout made are said,
  sends the panes kept off screen with each snapshot, reads them from `grid.init` (filtered as the workspace is), and
  sends a snapshot at once for the `snapshot` command.
- Native (TV-only): `layouts.ts` (`webArrangement`: the web's arrangement with the TV's panes in it), `useGridPage.ts`
  (Web layout keeps the desk; the desk's `hidden`; `SNAPSHOT_FLUSH_MS`), `tvDesk.ts` (`DeskEntry.hidden`, counted in
  the desk's cap), `LayoutMenu.tsx` (fills only the panes the page names), `gridStore.ts` (`fill`), `PaneOverlay.tsx`
  (the entered pane is its own overlay, trapped with `nextFocus*` on itself, so the focus never leaves it),
  `Focusable.tsx` (`nextFocusDown`, `nextFocusLeft`, `nextFocusRight`), `ChartScreen.tsx` (a pick keeps the grid),
  `PaneMenu.tsx` and `copy.ts` (Type to find, Page Up and Page Down), `remote.ts` (the channel keys).
- Fix round 1 (TV-only; no shared file changed, the phone needs none of it): `src/dom/chart/grid.ts` keeps each pane
  off screen under an id no pane on screen or other kept pane has (the grid names a layout's new cells past the ids on
  screen only), `layouts.ts` (`webArrangement`) keeps a pane whose id another has under an id of its own instead of
  dropping it, and `PaneMenu.tsx` makes no row the preferred one while Type to find has the focus.

## Task 11c: Add indicator opens with the focus in Type to find

From the owner's TV on 2026-12-02 (build 215d7b6): Add indicator opened with the focus on the top bar's symbol.
TV-only; no shared file changed, and the phone needs none of it (it has no pane menu and no remote focus).

- `src/ui/tv/TvTextField.tsx` (TV-only): `framed`, a field whose box (a View) takes the D-pad focus and the
  preferred focus, and whose TextInput OK gives the focus to (the TV keyboard). react-native-tvos 0.88.1 applies
  `hasTVPreferredFocus` only to a View, so a TextInput marked preferred took nothing as the panel changed. The box's
  edge at rest is the muted foreground, which reads at 3 m on the pane menu's card.
- `src/features/chart/PaneMenu.tsx` (TV-only): the Type to find field is framed; header comments say what the focus
  does as a panel changes.
- Fix round 1 (TV-only; no shared file changed, the phone needs none of it): `TvTextField.tsx`'s framed box rests
  with an edge 3:1 against the card and against its focus ring in both themes (#737373: dark's `ring`, light's
  `mutedForeground`; dark's muted foreground was 2.05:1 against the ring) and grows as it takes the focus; the
  keyboard's Done (which blurs the field, so Android gave the focus to the top bar) makes the box again as the
  preferred view, so it takes the focus back.

## The web's watchlists reach the TV (milestone 3, task 2)

OpenAlgo 2.0.3.9's read-only device lists route (TV design 8), read on every app open beside chart sync. Nothing was
copied from the phone in this task: the shared sign-in, discovery, profile and conditional GET files gained what the
route needs, and the controller is the TV's own. The phone needs none of these changes: it keeps and edits its own
lists, and never reads the web's.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/auth/contract.ts` | `77b8a83` | `src/core/auth/contract.ts` | New `WATCHLIST_PATHS` (`/watchlist/api/device/lists`) and `WatchlistsEndpoints`; `DeviceEndpoints.watchlists` (absent on an older server, null for a block the app refuses). |
| `src/core/auth/discovery.ts` | `77b8a83` | `src/core/auth/discovery.ts` | `watchlistsOf(v, base)`, by `chartSyncOf`'s rules: the URL the origin plus exactly its path, a positive integer version; else null, and device sign-in stays on. |
| `src/core/auth/discovery.test.ts` | `77b8a83` | `src/core/auth/discovery.test.ts` | Test changed: new cases for the block (the 2.0.3.9 fixture's, another origin or path, versions 0 and 1.5, no block, the availability cache). |
| `src/core/config/profile.ts` | `77b8a83` | `src/core/config/profile.ts` | `WatchlistsEndpointsSchema`; `DeviceEndpointsSchema.watchlists` kept as chart sync's is (`nullable().optional().catch(null)`), so an upgraded server's block survives a load and one the build cannot read is none. |
| `src/core/config/profile.test.ts` | `77b8a83` | `src/core/config/profile.test.ts` | Test changed: the block round-trips, and `{ version: 'x' }` loads as null with the sign-in record kept. |
| `src/core/http/conditional.ts` | `77b8a83` | `src/core/http/conditional.ts` | `ConditionalRequest.area` (default `chartsync`): the log line and the error's endpoint are `<area>.<route>`. A 429's Retry-After in seconds comes back as the reply's `retryAfterS` (only when present). The phone does not need either. |
| `src/core/http/conditional.test.ts` | `77b8a83` | `src/core/http/conditional.test.ts` | Test changed: the area's log line, its failure and ban endpoints, and `retryAfterS`. |
| `src/core/chartsync/controller.test.ts` | `77b8a83` | `src/core/chartsync/controller.test.ts` | Test changed: imports the `Xhr` fake and its `Reply` type from `test/helpers/fakeXhr.ts`; no case changed. |
| `src/core/services/services.tsx` | `77b8a83` | `src/core/services/services.tsx` | `Services.watchlists` (`createWebWatchlists`), over chart sync's XMLHttpRequest, bearer source, `canSend` and ban guard, with `readAvailability` as its discovery; `open('cold')`, `poke()`, `appState()` and `dispose()` wherever chart sync's are called; `leave()` forgets it beside chart sync; `ServicesProvider` also provides `WatchlistsContext`. |
| `src/core/services/services.test.ts` | `77b8a83` | `src/core/services/services.test.ts` | Test changed: the fake XMLHttpRequest also answers the lists route, a chart sync profile also holds the watchlists block; new watchlists cases (the cold read, a long return, a ban lifted, a 2.0.3.8 sign-in on a server since upgraded, a 2.0.3.8 server, no platform, a sign-in the server ended, no tokens, dispose, `useWatchlists`). |

Written for the TV (not a copy): `src/core/watchlists/` (`contract.ts`, `schemas.ts`, `controller.ts` and their
tests; the phone's nearest file is `src/market/watchlists/store.ts`, its own editable lists),
`src/features/account/signOut.ts` and `signOut.test.ts` (sign-out forgets the web watchlists' copy),
`test/helpers/fakeXhr.ts` (the `Xhr` fake moved out of chart sync's controller test, its server now an interface) and
`test/helpers/fakeWatchlists.ts` (the screens' fake), and `scripts/no-orders.test.mjs` (`src/core/watchlists` scanned).

Not copied, on purpose: the phone's `src/market/watchlists/store.ts` (the phone edits its lists; the TV only reads the
web's).

## Live quotes for a screen, at most four renders a second (milestone 3, task 3a)

The watchlist and the option chain read their quotes through the phone's live hooks, from the services container's
feed, polling and tick store. The copies keep the phone's code and cases; the TV adds a throttle (TV design 5.2: at most
4 updates a second per tile and for the panel) and a quote with no polling consumer. The phone needs neither: its rows
re-render at the tick store's frame rate, and its option chain polls through TanStack Query. For each path below, the
tree at `77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/realtime/useQuote.ts` | `77b8a83` | `src/core/realtime/useQuote.ts` | `useQuoteFrom(store, key, active, everyMs = 0)` and `useQuote(key, active, everyMs = 0)`: with `everyMs` > 0 no two notifications are closer than `everyMs`, and a trailing one shows the last value. The subscribe and the snapshot read are memoised (`useCallback` over `[store, key, active, everyMs]` and `[store, key]`), so a parent re-render does not re-subscribe; the window's last notify time and its trailing timer are refs, and the timer is cleared on unsubscribe (unmount, a new key, inactive). `useDepth`, `useFeedStale` and `TickStoreContext` unchanged. |
| `src/core/realtime/useQuote.test.tsx` | `77b8a83` | `src/core/realtime/useQuote.test.tsx` | Test changed: the phone's two cases unchanged; new cases for the throttle (20 ticks in 1,000 ms, a parent re-render between ticks, unmount and a new key clearing the trailing timer, `everyMs` 0). |
| `src/core/realtime/useLive.ts` | `77b8a83` | `src/core/realtime/useLive.ts` | Partial copy (`LiveServices`, `LiveContext`, `useLiveQuote`; `useLiveDepth` and `LiveDepth` left out). New `LIVE_EVERY_MS = 250`; `useLiveQuote(exchange, symbol, mode = 2, everyMs = 0, poll = true)` passes `everyMs` to `useQuoteFrom`, and with `poll` false registers no `quotes` polling consumer. |
| `src/core/realtime/useLive.test.tsx` | `77b8a83` | `src/core/realtime/useLive.test.tsx` | Partial copy (kept: "B7 useLiveQuote acquires mode 2 and registers while active, releases on blur"; left out with the hook: "B7 useLiveDepth(…, 20) acquires mode 3 depth 20 and reports confirmedDepth 5"); new cases for `LIVE_EVERY_MS`, mode 2 at 250 ms acquired once and released on unmount, and mode 1 with no polling consumer. |
| `src/core/services/services.tsx` | `77b8a83` | `src/core/services/services.tsx` | `ServicesProvider` also provides `LiveContext` (one `useMemo` object over the container's `realtime`, `polling` and `store`) and `TickStoreContext` (`store`). On the phone the app shell provides them. |
| `src/core/services/services.test.ts` | `77b8a83` | `src/core/services/services.test.ts` | Test changed: new case, the live hooks' context under `ServicesProvider` is the container's and the same object after a re-render. |

Written for the TV (not a copy): nothing.

Not copied, on purpose: the phone's `useLiveDepth` (the watchlist's depth panel reads depth its own way in Task 6:
`useDepthPanel`, after the focus rests, with one REST read when the stream gives none).

## Numbers, times, contracts and market hours both screens share (milestone 3, task 3b)

The watchlist and the option chain show prices, quantities, open interest and strikes as the phone does, a time as
the phone's option chain does, a contract as the TV's chart does, and "Market closed" from the server's calendars the
chart already reads. For each path below, the tree at `77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at
mobile HEAD `f085058`. The phone needs none of these changes: `src/ui/format.ts` is copied unchanged, and the rest is
the TV's own.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/ui/format.ts` | `77b8a83` | `src/ui/format.ts` | Unchanged. |
| `src/ui/format.test.ts` | `77b8a83` | `src/ui/format.test.ts` | Unchanged. |
| `src/features/optionchain/model.ts` | `77b8a83` | `src/ui/clock.ts` | Partial copy (`istTime` and its `two` helper), word for word; it reads `istClock` from the TV's `core/realtime/marketHours.ts` as the phone's does. |

Written for the TV (not a copy):

- `src/ui/clock.test.ts` (the phone tests `istTime` only through its option chain screen).
- `src/market/instruments/derivative.ts` and `derivative.test.ts`: `derivativeOf(symbol, now)`, the chart's
  `symbolLabel` parse (`DERIVATIVE` and the compact expiry, TV milestone 2 tasks 9b and 10) moved out of
  `src/features/chart/copy.ts`, which now builds `symbolLabel` from it with the same outputs (`copy.test.ts`
  unchanged). The phone's nearest code is `src/market/options/expiry.ts` and its option chain's `legLabel`.
- `src/market/chart/sources.ts`: `chartSourcesFor(s)` moved here unchanged from `src/features/chart/useGridGateway.ts`
  (which, with `useGridPage.ts`, imports it from here), so the chart and both new screens share one calendar read per
  services container. The phone keeps the calendars in TanStack Query (`src/market/chart/queries.ts`).
- `src/market/chart/marketOpen.ts` and `marketOpen.test.tsx`: `isMarketOpen` (the server's calendar for the exchange an
  instrument follows, else `isExchangeOpen`), `MARKET_OPEN_RECHECK_MS` and `useMarketOpen`. The phone's screens read
  `isExchangeOpen` alone.

Not copied, on purpose: the rest of the phone's `src/features/optionchain/model.ts` (Task 7 takes what the TV's chain
needs; the order ticket's `legTicket`, `ticketPrice` and `ticketCaption` are never copied).

## The watchlist: the web's lists as live tiles (milestone 3, task 4)

The watchlist screen, `/watchlist`: the web's lists as tabs and the shown list as live tiles, windowed a row at a time,
each newly mounted row seeded by one `multiquotes` read, and OK opening a symbol in the chart's active pane. The seed
is the phone's snapshot, cut to what the TV needs; the screen, its tiles and its tabs are written for the TV. The live
hooks shared in task 3a gained a monotonic clock and a per-screen ticker (carried from tasks 3a to 3c's review); the
phone needs neither, since its rows re-render at the tick store's frame rate with no throttle. For each path below,
the tree at `77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/features/watchlist/api.ts` | `77b8a83` | `src/features/watchlist/seed.ts` | Partial copy (`useSeedQuotes`: the seed time taken before the request and `store.seed(k, multiquoteToPatch(r.data), at)` only), as `useSeedMounted(items, active)`: one read for the mounted keys not seeded since the screen came to the front; a read that fails leaves its keys unseeded, so their next mount reads again. Added for the TV's window (task 4 fix round 1): a move within 200 ms (`SEED_REST_MS`) of the one before waits for the window to rest, and a read is aborted once none of its rows is mounted or the screen leaves the front, its keys unseeded again. The phone needs neither: its seed reads the whole list once a focus. Left out: the unknown-symbol set, the broker block and the instrument cache. Milestone 3 final review (`08ffe70`) and task 9a: see that section. |
| `src/core/realtime/useQuote.ts` | `77b8a83` | `src/core/realtime/useQuote.ts` | (Copied in task 3a.) The throttle's window runs on a monotonic clock (`performance.now`), and `QuoteTickerContext`: under a screen's ticker the hook asks the ticker to tell it, so the screen's tiles commit together, once per window. |
| `src/core/realtime/useQuote.test.tsx` | `77b8a83` | `src/core/realtime/useQuote.test.tsx` | Test changed: new cases for a wall clock set back during a window, three tiles under one ticker (one commit per 250 ms window), and a tile that leaves while the window is open. |

Written for the TV (not a copy):

- `src/features/watchlist/Tile.tsx` (the phone's `src/features/watchlist/components/WatchRow.tsx`): a tile of four
  lines and the day's range bar, its edge in the day's colour, `memo`'d and holding its own mode-2 quote.
- `src/features/watchlist/ListTabs.tsx` (the phone's `src/features/watchlist/components/ListTabs.tsx`): the web's lists
  as dense pills in a focus guide whose destination is the shown list's tab, with Try again at the row's end.
- `src/features/watchlist/WatchlistScreen.tsx` (the phone's `src/features/watchlist/screens/WatchlistScreen.tsx`): the
  windowed tiles, the focus kept by `EXCHANGE:SYMBOL` through refreshes, the shown list following the rested tab.
- `src/features/watchlist/model.ts`, `copy.ts`, `layout.ts` and their tests `model.test.ts`, `layout.test.ts` and
  `watchlist.test.tsx`; `src/features/chart/pick.ts`, `index.ts` and `pick.test.ts` (`pickForChart`, the chart's one
  export to other features); `src/ui/tv/box.ts`; `src/core/realtime/ticker.ts` and `ticker.test.ts`; the route
  `src/app/(app)/watchlist.tsx`.
- TV files changed: `src/ui/tv/WindowedRows.tsx` (a first row a shrunk list no longer reaches is clamped),
  `src/ui/tv/TvButton.tsx` and `src/ui/tokens.ts` (the dense pill, `densePill`, and `selected`),
  `src/market/chart/sources.ts` and `marketOpen.ts` (a calendar read that fell back to the defaults is asked for
  again at the sources' retry), `test/helpers/textWidth.ts` (Roboto's `,`, `(`, `)`, `%`, `+` and `:`, from the same
  Roboto 2.001047 file), and `scripts/no-orders.test.mjs` (`src/features/watchlist` scanned).

Not copied, on purpose: the phone's edit controls, sheets, search-to-add bar and index strip
(`src/features/watchlist/components/EditControls.tsx`, `ListSheets.tsx`, `SearchAddBar.tsx`, `IndexStrip.tsx` and
`indexStrip.ts`), its group headers and row model (`GroupHeader.tsx`, `rows.ts`): the TV only shows the web's lists.

## The bottom row's Watchlist, and the watchlist in the search (milestone 3, task 5; nothing copied)

Ruling M3-R1 ("Bottom row, left") and ruling M3-R2 (a watchlist pick keeps the grid, as M2-R22 has a search pick do).
Nothing was copied from the phone. Only the TV's own parts changed: `ChartScreen.tsx` and `copy.ts` hold copied
pieces (the page lifecycle and the sync line's sentences, in the milestone 2 rows above), and those pieces did not
change. The phone needs none of this.

Written for the TV (not a copy): `src/features/chart/ChartToolbar.tsx` (the row's leading `opens`, Watchlist first,
entered from a bottom-row pane at Watchlist), `ChartScreen.tsx` (`openAway` for every screen over the chart, with the
search's double press guard; Back from the watchlist with no pick gives Watchlist the focus), `TopBar.tsx` (its
`onFocus` names the button, for the hint), `SearchScreen.tsx` (the shown web watchlist's first 50 symbols with nothing
typed), `copy.ts` (`CHART_COPY.watchlist`, `TOOL_HINT`, `HINT_COPY.topBarOpen`, the row's hints with Left/Right,
`SEARCH_COPY.fromWatchlist`, `SEARCH_HINT.fieldWatchlist`), and
`src/features/watchlist/WatchlistScreen.tsx` (Back only while the screen is in front, and never latched: with nothing
beneath, the chart's route replaces it; from task 4's review).

## The market depth panel beside the tiles (milestone 3, task 6)

The watchlist's depth panel follows the tile the focus rested on for 300 ms: the socket's mode 3 at 5 levels for that
one symbol, one REST depth read when the stream gives no priced book within 2,000 ms, the polling engine's depth
consumer while the feed is not live, and "Market closed" from the server's calendars. The ladder's rows are the
phone's, changed for one scale across the panel; the panel and its data hook are written for the TV. For each path
below, the tree at `77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`. The phone does
not need the change: its ladder is a screen of its own with a bar scale per side, and its levels open a ticket.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/features/depth/model.ts` | `77b8a83` | `src/features/watchlist/depth.ts` | Partial copy (`LadderRow`, `ladderRows`), changed: a level priced 0 (a broker's padding) is dropped, and `share` is a level's quantity over the largest shown on either side (the phone: on its own side), so both sides read on one scale. New for the TV: `DEPTH_STREAM_WAIT_MS`, `DEPTH_LEVELS`, `hasPricedLevel`, `buyShare`, `isIndex`, `DepthLine` and `depthLine`. Left out: `levelTicket`, `LadderSide`, `CONFIRM_SETTLE_MS`, `LEVEL_TICKS` and `NO_BOOK_MS`. |
| `src/features/depth/model.test.ts` | `77b8a83` | `src/features/watchlist/depth.test.ts` | Partial copy. Kept unchanged: "keeps price, quantity and orders; a level without orders has none" and "an empty side, or a side of zero quantities, has no bars". Kept with one value changed: "at most n levels a side, the share taken over those shown" (its ask's share is 0.05, 10 over the bid's 200, on the panel-wide scale; the phone's is 1). Changed: the first case, "each level's share is its quantity over its own side's largest", is now "bids of quantity 400 and asks of 1000 give shares 0.4 and 1". Left out: the `levelTicket` case. New cases: five price-0 levels a side, `buyShare`, `isIndex`, `depthLine`'s precedence and the constants. |

Written for the TV (not a copy):

- `src/features/watchlist/DepthPanel.tsx` (the phone's `src/features/depth/components/DepthPanel.tsx` and
  `Ladder.tsx`): the header, the status line, the ladder (or the one sentence in its place), Buy and Sell as the day's
  totals over their ratio bar, the stats and the circuit line. Nothing in it is focusable or pressable: no level opens
  anything.
- `src/features/watchlist/useDepthPanel.ts` (the phone's `src/features/depth/hooks/useDepthBook.ts`): mode 3 held for
  the rested symbol whatever the feed's state, the live wait and its one read (the book and the day's totals only, so a
  reply never takes the price back behind a newer tick), the polling consumer when not live, and the line's
  precedence.
- `src/features/watchlist/copy.ts` (`DEPTH_COPY`), `layout.ts` (the panel's rows, columns and gaps), `model.ts`
  (`nameOf`, shared by the tile and the panel's header), `WatchlistScreen.tsx` (the rested tile feeds the panel, under
  the tiles' ticker) and the tests `layout.test.ts` ("the fullest panel fits") and `watchlist.test.tsx`.
- From task 4's review: `WatchlistScreen.tsx` (the screen's ticker made anew by a setup after a cleanup; the tabs' hint
  reads the focused tab's list as it is now), `Tile.tsx` (the range bar's track, a tile's edge before it has a direction
  and the loading frames' edge are the new `outline` token), `ListTabs.tsx` (a focused tab is scrolled fully in with its
  grow's margin), `seed.ts` and `seed.test.tsx` (a move with nothing to read is not a move; a read a cleanup drops is
  unseeded at once), and `src/ui/tokens.ts` (`outline`: the palette's own grays, at least 3:1 against the card and the
  background in light and dark).

Not copied, on purpose: the phone's level ticket (`levelTicket` and its case: the TV opens no ticket), its level switch
(5, 20 or 30 levels) and level check (`CONFIRM_SETTLE_MS`, `LEVEL_TICKS`, the downgraded broker pairs on `Trading`),
`NO_BOOK_MS` and its read-error card with a retry button (the TV says "Market depth could not be read" and reads again
when the focus rests on a tile again), `src/features/depth/screens/DepthScreen.tsx` and `depth.test.tsx`.

## The depth panel's finishing fixes, and the Type to find box (milestone 3, task 6b)

From task 6's review and task 11c's. One shared file changed: the REST depth read's totals. The phone needs the same
change: its depth screen shows "Total buy qty" and "Total sell qty" from the same `depthRestToPatch`, and a broker
that answers all zeros after the close replaces the day's last totals there too. For each path below, the tree at
`77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/realtime/protocol.ts` | `77b8a83` | `src/core/realtime/protocol.ts` | `depthRestToPatch`: totals of 0 on both sides are not sent (absent from the patch), as a 0 price is not; one side at 0 is kept (a stock locked at a circuit has no sellers, or no buyers). The tick's totals (`tickToPatch`) are unchanged. |
| `src/core/realtime/protocol.test.ts` | `77b8a83` | `src/core/realtime/protocol.test.ts` | Test changed: new case for the all-zero reply, one side at 0 and one total alone. |

Written for the TV (not a copy):

- `src/features/watchlist/DepthPanel.tsx`: the live price (`type.body` bold) and the day's change under the header;
  the ladder's head is Buy and Sell with the day's totals over the ratio bar (the Qty, Bid and Ask head is gone to
  make the price's room); every word and number in the foreground or the muted foreground; a level row's halves
  16 dp apart, each quantity `levelQty`; the empty list's sentence.
- `src/features/watchlist/depth.ts` (`levelQty`, `LEVEL_QTY_MAX`), `layout.ts` (`DEPTH_PRICE_TEXT`, `QUOTE_GAP`,
  `DEPTH_ROWS.quote`, `LEVELS_HEIGHT`, `LADDER_HEIGHT` as the ladder's head, ratio bar and levels, `DEPTH_MIDDLE` and
  `depthHalf` in place of `DEPTH_COLUMNS` and `depthColumns`), `copy.ts` (`DEPTH_COPY.emptyList`; `qty`, `bid` and
  `ask` gone), `model.ts` (`dayChange`, shared by the tile and the panel), `useDepthPanel.ts` (the feed's state
  followed in an effect, not read in a render, so a feed that flips does not re-render the panel) and
  `WatchlistScreen.tsx` (the panel's `empty` idle state); the tests `depth.test.ts`, `layout.test.ts` and
  `watchlist.test.tsx`.
- `src/ui/tokens.ts`: `dayText`, the day's colours as text at 4.5:1 or more in both themes.
- `src/ui/tv/Focusable.tsx` (`held`: the ring and the grow stay while the focus is in what the control holds) and
  `src/ui/tv/TvTextField.tsx` (a framed box rests with a thin edge in the `outline` token inside the ring's place;
  while the box or its TextInput has the focus, the standard ring and the grow; the comments on a plain field's
  `preferred` say what it does on Android TV), with their tests.
- `src/features/chart/copy.ts`: Type to find's hints say OK types (`OK: type · Down: results`, `OK: type · Down:
  groups`, `OK: type · Back: go back`); `paneMenu.test.tsx` follows.

Not copied, on purpose: the phone's ladder shows a level's whole quantity (`fmtQty`) in a screen of its own; the TV's
third-of-the-screen panel needs `levelQty`, and the phone does not.

## The option chain's data: expiries, the chain poll and the live leg merge (milestone 3, task 7)

The option chain reads the underlying's expiries and the shown expiry's chain as the phone does, with the server's
Greeks (`with_greeks`), and merges a leg's tick into its row with the phone's `mergeLeg` and `mergeRow`. The TV
reprices nothing (TV design 5.4: the web's Black-76 engine is not in the phone's git), so the phone's repricing is left
out, and the chain's reads are the TV's own (no TanStack Query). For each path below, the tree at `77b8a83` is the same
as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`. The phone needs none of these changes: the copies are
unchanged or partial, and the test helper's `greeks` reply is the TV's, since the phone computes its own Greeks.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/market/options/schemas.ts` | `77b8a83` | `src/market/options/schemas.ts` | Unchanged (`ExpirySchema`, `OptionChainSchema`, `OptionChain`, `ChainRow`, `ChainLeg`). |
| `src/market/options/expiry.ts` | `77b8a83` | `src/market/options/expiry.ts` | Unchanged (`EXPIRY_CUTOFF_IST`, `toDdmmmyy`, `toDashed`, `expiryInstantMs`, `serverYears`, `parseOptionSymbol`, `optionsExchangeOf`). |
| `src/market/options/expiry.test.ts` | `77b8a83` | `src/market/options/expiry.test.ts` | Partial copy, with a header (kept, unchanged: "cut-offs: NFO 15:30, CDS 12:30, MCX 23:30 IST", "an expiry that is not a calendar date has no instant", "expiries convert between DD-MMM-YY and DDMMMYY", "symbols parse: NIFTY28NOV2424000CE, USDINR28NOV2483.50CE, M&M28NOV241500PE, BAJAJ-AUTO…", "what parse_option_symbol refuses does not parse", "the options exchange of an underlying, as the services derive it", "serverYears floors at 1e-4 before the cut-off and is 0 after it"; left out with its `black76` and `test/helpers/golden` imports: "expiry day after the cut-off: every spot leg is null and withGreeksChain is all null (RF 1)"). |
| `src/market/options/live.ts` | `77b8a83` | `src/market/options/live.ts` | Partial copy (`STRIKE_COUNTS`, `StrikeCount`, `DEFAULT_STRIKE_COUNT`, `CHAIN_REFRESH_LIVE_MS`, `QuoteOf`, `mergeLeg`, `mergeRow`, `underlyingOf`, `needsFutures`, with the private `roundToTick`, `legKey` and exchange sets), word for word; the header says what is left out, and the `./expiry` import names `toDdmmmyy` alone. Left out: `livePricing`, `priceRow`, `liveChain`, `chainExpiryTs`, `FORWARD_THROTTLE_MS`, `ChainPricing`, `LiveOptions`, the rate and the `@/lib/optionGreeks` import. |
| `src/market/options/live.test.ts` | `77b8a83` | `src/market/options/live.test.ts` | Partial copy, with a header (kept: the three `underlyingOf` cases unchanged; "the strike counts, the refresh and the throttle are the web page’s" without the throttle line, under the phone's name (task 8 restored it; task 7 had renamed it); "a tick replaces the LTP and the top of the book, rounded to the tick" under `describe('mergeRow')`, merging the ATM row through `mergeRow` (the call's tick, the put's leg kept as it is), its `mergeLeg` lines for a quote without depth and no quote unchanged. Left out with the repricing: the `chainExpiryTs` cases, "Greeks per leg from the mid, the forward from the ATM pair, t from the expiry", "a clock 3 minutes behind the server shortens t by those minutes", "each row priced alone equals the chain priced at once" and "an expired chain keeps the server's Greeks and forward; nothing is clamped"). |
| `test/helpers/chains.ts` | `77b8a83` | `test/helpers/chains.ts` | Changed: `chainReply(s: ChainSpec & { greeks?: boolean })`. `greeks: true` gives every leg an `implied_volatility`, `delta`, `gamma`, `theta` and `vega`, smooth in the strike and rounded as the server rounds them (IV 2 dp, delta 4, gamma 6, theta 4, vega 4), and sets `greeks_included: true`. The phone does not need it: it computes its Greeks itself. |
| `src/features/optionchain/model.ts` | `77b8a83` | `src/features/optionchain/model.ts` | Partial copy (`LadderRow`, `LadderItem`, `ladderItems`, `strikeId`, `maxOi`, `changePct`, `GREEKS`, `Greek`, `GREEK_LABEL`, `GREEK_DP`, `greekOf`, `expiryLabel`, `daysTo`, `expiryChip`, `refreshFailed`, `noStrikes`, `noExpiries`, `chainTotals`, `footerLine`), word for word, with `istTime` imported from `src/ui/clock.ts` (task 3b). New, the TV's: `chainEveryMs(live, network, open)` (30,000 ms live, `POLL_RATES.optionchain` otherwise, null while the options exchange is closed), `nearestStrike(strikes, strike)` (the first of two as near), and `EXPIRY_EMPTY_RECHECK_MS` (30,000 ms) and `expiriesStaleAt(list, at)` (task 7 fix round 1, see the `data.ts` row). |
| `src/market/options/data.ts` | `77b8a83` | `src/features/optionchain/model.ts` | Partial copy (task 7 fix round 1): `EXPIRY_FRESH_MS` and its comment, word for word. `expiriesStaleAt(list, at)` is the file's `expiriesQuery` `staleTime` rule as the time a list is read again: an empty list after the TV's `EXPIRY_EMPTY_RECHECK_MS` (30,000 ms; the phone's is "at once", on its next trigger), any other after `EXPIRY_FRESH_MS` or at the next IST midnight, whichever is first. The phone's day is the server's (`ServerClock`); the TV has no server clock and takes the device's, the 15 minutes bounding any skew. The rest of the file (`createOptionsData`, `futuresPrice`, `chain`) is not copied. |
| `src/market/optionChain.ts` | `77b8a83` | `src/market/options/target.ts` | Partial copy (`INDEX_OPTION_UNDERLYINGS`, and the private `listed`), word for word. |
| `src/features/optionchain/model.ts` | `77b8a83` | `src/market/options/target.ts` | Partial copy (`UNDERLYING`, now exported, `ChainTarget`, `DEFAULT_TARGET`), word for word. |
| `src/features/optionchain/optionchain.test.tsx` | `77b8a83` | `src/features/optionchain/model.test.ts` | Partial copy (one case, unchanged: "one live spot marks ATM, the money and its own place (ux OC-3)"); new cases for `chainEveryMs` and `nearestStrike`. |

Written for the TV (not a copy):

- `src/market/options/target.ts`'s `chainTargetOf(exchange, symbol)` and `pickerTargets(items)`, and
  `target.test.ts`: which chain the active pane's symbol and the watchlist's rows open. `chainTargetOf` stands for the
  phone's `optionChainTarget` (`src/market/optionChain.ts`) and its model's `targetOf`. The TV has no symbol master, so a
  contract's underlying comes from its symbol (`derivativeOf`, task 3b), and an NSE stock opens its chain without a
  check (the expiry read says when it has none).
- `src/features/optionchain/useOptionChain.ts` and `useOptionChain.test.tsx`: the expiries, the chain at the shown
  expiry (`with_greeks` true, `strike_count` the screen's: 3, or 9 at Tizen's Monitor size, since 10 Dec 2026), and
  its poll, a `custom` polling consumer at `chainEveryMs` while the screen is active. It stands for the phone's `src/features/optionchain/hooks/useOptionChain.ts`, `useChainFeed.ts` and
  `src/market/options/data.ts`, on TanStack Query there. It keeps `data.ts`'s freshness rule (task 7 fix round 1): the
  option chain stays open for days (keep-awake), so while the screen is active the list is read again at
  `expiriesStaleAt`, when the screen shows again with a stale list (the phone's `enabled: active`), when the options
  exchange opens, and behind the chain on Try again; the list and the chain stay on screen meanwhile. The phone needs no
  change: its `data.ts` holds the rule, and its chain re-reads a stale list each time the screen becomes active.

Not copied, on purpose: the Black-76 engine (`black76.ts`, `engine.ts`, `greeksChain.ts`, `pyRound.ts` and their tests,
and the web's `optionGreeks.ts`) and repricing (`livePricing`, `priceRow`, `liveChain`); the phone's chain screen and
its components (Task 8 writes the TV's); the rest of the phone's `model.ts` (the order ticket's `legTicket`,
`ticketPrice` and `ticketCaption` are never copied).

## The option chain screen at TV size, from the bottom row (milestone 3, task 8; nothing copied)

The option chain screen, `/optionchain`, reached from the chart's bottom row (ruling M3-R1): the header, the expiry
row, the ladder of 21 strikes with the spot's row windowed 7 rows at a time, the footer, the hint line, and the
underlying picker. OK on a leg opens it in the chart's active pane, the grid kept (ruling M3-R2). Nothing was copied
from the phone in this task: the screen and its parts are written for the TV over task 7's copies (the model, the
schemas, the leg merge). The phone needs none of it.

Written for the TV (not a copy):

- `src/features/optionchain/OptionChainScreen.tsx` (the phone's `src/features/optionchain/screens/OptionChainScreen.tsx`
  and `components/ChainHeader.tsx`): the header with the live spot (mode 2 on `underlyingOf`), the column head, the
  windowed ladder whose focus is kept as a strike and a side through refreshes, the one-button problems, the footer,
  Back (the picker first) and keep-awake (`openalgo-tv-option-chain`).
- `src/features/optionchain/StrikeRow.tsx` (the phone's `components/StrikeRow.tsx`): a call half, the strike and a
  put half, each half holding its leg's mode-1 quote with no polling consumer and merging its tick (`mergeLeg`) only
  while the feed is live; `memo`'d on plain props. Also the spot's row and the loading frames.
- `src/features/optionchain/ExpiryRow.tsx` (the phone's `components/ExpiryPicker.tsx`): the expiries as dense pills
  with the phone's `expiryChip`, in a focus guide whose destination is the shown expiry.
- `src/features/optionchain/UnderlyingPicker.tsx` (the phone's `components/UnderlyingPicker.tsx`): a side panel that
  keeps the focus while open, a framed search field over a windowed list of at most 50 rows (the index underlyings,
  then the shown web watchlist's), searching as the symbol search does.
- `src/market/instruments/useSymbolSearch.ts` and its test: moved out of the TV's own `SearchScreen.tsx` (400 ms after
  the last change, the search before aborted, at most 50 distinct rows), which now uses it with no change to what it
  shows; the phone's searches are its screens' own.
- `src/features/optionchain/copy.ts`, `layout.ts`, `cells.ts` and the tests `layout.test.ts` and
  `optionchain.test.tsx`; the route `src/app/(app)/optionchain.tsx`; `src/features/chart/away.ts` (the routes the
  chart opens over itself); `src/ui/tv/rowWindow.ts`'s `firstShownAround` (a heading or the spot's row beside the
  focused row is shown with it, so Up or Down at the window's edge reaches the next row).
- TV files changed: `src/features/chart/ChartScreen.tsx` (Option chain on the bottom row; Settings through `openAway`
  and its guard; the row's hint offers Left/Right only while another button can take the focus), `copy.ts`
  (`CHART_COPY.optionChain`, `toolHint`, the grid's "Down: watchlist and tools", the pane's hint in the app's own form),
  `SearchScreen.tsx` (on `useSymbolSearch`), `scripts/no-orders.test.mjs` (`src/features/optionchain` scanned; the
  option and GTT order routes added), and `src/features/optionchain/useOptionChain.ts` (from task 7's review: a read
  that is out survives a change of the poll's rate, superseded reads are aborted, a failing refresh logs its first
  failure and its recovery, the poll registered again reads at once when its last read is stale, and a re-read during
  the server's morning rebuild keeps the shown list). The phone's hooks run on TanStack Query, which aborts and keeps
  as it should; its list re-read could meet the morning rebuild too, which this task leaves to the phone's own
  review.

Not copied, on purpose: the phone's `components/LegSheet.tsx` and the ticket parts of its `model.ts` (the TV places no
order), and `components/ChainSkeleton.tsx` (the TV shows its real layout while it loads instead).


## The option chain's finishing fixes (milestone 3, task 8b; nothing copied)

From task 8's review. Nothing was copied from the phone. One shared file changed: `src/ui/tokens.ts` gains the TV's
own `ladder` group (the in-the-money fill, the ATM strike's fill and words, and the ladder's rise and fall shades,
each checked for contrast in light and dark); the phone's `light`, `dark` and `trade` groups are unchanged, and the
phone needs none of it (its option chain draws its own rows).

TV files changed (written for the TV): `src/features/optionchain/StrikeRow.tsx` (a half's cells are one memoised
element and its handlers are kept, so a tick renders the half alone: Animated keys its props by an array child, and an
array new each tick set the half's ref again and rendered the screen; the `ladder` colours), `OptionChainScreen.tsx`
(a D-pad move spends a new chain's ATM ask; the ATM leg is the put when the strike lists no call; the header's and an
expiry's hints name Down only for what it reaches; Underlying gives up width), `ExpiryRow.tsx` (one destinations array
while the shown pill stays), `copy.ts` (`DownTo`, the hints as functions of it), `layout.ts` (`HEADER`),
`useOptionChain.ts` (an empty re-read never replaces a list with expiries; a list without the shown expiry replaces it
only after its cut-off, or on Try again), `src/market/instruments/useSymbolSearch.ts` (`submitSearch`: the keyboard's
Done searches again after a failed search), used by `src/features/chart/SearchScreen.tsx` and `UnderlyingPicker.tsx`.
The phone's list re-read could meet the empty or partial lists of the server's morning rebuild too (task 8 noted it);
left to the phone's own review.

## The final review's fixes (milestone 3, `08ffe70`) and its leftovers (task 9a)

Nothing was copied from the phone. The shared files changed, and whether the phone needs each change. For each path
below, the tree at `77b8a83` is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`.

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/core/realtime/protocol.ts` | `77b8a83` | `src/core/realtime/protocol.ts` | `08ffe70`: `depthRestToPatch` and `multiquoteToPatch` take `{ closed }`; closed (the symbol's market is shut), a 0 total, volume or OI is dropped field by field, so a broker's zeros after the close never replace the day's values; in session one side at 0 stays (a stock locked at a circuit). The phone needs the same change. |
| `src/core/realtime/protocol.test.ts` | `77b8a83` | `src/core/realtime/protocol.test.ts` | `08ffe70`: test changed: new case "closed: each total, the volume and the OI of 0 are not sent, field by field; in session they are". |
| `src/core/realtime/polling.ts` | `77b8a83` | `src/core/realtime/polling.ts` | `08ffe70`: the quotes and depth polls pass `closed` (`isExchangeOpen` for the result's exchange, at the answer's time). The phone needs the same change. |
| `src/core/realtime/polling.test.ts` | `77b8a83` | `src/core/realtime/polling.test.ts` | `08ffe70`: test changed: new case "closed: zero totals, volume and OI from a poll keep the values the store holds". |
| `src/features/watchlist/api.ts` | `77b8a83` | `src/features/watchlist/seed.ts` | `08ffe70`: a key counts as seeded only while the tick store holds its quote or a read for it is out, so a row that comes back after the store let its quote go (60 s off screen) is read again. Task 9a: the seed passes `closed` to `multiquoteToPatch` by the result's exchange, as the quotes poll does (a screen that comes back to the front after the close re-seeds its tiles, and a broker's volume of 0 then wrote over the day's Volume). The phone needs the `closed` change too: its `useSeedQuotes` calls `multiquoteToPatch(r.data)` the same way, once its `protocol.ts` takes `closed`. Task 9a also: a key that multiquotes answers with no data (`data` null or left out) counts as read while its tile is mounted and until it has been off screen for `SEED_NO_DATA_MS` (the store's 60 s), instead of being read again at every move of the window. The phone needs none of that: it reads the whole list once a focus, and its unknown-symbol set keeps symbols it cannot read. |

Written for the TV (not a copy), in task 9a: `src/ui/tv/TvTextField.tsx` (`onTyping` says whether the TV keyboard is
up, from OK to Done, Back's `keyboardDidHide` or the next D-pad key or OK that reaches the app, for a framed field and
a plain one), `src/features/chart/SearchScreen.tsx` and `copy.ts` (`SEARCH_HINT.fieldTyping`),
`src/features/optionchain/OptionChainScreen.tsx` (the ATM focus rule holds whichever of a key and its focus the app
hears first), `src/features/watchlist/layout.test.ts` (the stats cell measures the Volume as `fmtQty` writes it), and
`test/helpers/fakeKeyboard.ts`. Task 9a fix round 1: the owner's TV never sends `keyboardDidHide` (its Gboard for TV
floats over the app), so the next D-pad key or OK is how the app learns the keyboard went, and the three typing hints
name both of Back's steps, true until then: `HINT_COPY.findTyping` and `SEARCH_HINT.fieldTyping` in
`src/features/chart/copy.ts` (a file that also holds sentences from the phone's `useChartSetupNote.ts`; these hints
are the TV's own, and the phone needs none of it) and `CHAIN_HINT.pickerTyping` in `src/features/optionchain/copy.ts`;
`test/helpers/textWidth.ts` gained `textWidthAtMost` to measure them against the hint line.

## The owner's-TV check of `08ffe70` (milestone 3, task 9b)

Nothing was copied from the phone, and no shared file changed in code. The ledger's `protocol.ts` row in the first table
now names task 6b's `depthRestToPatch` change, which its test row already named (from task 9a's review).

Written for the TV (not a copy): `src/ui/tv/focusAsk.ts` (a focus ask made again every 100 ms until the view it asks
reports the focus, up to 1.5 s) and `src/ui/tv/requestTVFocus.ts` (react-native-tvos's `requestTVFocus` on a mounted
view); `src/features/chart/ChartScreen.tsx` (back to the chart the place is asked as it is, never made again, with the
safety net and a hint line that names no place until a focus report; the file's page lifecycle from the phone's
ChartScreen is unchanged), `TopBar.tsx` (the symbol gives up width first; blur and view reports), `ChartToolbar.tsx`,
`PaneOverlay.tsx`, `PaneNotice.tsx` and `SyncNote.tsx` (blur and view reports), `PaneMenu.tsx` (a row's label is never
cut, its value one line), `copy.ts` (`HINT_COPY.none`; the search field's hints name OK: TV-only sentences in a file
that also holds the phone's chart sync sentences); `src/features/optionchain/OptionChainScreen.tsx` and `ExpiryRow.tsx`
(Menu gives the shown expiry's pill the focus; the focus-then-key window starts once the focus is drawn) and
`src/features/watchlist/WatchlistScreen.tsx` (Menu gives the shown list's tab the focus). The phone needs none of it:
it has no remote focus, no top bar of pills and no Menu key.

## The owner's-TV check of `92d171e` (milestone 3, task 9c)

Nothing was copied from the phone, and no shared file changed. Written for the TV (not a copy):
`src/dom/chart/paneFit.ts` (each cell's study panes at least their least plot, 64 CSS px or what their levels on a
declared range ask (RSI 110), beside a price pane of half the chart, folding the farthest to one line, or the price
pane alone, and the web's weights and folds kept in the snapshot) and
`src/dom/chart/statusFit.ts` (the widget's info line leaves out whole items from its least useful end rather than cut a
number), with their tests; `src/dom/chart/grid.ts` fits each cell's panes and info line and keeps the web's pane
weights in the snapshot; `src/dom/chart/GridDom.tsx` carries the info line's rule. The phone needs none of it: its
chart page shows one chart the screen's height, with the widget's status line off (`statusline: false` in its
`widgetOptions.ts`).

## The owner's-TV check of `432568b` (milestone 3, task 9d)

Nothing was copied from the phone, and no shared file changed in code. Written for the TV (not a copy):
`src/features/chart/copy.ts` (`paneHint` and `gridHint`'s `full`: a full-screen pane's hints name what Back does there,
"Back: done" inside it and "Back: all panes" on it; TV-only sentences in a file that also holds the phone's chart sync
sentences) and `src/features/chart/ChartScreen.tsx` (the hint line asks for them while the focused pane is maximized in
a grid of more than one). The phone needs none of it: it has no remote, no grid of panes and no hint line.

## 0.1.1: new panes follow the grid lines shown, and Down from the top bar returns to the active pane (nothing copied)

From the owner's TV on 3 Dec 2026. Nothing was copied from the phone, and no shared file changed in code. Written for
the TV (not a copy): `src/dom/chart/grid.ts` (without a TV choice, the web's grid lines as the page found them are the
lines ready says; a pane that disagrees with them as the page is built takes them, and so does each pane a layout
makes or brings back; `gridOptions.ts`'s comment says so), `src/features/chart/gridStore.ts` (`gridLinesOn` is null
before ready with no TV choice; a ready that does not say is the library's lines), `copy.ts` (`TOOL_COPY.gridLines(null)`
is plain "Grid lines", and `topBarHint` names the line's Reload or Sync now as Down's place while one shows; TV-only
sentences in a file that also holds the phone's chart sync sentences), `ChartToolbar.tsx`, `TopBar.tsx` (each button
names the home pane's overlay, or the line's button, as its native Down), `PaneNotice.tsx` and `SyncNote.tsx` (Reload
and Sync now name the active pane's overlay as their native Down and hand their view to the screen), `remote.ts`
(`askPane`), `ChartScreen.tsx` (the top bar's `down`, Down's focus ask and the top bar's hint) and
`src/ui/tv/TvButton.tsx` (`nextFocusDown`). The phone needs none of it: it has no remote, no top bar of buttons and no
Grid lines tool.

## Chart backfill and live candles

Owner, 3 December 2026: the re-backfill and the realtime aggregation of OpenAlgo web's /trading replicated exactly,
the same way on the TV and the phone (`frontend/src/lib/trading/terminal.ts` at openalgo-watchlists `8ea3b6256`,
openalgo-charts 2.7.5). The phone is the source: its `fix/chart-backfill` has the fix, `2ac762a` (fix(chart): build
and repair candles as OpenAlgo web's /trading does), and `574752f` (fix(chart): the TV's guard test and ISO ltt, as the
web parses it). The files were first copied from that branch's working tree on 3 December 2026, before the phone's
review fixes; on 4 December each was diffed against `574752f`, hunk by hunk, and made the same again: the candles
connect only to a load (or the first refresh) with bars; the widget's own document listener shows a data owner only
while native shows the chart, and nothing swallows the event; the runReconcile guard has its own test; an untimed tick
goes to the page at the time native took it; and an `ltt` given as an ISO string is read by `Date.parse`, as the web
reads it. The commit column names the phone's last commit to each file. It ships in 0.1.1, merged with the two fixes
above (`grid.ts` holds both).

What the two apps now share: the widget's feed is history only (OpenAlgo web's `OpenAlgoDataFeed` behind the
10-minute warm-load cache, with no stream); the page has one socket (`liveSocket.ts`, openalgo-charts' `OpenAlgoWsFeed`
over native's emulation, subscriptions counted per mode, symbol and exchange); each chart builds its candles with the
library's `CandleBuilder` from every tick at the tick's own time and pushes them into its controller, which repairs
the tail on the web's poll (30 s), bar-close repair (2.5 s, then two retries 5 s apart) and gap repair; the forming
bar after a refresh is `builder.reconcile`'s; the socket's open and native's `FEED_OPEN` reseed and refresh at once;
being shown again refreshes once, and the widget's own document listener shows the data owner only while native shows
it (`liveCandles.ts`). Native sends a chart host one frame per tick (`everyTick`), each at its market time or else the
time native took it, and `FEED_OPEN` when the app's feed is live again (`feedOpen`).

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `src/dom/chart/liveSocket.ts` | `2ac762a` | `src/dom/chart/liveSocket.ts` | Unchanged. |
| `src/dom/chart/liveSocket.test.ts` | `2ac762a` | `src/dom/chart/liveSocket.test.ts` | Unchanged. |
| `src/dom/chart/liveCandles.ts` | `2ac762a` | `src/dom/chart/liveCandles.ts` | Unchanged. The TV calls its `setLive` (a pane behind a maximized one) and gives its `setVisible` a pane's shown (the screen showing and no other pane maximized); the phone gives it native's `chart.visible` and never calls `setLive`. |
| `src/dom/chart/liveCandles.test.ts` | `574752f` | `src/dom/chart/liveCandles.test.ts` | Test changed: `LOADING` comes from `./gridOptions` (the phone's `./widgetOptions`), the one line that differs; the TV's differs only in `maxBars` (10,000), which no case reaches. The phone took the TV's case (a new load started in a refresh's own publish gets no bar of the old interval) in `574752f`. |
| `src/dom/chart/calendars.ts` | `2ac762a` | `src/dom/chart/calendars.ts` | Unchanged (`calendarOf`, the calendar in force, read at each tick). |
| `src/core/realtime/tickStore.ts` | `2ac762a` | `src/core/realtime/tickStore.ts` | Unchanged (`ticksOf`: every priced put until the flush, at most 256). |
| `src/core/realtime/tickStore.test.ts` | `2ac762a` | `src/core/realtime/tickStore.test.ts` | Unchanged. |
| `src/core/realtime/useScreenActive.test.tsx` | `2ac762a` | `src/core/realtime/useScreenActive.test.tsx` | Unchanged. New on the TV: the shared `useScreenActive.ts` (above) drives the TV's `grid.visible`, the page's tab hidden and Android TV sleep. |
| `src/core/realtime/protocol.ts` | `574752f` | `src/core/realtime/protocol.ts` | The phone's hunks, in the TV's modified copy: the frame's `last_trade_time`, `exchange_timestamp` and `timestamp`, `ltt` read as the other three (a number, a numeric string or an ISO string), the patch's `tickTime` (epoch ms, the first of those and `ltt`, openalgo-ws.ts:254-273) and `tradeQty` (`last_trade_quantity ?? ltq`), and `Quote` without them. The rest of the diff is the TV's earlier differences (no order stream; a closed market's zeros). |
| `src/core/realtime/protocol.test.ts` | `574752f` | `src/core/realtime/protocol.test.ts` | The phone's three new cases (the tick times, the traded quantity, an ISO `ltt`), in the TV's modified copy. |
| `src/dom/gateway/wsEmulation.ts` | `2ac762a` | `src/dom/gateway/wsEmulation.ts` | The phone's hunks (`everyTick` with an untimed tick at the time native took it, `feedOpen`, `tickData`, `watchFeed`), in the TV's modified copy (no order stream, so its bridge import has no `Inst`, and no `MAX_TOOL_SYMBOLS`). |
| `src/dom/gateway/wsEmulation.test.ts` | `2ac762a` | `src/dom/gateway/wsEmulation.test.ts` | The phone's `every tick, for the chart` cases, in the TV's modified copy (its `setup` has no `orderFilter` or order bus). |
| `src/dom/bridge/protocol.ts` | `2ac762a` | `src/dom/bridge/protocol.ts` | `FEED_OPEN` only, after `GRID_TOPICS`. The phone's `CHART_TOPICS.visible` is not copied: the TV's page has `grid.visible`. |
| `src/dom/chart/feeds.ts` | `2ac762a` | `src/dom/chart/feeds.ts` | `OpenAlgoDataFeed` behind `withBarCache`, as the phone's; the TV keeps `BAR_CACHE_SIZE`, its own header and the feed's name (`history`, the phone's `rest`), and has no `withFirstLoadWindow` (its first-load window is `paneFeeds.ts`'s), so it returns `{ cached }`. |

Written for the TV (not a copy):

- `src/dom/chart/grid.ts`: one page socket for every pane (`createLiveSocket`), each pane's live candles attached with
  its load watch and disposed with it; `applyLive` gives each pane `setLive` and `setVisible` (shown: the chart screen
  showing and no other pane maximized). The session poll gate of task 7b is gone (a pane polls every 30 s while shown,
  in session or not, as the web; its cause, a pre-open candle, no longer forms because the builder has no bucket
  outside the session); the countdowns and `lookAgain` stay, `lookAgain` armed only while the chart screen shows
  (nothing waits in the background; shown again, the page looks at once). The `onVisibility` swallow is gone: each
  pane's candles keep its data owner hidden while the pane is not shown, so the document's visibilitychange reaches
  every listener (each widget's saves on hiding, its bottom bar's clock). `statusFrom` keeps its rules and adds one
  for the polls outside the session: a refresh that fails while the market is closed is not a problem once one after
  the close answered for that load (`sessionRanBetween`), so a TV left on overnight shows no Reload when the owner's
  server ends its broker session at 03:00 IST. Its header maps the web's tab visibility, socket reopening and 4 s
  quote fallback to the TV's `grid.visible` (Android TV sleep), `FEED_OPEN` and native's own polling.
- `src/dom/chart/paneFeeds.ts`: history only. The live hold (`setLive`, `setAllLive`, `holding`), the session filter
  (`inSession`, `onLiveBar`) and `subscribeDepth` are gone; `firstLoadFrom` and `emptyReply` stay.
- `src/dom/chart/sessions.ts`: `barInSession` is gone; `sessionRanBetween` is new.
- `src/features/chart/useGridGateway.ts`: `everyTick: true` and `feedOpen: true` on the grid's emulation.
- Tests: `grid.test.ts` (the page socket's subscriptions, FEED_OPEN, a pane maximized and restored, two panes on one
  instrument, two panes on one symbol at two exchanges, a pre-open tick, the forming bar after a poll, a study after a
  repair, a failed refresh after the close with and without an answer since the close, the document's visibilitychange
  heard while the chart screen is hidden, no look at the sessions armed while it is hidden), `paneFeeds.test.ts`,
  `sessions.test.ts`, `chart.test.ts` (`feeds`) and `gateway.test.ts`.

The phone needs none of the TV-only changes above (it has one chart, no `paneFeeds.ts` and no session gate). Every
copied file is the phone's; a later change to one of them goes back to the phone first.

## The Google Play App Bundle (0.1.2)

The owner approved releasing the TV on Google Play as 0.1.2: 0.1.1's app, with the Play App Bundle (AAB) CI builds
next to the APK. The phone's Play build came in openalgo-mobile `55cc834` (feat(release): a Play build (AAB, no GitHub
update check) next to the GitHub APK); the files below are copied from its `main` at `8d9d58e`, and none of them
changed there after `55cc834`. The TV has one build, so the phone's Play and GitHub split is not copied: no
`OPENALGO_DISTRIBUTION`, no `extra.distribution` and no check of the bundle's embedded app config (`appDistribution`,
`APP_CONFIG_ENTRY`). The TV's version code is fixed in `app.config.ts` (0.1.2 is 3), not the run's `BUILD_NUMBER`, so
CI checks the AAB's version name and code against the app's config, as the TV's APK check does. The TV's
`release-check.mjs` still takes an APK only (the phone's also takes an AAB): CI's check of the release-key AAB is the
Play upload's check (design section 12, step 7).

Whole files:

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `scripts/check-aab.mjs` | `8d9d58e` | `scripts/check-aab.mjs` | The header names the TV's checks (Play's review of a TV app; the version from the app's config; the owner's TV's 32-bit libraries); the code is unchanged. |
| `scripts/lib/aab.mjs` | `8d9d58e` | `scripts/lib/aab.mjs` | `readBundle` reads no embedded app config (no `appConfig`, no `APP_CONFIG_ENTRY` import); the header names `check-aab.mjs` alone. |

Parts, copied into files the TV already had:

| Mobile path | Mobile commit | TV path | What changed |
|---|---|---|---|
| `scripts/lib/release.mjs` (the App Bundle half) | `8d9d58e` | `scripts/lib/release.mjs` | `PLAY_MIN_TARGET_SDK`, `jarSignerSha`, `jarVerified`, `bundleManifest`, `bundleLibAlignment`, `PAGE_16K`, `ABIS_16K`, `elfSegments`, `elf16kProblem`, `checkLines` and `check16k` as the phone's (`bundleManifest`'s attribute reader is the module's `xmlAttr`, which `tvManifest` shares). `checkBundle` has no `appConfig` and no distribution line, and adds four lines from `tvManifest` (new): `android.software.leanback` required (Android's default when `android:required` is left out), `android.hardware.touchscreen` declared not required, an activity or alias whose MAIN intent filter has the LEANBACK_LAUNCHER category, and a banner on that activity or the application. Not copied: `APP_CONFIG_ENTRY`, `appDistribution`, `releaseAabName`. New: `configVersion` (the app config's package, version and version code, which `configBadgingLine` now uses and the AAB's verify step reads). |
| `scripts/release.test.mjs` (the App Bundle cases) | `8d9d58e` | `scripts/release.test.mjs` | The phone's `zip`, keytool and jarsigner captures, bundle config captures, ELF fixtures, `fakeJdk`, `fakeZipalignSdk`, and the `jarSignerSha`, `jarVerified`, `bundleManifest`, `bundleLibAlignment`, `elfSegments`, `elf16kProblem`, `check16k` and `checkBundle` cases, with the TV's manifest (`MANIFEST_012`: bundletool's dump of the AAB CI built for 0.1.2, version code 3, in run 47989968212) and its ABI order. Not copied: the distribution, app config and release-check AAB cases. New: `tvManifest` and the TV lines' failures (leanback off or missing, touchscreen required or missing, no LEANBACK_LAUNCHER, one without MAIN or on a service, no banner; a banner on the activity, an alias and a left-out `android:required` pass), a 64-bit-only bundle failing the ABI check, check-aab's own run, `configVersion`, the verify step reading the version from `expo config` (never a run number), the one Gradle run with `aab` "true", the step order, and the TV's targetSdk (react-native-tvos's 36, which `app.config.ts` does not override) at Play's floor. |
| `.github/actions/android-build/action.yml` (the `aab` input, the build step's AAB, Download bundletool, Verify and rename AAB, Upload AAB) | `8d9d58e` | `.github/actions/android-build/action.yml` (the TV's own, since `e2191e4`) | The build step is "Build release APK and AAB": one Gradle run builds `assembleRelease` and, with `aab` "true", `bundleRelease` (the phone runs Gradle twice, `OPENALGO_DISTRIBUTION=github` then `play` with `--no-configuration-cache`, for its Play-only config). Download bundletool is unchanged (1.18.3, its SHA-256). The verify step takes the version and version code from `expo config` through `configVersion` (the phone's: `package.json` and `BUILD_NUMBER`), names the bundle `openalgo-tv-<version>-<sha7>.aab` (`-debugkey.aab` without the keystore) and heads its summary "Android TV App Bundle (release key, Google Play)". The artifact is `android-tv-aab` (the phone's `android-aab`). |
| `.github/workflows/ci.yml` (`aab: "true"`) | `8d9d58e` | `.github/workflows/ci.yml` | In the `android-tv` job; its comment names `android-tv-aab`. |

The phone needs none of the TV's changes: its manifest is a phone's (no leanback, no LEANBACK_LAUNCHER), its version
code is the run's `BUILD_NUMBER`, and its two builds need its two Gradle runs.

## Expired futures show as their index (nothing copied)

Contributor, 10 Dec 2026: "swap expired futures for the index automatically". Nothing was copied from the phone, and no
copied part changed. Written for the TV (not a copy): `futureOf` in `src/market/instruments/derivative.ts` (a
future's underlying and expiry, by the same symbol pattern as `derivativeOf`); `spotOfExpiredFuture` in
`src/market/options/target.ts`, beside that file's copied `INDEX_OPTION_UNDERLYINGS` and `listed`, which are
unchanged; `withoutExpired` in `src/core/chartsync/projectGrid.ts` (the grid projection is the TV's own; the copied
`instrumentKey` and `widgetInstrumentKey` are unchanged); and `deskWithoutExpired` in
`src/features/chart/tvDesk.ts`, applied where a page takes its desk (`useGridPage.ts`). The phone shows the web
layout's first chart through its own `project.ts`, not checked here for expired futures; whether it wants the same
rule is the owner's call.

## Samsung: chart sync's files kept between opens, and the TV's model (nothing copied)

Contributor, 10 Dec 2026: "fix items 1 and 2", after a review of what the Samsung build lacked against Android.

- **Chart sync's files.** On Android they are files (`bindings.ts`, expo-file-system), so the web's chart setup and
  its modules are there at the next app open. On web they were in memory only. Written for the TV (not a copy):
  `src/core/chartsync/storedFiles.ts` keeps them in memory and writes each change through to a store that outlives
  the app, read into memory before the first call answers; `src/core/chartsync/bindings.web.ts` gives it IndexedDB.
  A write the store refuses lasts the app open and deletes the store's older file. The copied `memoryFiles.ts`
  exports its key as `fileKey` (above); the copied `files.ts` and `bindings.ts` are unchanged.
- **The TV's model.** Android sends `OpenAlgo TV (<model>)` from expo-device; a Samsung TV's browser names no model.
  Written for the TV: `src/core/auth/bindings.web.ts`, in place of the copied `bindings.ts` on web, with the same
  browser calls and the model from `webapis.productinfo.getRealModel()` (the `productinfo` privilege in
  `tizen/app/config.xml`). The copied `bindings.ts` and `deviceName.ts` are unchanged.

The phone needs none of it: it is Android and iOS only.
