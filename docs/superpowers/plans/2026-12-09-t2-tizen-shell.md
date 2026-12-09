# Tizen T2: the Tizen shell and the chart frame

**Design:** `docs/superpowers/specs/2026-12-09-tizen-design.md` (D2, D4, D5; section 6, T2) · **Branch:** `feat/tizen`

**Goal:** `npm run tizen` builds `dist-tizen/OpenAlgoTV.wgt` from the web export and the Android export's chart page.
Installed with Apps2Samsung, it signs in, shows the chart and every screen with the remote, and keeps the token in
the Key Manager. The Android build does not change.

## What the code needs (survey, 9 Dec 2026)

- **The page's protocol** (expo 58.1 `src/dom/webview-wrapper.tsx`, `marshal.tsx`, `dom-hooks.ts`). The page reads
  `window.ReactNativeWebView.injectedObjectJson()` for its host OS and first props, and posts JSON strings with
  `postMessage`: `$$dom_ready`, `$$register_dom_imperative_handle_props` (the names its ref answers), and
  `$$native_action` (a call of `bridge`). The host answers by dispatching a `$$dom_event` CustomEvent in the page
  (`$$props`, `$$native_action_result`), and calls the page's ref as `window._domRefProxy.<name>(...args)`. On
  Android both go in with `injectJavaScript`; a sandboxed frame takes them as `postMessage` data, so a shim in the
  frame turns each into the same call, with no eval.
- **What the page loads.** The Android export writes the page as one html file, one script and a stylesheet under
  `www.bundle/`, with the OpenScript runtime (707 KB) beside it, which the page loads with a `<script src>` only
  when its setup needs it. An opaque-origin frame loads no file (T0), so all of it goes inline in the `srcdoc`:
  `window.OpenAlgoScriptRuntime` already set makes the page's `loadRuntime` resolve at once.
- **The policies.** The frame runs under the app's policy (a `srcdoc` document inherits it) and under the page's
  own DOM_CSP, which its prelude installs. So the app's `script-src` names each of the frame's scripts by its
  SHA-256, as T0's probe did. The app's own page needs no `unsafe-eval`: zod runs `jitless` on web.
- **Focus.** The remote's keys go to the app's document. The frame takes no focus (`tabIndex -1`), and focus that
  lands in it anyway goes back to the element that had it.
- **Samsung's APIs.** `$WEBAPIS/webapis/webapis.js` gives `webapis.appcommon.setScreenSaver` (no privilege; a
  forum report says it does nothing on some 6.5 models, so a refusal is logged and the app goes on).
  `tizen.tvinputdevice.registerKey` gives Play/Pause, Channel Up and Down, and Info (T0). A viewport meta of
  `width=960` makes the TV treat its screen as 960 CSS px wide (Samsung's "Managing Screen Resolution").

## Tasks

1. **The frame's shim** (`src/tv-web/frame/shim.js`, plain ES2019, test first in jsdom): defines
   `ReactNativeWebView` (its `postMessage` posts to the parent; `injectedObjectJson` returns `window.name`, where the
   host puts the first props, so the shim's text and hash never change), and takes the parent's messages only:
   `{ event }` dispatches `$$dom_event`, `{ call, args }` calls `_domRefProxy[call]`.
2. **The frame's host** (`src/tv-web/ChartFrame.tsx`, test first): `GridDom` on web. It renders the sandboxed frame
   (`sandbox="allow-scripts"`, `srcdoc` from `window.OA_CHART_FRAME`, the first props in `name`), hears only its
   frame's window, and does what Expo's wrapper does: `$$props` on `$$dom_ready` and on new props, the ref's names,
   `bridge` calls answered with `$$native_action_result`. Its ref answers only the names the page registered, so
   DomHost's outbox waits for the page as on Android. Without `OA_CHART_FRAME` (a plain web export) it renders
   nothing, as `entry.web.tsx` does now.
3. **The frame's document** (`scripts/tizen.mjs`, test first): from the Android export's chart page, one html
   string: the page's head and body, its stylesheet as a `<style>`, then inline scripts in order: the Chromium 85
   polyfills, the shim, the OpenScript runtime, the page's own inline scripts, its bundle. Each script's hash goes
   into the app's policy. The Chromium 85 scan checks every frame script.
4. **The shell** (`tizen/app/config.xml`, the same `scripts/tizen.mjs`): the web export plus `chart-frame.js`
   (`window.OA_CHART_FRAME = "<html>"`), `index.html` with the viewport meta, `webapis.js`, `chart-frame.js` and the
   policy as a `<meta>` too (so desktop Chrome enforces what the TV does), `config.xml` with the policy, the version
   from package.json, `required_version` 6.5 (Chromium 85, D1), the internet and tv.inputdevice privileges, and the
   icon; then the `.wgt`, unsigned (D5). On web, zod is `jitless`, and the entry registers the remote's keys.
5. **The screensaver** (`src/ui/tv/useKeepAwake.web.ts`, test first): while any tag is held, the screensaver is off.
6. **CI**: a job builds the `.wgt` from the export jobs' output and uploads it with its `.sha256`.
7. **The checks.** Desktop Chrome from `dist-tizen/app` (the policy in force, the chart drawn in its frame, the
   keys); then the M70B, installed with Apps2Samsung: the main design's walk, the screensaver over a still chart,
   and a 4-pane memory reading.

   Desktop, 9 Dec, signed in to the contributor's server: the app's page logged nothing under its policy but the
   missing `webapis.js` (the TV's own). The frame ran its prelude, registered `deliver`, held the OpenScript
   runtime, and reported the page's CSP probe blocked by both policies (the app's, which it inherits, and its
   own). The chart opened 1.1 s after sign-in with the web layout's three panes; the watchlist's pick, Symbol
   search and Zoom in reached it; the focus never entered the frame. Found on the way: CI's tree shaking dropped
   the polyfills and `jitless` from the web bundle while the Chromium 85 scan passed it; the entry now uses a
   literal from each, and the web export fails without them.

   M70B, 9 Dec, first install (`474d19fd`): the app filled the screen (the 960-wide viewport holds), and sign-in
   with the TV keyboard and a code worked. Every pane said "Could not load ...: e.throwIfAborted is not a
   function": the chart page calls `AbortSignal.prototype.throwIfAborted` (Chrome 100) unguarded, and the scan's
   hand-picked list lacked it. Every name in the build was then checked against MDN's browser-compat-data
   8.1.12: of the names newer than Chrome 85, only `throwIfAborted` and canvas `roundRect` (Chrome 99, nine
   unguarded calls that draw labels) are called without a guard. Both are now polyfilled and in the scan.
   The contributor found the `http://192.168.` prefill in the way of a public https address: the field now starts
   empty (design 5.1). Resolution: Samsung gives a web app a 1920x1080 screen on UHD models as on HD ones
   (developer.samsung.com, "Managing Screen Resolution"); the viewport's 2x zoom of the 960x540 layout is left
   out of the frame's own `devicePixelRatio` (measured in Chrome under mobile emulation), so the chart drew
   at 960x540 and stretched. The frame's name now carries the app's ratio with the zoom, and the shim raises
   the frame's to it: in the same measurement the chart's canvases went from 480 to 960 device px for 480
   CSS px. The second install checks the chart, its sharpness, the keys and the reopen.

   M70B, 9 Dec, second install (`f6f29b9d`): the charts loaded their data, but every pane was a thin strip.
   GridDom's root was `{ position: fixed, inset: 0 }`, and Chromium 85 has no CSS `inset` (Chrome 87): it drops
   it, the root shrinks to its content, and the grid shares that height between the panes. Found in a headless
   Chromium 85 (the M70B's engine) under the TV's 960 viewport, signed in to the contributor's server with an approved
   code; with the four sides written out, the panes measured 52 to 374 px there and all three drew, at 1003
   device px for 502 CSS px. The scan now fails a style object with `position` and `inset`. Contributor, 9 Dec: "add
   the Monitor layout": Settings, on Tizen only, offers Screen size TV or Monitor (design D6). Monitor lays out
   at 1920x1080; in the same Chromium it opens at 1920x1080 at 1x before the first render. The watchlist and
   option chain, laid out by arithmetic for 960x540, filled only the top half there, so they keep that design
   scaled to fill. Left as they are: openalgo-charts' own CSS uses `inset`, `:is()` and container queries in its
   dialogs, alerts and splitters, which the grid hides or does not open on the TV. The third install checks the
   panes, the Screen size row and both sizes on the chart, the watchlist and the option chain.

   M70B, 10 Dec, third install (`53032bc5`): the panes filled their cells. A pane set to full screen kept its half
   of the grid beside the grid's blue background, under the library's tabs. On maximize openalgo-charts hides the
   other cells and collapses the grid to one cell with `.oac-grid:is([data-maximized="true"])` rules, which
   Chromium 85 drops whole (`:is()` is Chrome 88). The frame's shim now rewrites each stylesheet as it arrives:
   `:is()` as `:-webkit-any()`, `inset` as its four sides. In headless Chromium 85 the library's two rules over a
   two-column grid gave the maximized cell 478 x 540 px, and 960 x 540 with the shim. The library's `:has()` and
   container queries stay dropped. Contributor, 10 Dec: an expired future shows as its index (design 7). The fourth
   install checks full screen in a grid of two and of four, and Back to the grid.

   M70B, 10 Dec, fourth install (`330b8ad3`): full screen works (contributor).

   M70B, 10 Dec, fifth install: the option chain at Monitor size, 20 rows with the Greeks and the prices together,
   works (contributor: "Everything works great"). Sixth install (`43e23e64`), with 3 strikes either side at TV size
   and 9 at Monitor's, and the chain filling the width at TV size (design D6): full width works (contributor).

Each task: the failing test first, then the code; `npm run lint && npm run typecheck && npm test &&
npm run test:scripts && npm run boundaries` before each push. The phone needs none of it.
