# OpenAlgo TV on Samsung Tizen: design

**Status:** draft; decisions D2 and D5 need the owner's OK · **Date:** 2026-12-09 · **Branch:** `feat/tizen`

## 1. Intent

Run OpenAlgo TV on Samsung's Tizen TVs and smart monitors, with the same screens, sign-in, chart sync, watchlist,
option chain and product rules as on Android TV (the main design, `2026-11-30-openalgo-tv-design.md`). The first
device is a contributor's Samsung Smart Monitor M7 43" (LS43BM700U, the 2022 M70B).

## 2. What is built: a .wgt, not a .tpk

Samsung's Tizen TVs install web apps (`.wgt`: HTML, CSS and JavaScript run by the TV's Chromium-based engine) and
.NET apps (`.tpk`). Native C apps are not open to third parties on TV. A `.tpk` would mean rewriting the app in C#.
OpenAlgo TV is React with a web chart page, so it becomes a `.wgt`.

## 3. Decisions

- **D1. The target engine** (Claude's call, from the device). The M70B runs Tizen 6.5, whose engine is Chromium 85
  (Samsung's web engine table). The bundle targets Chromium 85. openalgo-charts 2.7.5 uses optional chaining and `??`
  (Chromium 80+), so it runs as it ships. `Array.prototype.at`, `structuredClone`, `Object.hasOwn` and
  `AbortSignal.timeout` are missing in Chromium 85 and are polyfilled wherever the bundle uses them, as are
  `AbortSignal.prototype.throwIfAborted` and canvas `roundRect`, which the chart page calls (found on the M70B,
  T2 task 7). CSS `inset` (Chromium 87) is written as its four sides.
- **D2. The token store** (contributor, 2026-12-09: "Tizen Key Manager"; it rewords a CLAUDE.md security rule, so it
  needs the owner's OK). On Tizen the device token and refresh token live only in the Tizen Key Manager
  (`tizen.keymanager`). From Tizen 3.0 the Key Manager needs no privilege, and an app must not declare one. The
  rule becomes "only in the platform's secure store: the Android Keystore through expo-secure-store on Android, the
  Tizen Key Manager on Tizen". Everything else in the rule holds: never in the chart page, a bridge message, a log, a
  crash report, a test snapshot or a backup.
- **D3. One codebase, exported for web** (Claude's call). `expo export --platform web` builds the app unchanged
  today (4.7 MB, 9 Dec 2026), but the build would not run: react-native-web has no `TVFocusGuideView` and no
  `useTVEventHandler`, its `BackHandler` is a stub that logs an error, and it ignores `nextFocus*`,
  `hasTVPreferredFocus`, `trapFocus*` and `requestTVFocus`. Twenty-two files (about 7,000 lines) use them. On web,
  `react-native` resolves to a TV layer that re-exports react-native-web and adds those APIs over one
  spatial-navigation engine with the Android focus engine's behaviour (the nearest focusable in the key's direction;
  `nextFocus*` first; focus guides with destinations, auto focus and traps; preferred focus). It also maps the
  remote's keys (below). Screens keep their code, and the Android build is unchanged. The other approach, a separate
  Tizen UI over `src/core`, would rebuild every screen and keep two UIs in step.
- **D4. The chart page stays isolated** (Claude's call). On web, Expo renders a `'use dom'` component inline, in the
  same JavaScript context as the code that holds the token. That breaks the rule that the page holds no token. On
  Tizen the page runs in an `<iframe sandbox="allow-scripts">` (an opaque origin: no access to the app, its storage
  or its tokens) and talks to the app by `postMessage` only, with the same zod-checked bridge messages. The page is
  the one the Android export builds. A sandboxed frame cannot load `file:` scripts (desktop Chrome: "Not allowed to
  load local resource", 9 Dec 2026), so the page's scripts are inline in its `srcdoc`. The app's content security
  policy allows those scripts by their SHA-256 hashes, which the build computes, and nothing looser: no
  `unsafe-inline`, no `blob:`, no workers. The probe checks this on the TV (section 5).
- **D5. Distribution** (needs the owner's OK). CI builds an unsigned `.wgt`. A trader installs it with Apps2Samsung
  (Custom WGT / TPK, or `apps2samsung-cli install <wgt> --tv <ip>`). Apps2Samsung signs the package with a Samsung
  certificate made from the trader's own Samsung account for their TV, with the TV in Developer Mode. There is no
  Samsung store listing. The release process gains the `.wgt` and its `.sha256` beside the APK.
- **D6. Screen size** (contributor, 2026-12-09: "add the Monitor layout"). Samsung gives a web app 1920x1080 CSS px on
  HD and UHD models alike; there is no 4K plane. Settings, on Tizen only, offers Screen size: TV (the default, the
  960x540 layout at 2x, for a room) or Monitor (laid out at 1920x1080 at 1x, for a desk). The choice is kept in
  the app's `localStorage` (`oa.screen`), set before the first render, and not written to the server; a switch
  restarts the app. The watchlist, laid out by arithmetic for 960x540, keeps that design scaled to fill on Monitor.
  The option chain lays out at Monitor's size (contributor, 2026-12-10: "20 rows, both views"): its ladder takes the
  height the other rows leave, 20 strikes, and each side shows the Greeks and the prices together, so it has no
  view to switch. It asks for 9 strikes either side (contributor, 2026-12-10): the 19 strikes and the spot's row fill its
  20 rows. At TV size on Samsung the option chain uses the screen's width (contributor, 2026-12-10: "the option
  chain can use the full page width available"): a monitor shows the whole picture, so the chain keeps 8 dp of the
  48 dp side safe area, and each column widens by the same 12 dp (80, 80, 106 and 106 dp), still 7 rows and 3
  strikes either side. Other screens keep the safe area. Android TV is unchanged.

**On Tizen, by area:**

| Area | Android TV | Tizen |
|---|---|---|
| Remote keys | `useTVEventHandler` key downs | `keydown`: arrows 37 to 40, OK 13, Back 10009; Play/Pause 10252 and Channel Up/Down 427/428 registered with `tizen.tvinputdevice` |
| Back on the first screen | Android leaves the app | `tizen.application.getCurrentApplication().exit()` |
| Keep the screen awake | expo-keep-awake | `webapis.appcommon.setScreenSaver(off)` while a chart shows |
| Chart sync's files | expo-file-system | in memory and in IndexedDB (`storedFiles.ts`), so the web's setup and its modules are there at the next app open (contributor, 2026-12-10); without IndexedDB, in memory only |
| The model in the device name | expo-device | `webapis.productinfo.getRealModel()`, with the public `productinfo` privilege (contributor, 2026-12-10) |
| Text entry | Gboard for TV | Samsung's on-screen keyboard over `<input>` |
| Layout | 960x540 dp inside the safe area | TV: the same 960x540 layout, scaled to the engine's 1920x1080 CSS px; Monitor: laid out at 1920x1080 (D6) |

## 4. What the server must allow

- **Device sign-in on.** The server used for the first device (an HTTPS OpenAlgo on the internet) answered
  discovery with `device_sign_in: false, reason: turned_off` until its owner turned it on under Admin, Device
  sign-in (9 Dec 2026). Its discovery now names device sign-in, `chart_sync`, `watchlists` version 1 and the live
  feed at `wss://<host>/ws`; its `openalgo_version` "2.0" is web, not Desktop.
- **Cross-origin reads: no server change.** A packaged app's requests carry `Origin: file://`, and the same server
  sends no `Access-Control-*` header, on a GET or on a preflight (an `OPTIONS` with `Authorization` requested
  answers 200 with none). The probe on the M70B read every reply all the same (section 5's results): Tizen's engine
  does not apply CORS to a packaged app with `<access origin="*">`. OpenAlgo needs no change. The config keeps
  that access element.
- **The live feed** over `wss://<host>/ws` for an HTTPS server, `ws://<host>:8765` on the LAN, as on Android.

## 5. The probe (milestone T0)

A small `.wgt` (`tizen/probe`) answers the unknowns on the device before the app is ported. It holds no token: the
bearer it sends and the value it stores are random, made as it runs. Build it with OpenAlgo's address, then install
it with Apps2Samsung:

```
node scripts/tizen-probe.mjs https://<openalgo-host>
```

| Row | What it decides |
|---|---|
| Web engine, Tizen, App URL scheme | D1's target, and whether the app's pages are `file:` |
| ResizeObserver to crypto.subtle; Newer APIs; IST time zone | what the bundle must polyfill; candles bucketed in IST |
| Key Manager | D2: save, read back and remove a random value |
| Sandboxed frame, inline script / from a file | D4: the chart page's frame runs, and cannot reach the app or its storage |
| Discovery GET, Form POST, Bearer GET (preflight) | section 4: whether the engine lets the app read OpenAlgo's replies, and if not, whether CORS is the reason |
| WebSocket | the live feed opens from the TV |
| Registered keys, Last key | the remote's key codes reach the app |

**Results on the M70B** (LS43BM700U, firmware T-NKLBWWC-1740.1, 9 Dec 2026, the contributor's photo of the probe):

- **Engine:** Tizen 6.5, Chromium 85.0.4183.93, `file:` pages, 1920x1080 CSS px at 1x, a JS heap limit of 386 MB.
  The agent names no Chrome: `(KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36`. Nothing in `src/` reads
  the agent, and openalgo-charts reads it only to tell a Mac's modifier keys. ResizeObserver, AbortController,
  TextEncoder, WebSocket, `Promise.allSettled`, localStorage, IndexedDB, WebGL, `crypto.subtle` and the IST time
  zone are there. `Array.prototype.at`, `structuredClone`, `Object.hasOwn` and `AbortSignal.timeout` are missing, as
  D1 expected.
- **D4 holds:** the sandboxed frame with its script inline ran, could not reach the app's document or storage, and
  posted from origin `null`; the frame loaded from a file got no script, as in desktop Chrome.
- **Section 4 holds:** discovery's GET read 200, a form POST read 404 (the probe's first build guessed the token
  path wrong; the reply was read all the same), and a GET with a random bearer, which needs a preflight, read the
  server's 401 (`invalid_token`, "Device sign-in is turned off on this server"). The live feed opened over
  `wss://<host>/ws`.
- **Keys:** MediaPlayPause, MediaPlay, MediaPause, ChannelUp, ChannelDown and Info registered, and the remote's keys
  reached the page.
- **Key Manager:** the first build's row failed on a probe fault: it passed bare strings to getData and
  removeData, which take a `KeyManagerAlias` dictionary (`{ name }` for the app's own data), so an earlier run's
  value was never removed, and saveData never overwrites a name ("Provided alias already exists"). With `{ name }`
  the second run saved, read back and removed a value (D2 holds). The store removes `{ name }` (a NotFoundError is
  fine) before each save.
- **Keys:** Play/Pause arrives as keyCode 10252 (`XF86PlayBack`).
- **Memory, to measure in T2:** the 386 MB heap limit is the JavaScript heap alone. Android's 4-pane figure (280 to
  409 MB) is the whole process, renderer and graphics included, so the two cannot be compared; the T2 check
  measures the chart on the M70B.

## 6. Milestones

- **T0, the probe** (this branch): run on the M70B; its results settle section 4 and the frame design.
- **T1, the web TV layer**: the `react-native` TV layer and spatial navigation, test-first against the
  focus behaviour the screens rely on (sections 5.0 and 6.2 of the main design); the web export runs every screen in
  a Chromium 85-class browser with the keyboard's arrows, Enter and Escape for Back.
- **T2, the Tizen shell**: the `.wgt` build (config.xml, CSP with the chart page's hashes, icon), the Key Manager
  token store, the key map, the screensaver, the chart frame and its bridge (the frame runs the polyfills too:
  openalgo-charts calls `replaceChildren` and `crypto.randomUUID`, and its `:focus-visible` rules, Chromium 86,
  are dropped on the M70B, which costs only those outlines); CI builds and checks the `.wgt`;
  the TV check on the M70B, with the main design's walk and a 4-pane memory reading (the M70B's memory limit is
  measured, not assumed).
- **T3, release**: README install steps for Apps2Samsung, release notes, and the `.wgt` in the release.

## 7. Open

- The owner's OK for D2 (the security rule's wording) and D5 (distribution), and for CLAUDE.md's product rule
  "an Android TV app" becoming "an app for Android TV and Samsung Tizen", and for its layout rule naming D6's
  Monitor size (laid out at 1920x1080 on Tizen, by the trader's choice) and the option chain's 8 dp side margin at
  Samsung's TV size.
- Whether openalgo-mobile needs anything: no shared file changes in T0.
