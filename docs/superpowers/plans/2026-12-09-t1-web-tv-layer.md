# Tizen T1: the web build and its TV layer

**Design:** `docs/superpowers/specs/2026-12-09-tizen-design.md` (D1, D3; section 6, T1) · **Branch:** `feat/tizen`

**Goal:** the app's web export opens from a `file:` URL in a Chromium 85-class engine and every screen works with
the arrow keys, Enter and Back, as on Android TV. The Android build does not change.

## What the code needs (survey, 9 Dec 2026)

- **Routing.** Expo Router 58 reads its first route from the page URL and writes each navigation with
  `history.pushState` (`global-state/browserHistoryAdapter.js`). A `file:` page may not change its path
  (`SecurityError`); the writes sit in a try/catch, so navigation still happens in memory. On Tizen the web entry
  starts the router at `/` (ExpoRoot's `location`) and turns `pushState`, `replaceState` and `go` into no-ops,
  so Back never pops a real history entry.
- **Paths.** The web export loads `/_expo/static/js/web/*.js`: from `file:` that is the disk's root. The page's
  script paths become relative, and the export is one bundle (no async route chunks to fetch by absolute path).
- **Keys.** Screens read `eventType` up, down, left, right, select, playPause, menu, channelUp and channelDown, with
  `eventKeyAction` 0 for a key down and 1 for a key up (`remote.ts`, `TvTextField`, `OptionChainScreen`,
  `WatchlistScreen`). Nine screens register Back with `BackHandler.addEventListener('hardwareBackPress')`.
- **Focus.** `TVFocusGuideView` with `destinations`, `autoFocus` and `trapFocus*`; `nextFocus*` (native tags from
  `nativeTag`), `hasTVPreferredFocus`, `requestTVFocus`, `focusable`, `onFocus` and `onBlur`.
- **APIs.** `src/features/chart/remote.ts` calls `Object.hasOwn`, missing in Chromium 85.

## Tasks

1. **The web build opens from `file:`.** A web entry (`index.web.ts` beside a native `index.ts` that is
   `expo-router/entry`, so Android's entry is unchanged) with the router at `/` and history writes off under
   `file:`. `scripts/export-web.mjs` builds `dist-web/` with relative script paths and one bundle. Check: headless
   Chrome opens `dist-web/index.html` from `file:` and shows the server screen, with no error in the console.
2. **Keys** (`src/tv-web/keys.ts`, pure, test first): a `keydown` or `keyup` to a TV event. Arrows 37 to 40, Enter
   13 select, 10252 (and 415, 19) playPause, 427 channelUp, 428 channelDown, 457 (Info) menu (Claude's call: the
   Samsung remote has no Menu key, and the design keeps Menu a shortcut only); Back is 10009, and Escape for a
   keyboard. A held key repeats as key downs, as Android sends them.
3. **The focus engine** (`src/tv-web/spatial.ts`, pure, test first): from the focused rectangle and a direction,
   the next focus among the focusable rectangles, as Android's FocusFinder chooses (candidates beyond the source's
   edge in that direction, those in the source's beam first, then the least `13 * major^2 + minor^2`).
   `nextFocus*` wins over geometry. A focus guide with destinations is a candidate of its own, and focus that
   enters it goes to its first focusable destination; `autoFocus` goes to the child last focused inside it, else
   its first; `trapFocus*` keeps the focus inside when the guide has no candidate that way.
4. **The TV layer** (`src/tv-web/index.tsx`): on web, the app's `react-native` imports are it (babel.config.js,
   ahead of babel-preset-expo's react-native-web rewrite, which runs before Metro resolves anything), and it
   re-exports react-native-web with `TVFocusGuideView`, `useTVEventHandler`, `BackHandler` (Back runs the
   listeners last added first; when none takes it, the router goes back, and on the first screen the app exits),
   `findNodeHandle` (an element's id for `nextFocus*`), `requestTVFocus`, and `View` and `Pressable` that keep
   `nextFocus*`, `hasTVPreferredFocus` and `focusable` as the engine reads them. Lost focus (a focused element
   removed) goes to the first focusable on screen, as Android gives it. Check (jest, web environment): the layer's
   keys move focus between rendered elements as the engine says, and Back reaches listeners in order.
5. **Chromium 85.** Polyfills for what the bundle uses, run before any other module. Found by the scan (9 Dec):
   `Object.hasOwn`, `at`, `findLast`, `findLastIndex`, `toSpliced`, `replaceChildren`, `crypto.randomUUID`,
   `AbortSignal.timeout` and `URL.canParse` (the last two behind feature tests; filled anyway); no
   `structuredClone`. The syntax needs no lowering: Babel's output has nothing newer than Chromium 85. Check:
   `scripts/chromium85.mjs` fails every web export on syntax Chromium 85 lacks (class static blocks, `#x in`,
   top-level await, the `d` and `v` RegExp flags) and on a newer API with no polyfill.
6. **Every screen with the keyboard.** In desktop Chrome from `file:`: sign-in (against the test server), the chart,
   the watchlist, the option chain, search, settings; the main design's walk (5.0) with presses counted. The chart
   page does not render on web until T2 gives it its sandboxed frame (D4): inline, its prelude put the chart CSP
   (`connect-src 'none'`, no eval) on the app's own document and stopped its network, so `entry.web.tsx` renders
   nothing in its place, and chart sync's files live in memory (`bindings.web.ts`).

   Walked 9 Dec in headless Chrome at 960x540 dp, with the keys only, against the owner's OpenAlgo server:
   - Server address, device code (with its QR), approval and sign-in; the chart screen's top bar and toolbar,
     where the chart-only buttons are skipped while the chart loads.
   - Watchlist: the web's 12 symbols, seeded by one `multiquotes` read a few seconds after the screen opens,
     then ticking (MCX, 22:50 IST); the grid moves and scrolls; OK opens the chart on the chosen symbol.
   - Option chain: live spot, expiries and the strike ladder; Up and Down move along the strikes and scroll,
     Left and Right switch between call and put.
   - Settings and the Layout menu: their buttons move as laid out; the menu keeps the focus; Back closes each.
   - After Back from each screen, the focus stays on the button that opened it. It did not at first:
     react-native-web's `createAnimatedComponent` made a new ref every render, so ChartScreen heard its
     focused view go away and moved the focus after 1.5 s. The TV layer now gives the inner component one
     steady ref, as Android's is.
   - Not walked: Symbol search and the chart's own keys, which need a chart on screen (T2). Presses were not
     counted against 5.0.
   - Found, Android too: with the chart failed and the Layout menu open, an AppState change re-registers
     ChartScreen's failed-page Back listener above the menu's, so the first Back goes to the page, not the menu.

Each task: the failing test first, then the code; `npm run lint && npm run typecheck && npm test &&
npm run test:scripts && npm run boundaries` before each push. The phone needs none of it.
