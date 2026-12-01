# OpenAlgo TV Milestone 3: the watchlist with market depth, and the option chain

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the chart's top bar reaches two new screens. The watchlist shows the trader's OpenAlgo web watchlists as live tiles, with a market depth panel that follows the focused tile. The option chain shows live LTPs, OI, IV and Greeks. OK on a tile or a leg opens that symbol in the active pane, full screen. A server older than 2.0.3.9 shows a default list. Every task ends with a CI-built APK that can be installed, and the milestone is checked on the owner's Xiaomi TV during market hours.

**Architecture:**
- **Lists.** The web's lists come from one read-only device route (OpenAlgo 2.0.3.9). A small controller beside chart sync (`src/core/watchlists`) reads them on every app open, with the device token and an ETag. It keeps them per profile and deletes them when the sign-in ends.
- **Prices.** Live prices come from Milestone 2's feed: one device WebSocket, with polling as the fallback. Screens read it through the phone's `useQuote` and `useLive` hooks, adapted to throttle re-renders.
- **Rows.** Each screen draws its rows in a hand-windowed list. Only the rows on screen and one row either side are mounted, so only they hold quotes.
- **Screens.** The watchlist (`src/features/watchlist`) and the option chain (`src/features/optionchain`) are routes pushed over the chart. A pick goes back through the chart's `pickForChart`, the same path the symbol search uses.
- **Limits.** Nothing places an order, and nothing is written to OpenAlgo.

**Tech Stack:** Expo 58, react-native-tvos 0.88.1-0 (Android's focus engine, `TVFocusGuideView`), expo-router, zustand, zod, expo-keep-awake, jest (`native` and `dom` projects), node:test, dependency-cruiser, gitleaks, adb, gh. No new package: no FlashList, TanStack Query or expo-sqlite.

**Spec:** `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md` and `CLAUDE.md`. The spec sections used are:
- 5.0, the UX bar
- 5.2
- 5.3: the top bar, and "Where a picked symbol opens"
- 5.3.1, keep-awake
- 5.4, 8, 9, 11, 13 and 14

Task 1 amends these sections. Owner decisions made since the spec was drafted:
- No voice, anywhere (ruling M2-R21).
- The TV keeps its own changes (rulings M2-R12 and M2-R13).
- One 0.1.0 release holds Milestones 2 and 3. That release is a later plan, and it includes design 11's Maestro TV e2e, which the release process requires.

## Global Constraints

- **Branch:** `feat/m3-watchlist`, cut from `feat/m2-chart` at `7911be2`. Once the owner merges the M2 pull request, rebase onto `main`. Open the PR into `main` at the end; merging needs the owner's OK.
- **Charting only:** "The app never places, modifies or cancels an order, and shows no control that could." The device scopes are `read:market read:charts` only. On the watchlist, "Nothing on this screen places an order". The option chain has no BUY, no SELL and no ticket; the phone's `LegSheet` and `levelTicket` are not copied.
- **One way:** "Chart setup and watchlists come from OpenAlgo web. Nothing the TV does is written to the server." "The TV reads the lists on every app open, with the chart setup. No edits on the TV."
- **The UX bar (5.0), word for word:**
  - "The arrows, OK and Back reach everything."
  - "Each screen shows one hint line at the bottom saying what the keys do there, in words (no glyphs or emojis)."
  - "A large, unmistakable focus ring. Focus is never lost, invisible or trapped."
  - "Back always goes one step back."
  - "Menus hold about 7 items at most, the most used first."
  - "Plain words, no jargon in labels; text readable from 3 m."
  - "A problem is one plain sentence and one button. Loading shows the screen's layout, never an endless spinner."
  - "a gentle focus grow (about 1.05 over 150 ms)": use `focus` from `src/ui/tokens.ts`. Insets keep a grown element from being cut.
- **Layout:** 960x540 dp inside the safe area: 48 dp at the sides, 27 dp top and bottom. Colours come from `src/ui/tokens.ts` only. Rises and falls use `trade.profit` and `trade.loss`. Bid bars and Buy use `trade.buy` (green); ask bars and Sell use `trade.sell` (red).
- **Watchlist data and cost (5.2), word for word:**
  - "live quotes only for the tiles on screen and one row either side; market depth for one symbol at a time, switched once focus has rested on a tile for about 300 ms ... at most 4 updates a second per tile and for the panel. Depth comes over the WebSocket's depth mode, with one REST `/api/v1/depth` read when the stream gives none."
  - "up to 250 symbols each, scrolled a row at a time"
  - "the grid is virtualised; tiles re-render only when their own values change"
- **Exact copy from the spec:**
  - `'Indices have no market depth'`
  - `'Your broker sends no depth for this symbol'`
  - `'Market closed'`
  - `'This list is empty on OpenAlgo web'`
  - `'Default list'`
  - `'Update OpenAlgo to 2.0.3.9 to see your web watchlists'`
  - `'OK: open chart · Up: lists · Back: return to chart'`
  - `'from OpenAlgo web'`
- **The route (design 8):** `GET /watchlist/api/device/lists`, which needs `read:charts`. Its reply is `{version: 1, lists: [{id, name, items: [{symbol, exchange}]}]}`, at most 50 lists of 250 items. The ETag is `"wl1-<32hex>"`, and a 304 has no body. The limit is 60 requests a minute, after which the route answers 429 with `Retry-After: 60`. Discovery has `"watchlists": {"version": 1, "lists_endpoint": "<base>/watchlist/api/device/lists"}`.
- **The option chain (5.4):** it reads `/api/v1/expiry`, `/api/v1/search` and `/api/v1/optionchain` with `with_greeks`, all under `read:market`. "Select on a leg opens its chart."
- **Where a pick opens (5.3), word for word:** "Select on a watchlist row or an option leg puts that symbol into the **active pane** (the pane last focused; the first pane before any focus), switches to Chart and maximizes that pane. Back restores the grid with the new symbol in place."
- **Keep-awake (5.3.1):** "Milestone 3 adds Watchlist and Option chain to the screens that keep it." Each screen has its own tag: `openalgo-tv-chart` (unchanged), `openalgo-tv-watchlist` and `openalgo-tv-option-chain`.
- **Security (9), word for word:** "it never reaches the WebView, a bridge message, a log, a crash report or a backup". A list read sends the token only in its `Authorization` header and logs only `watchlists.lists <status> <ms>`.
- **Timings:**

  | Constant | Value (ms) |
  |---|---|
  | `DEPTH_REST_MS` (the focus rests, then the panel switches) | 300 |
  | `LIVE_EVERY_MS` (4 updates a second) | 250 |
  | `DEPTH_STREAM_WAIT_MS` (no depth tick yet, so one REST read) | 2,000 |
  | `CHAIN_REFRESH_LIVE_MS` (the chain's poll while the feed is live) | 30,000 |
  | `POLL_RATES.optionchain` (the chain's poll while polling) | 5,000 home / 10,000 tunnel |
  | `LONG_BACKGROUND_MS` (an app open) | 120,000 |
  | `SEARCH_OPEN_GUARD_MS` (every screen the top bar opens) | 1,000 |
  | `SEARCH_DEBOUNCE_MS` | 400 |

- **Code copied from the phone:** the source is openalgo-mobile at `77b8a83`. For every path copied here, its tree is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`. Each task records its copies in `docs/shared-from-mobile.md` under its own section "(milestone 3, task N)", with:
  - an intro
  - the table `| Mobile path | Mobile commit | TV path | What changed |`, giving each test its own row and naming a partial copy's symbols
  - "Written for the TV (not a copy):"
  - "Not copied, on purpose:"

  Each commit says whether the phone needs the same change.
- **Boundaries:** `features/*` imports another feature only through its `index.ts`. `scripts/no-orders.test.mjs` `SCANNED` gains each new folder as it is created: `src/core/watchlists`, `src/features/watchlist` and `src/features/optionchain`.
- **CLAUDE.md applies.**
  - Write the test first.
  - Before every push, run `npm run lint && npm run typecheck && npm test && npm run test:scripts && npm run boundaries`, checking each exit code and never piping into `tail`.
  - A change to `src/dom`, `package.json` or `scripts` also runs `npm run export && node scripts/check-dom-export.mjs dist-export && npm run bundles && node scripts/check-bundle-keys.mjs dist-export && gitleaks dir --redact --config .gitleaks.toml dist-export`.
  - A bundle past its budget (`bundle-baseline.json`, growth `0.05`) needs a rebaseline commit that says why.
  - Run at most two heavy jobs at once.
  - No emojis.
- **Push and CI (the last step of every task):**
  1. Run `gitleaks git --redact . && git push`.
  2. Run `gh workflow run ci.yml --ref feat/m3-watchlist`. CI runs on its own only for `main` and pull requests.
  3. Run `gh run list --workflow ci.yml --branch feat/m3-watchlist -L 1`, then `gh run watch <id> --exit-status`.

  The task is done when every job is green and the run carries the `android-tv-apk` artifact for the controller to install.
- **The owner's server:** the TV at `192.168.1.9` reaches `http://192.168.1.6:5000`. Nothing on the Mac touches that server, its ports 5000 and 8765, or `/Users/openalgo/openmobile/openalgo`.

## Review Focus

1. **The top bar at its fullest.**
   - Setup: eight buttons, the widest symbols (`WWWWWWWWWWWWWWW…`, `BAJAJ-AUTO 10000 CE 30 Dec`), interval `240m`, and every chart type in the library.
   - Expected: every button except the chart type stays whole, and the row is within 792 dp (960 - 96 - 8 x 8 - 8).
   - Also expected: a weekly NIFTY option at Candles and 15m shows all eight buttons whole.
   - Measured in Roboto, body size (20 sp) cannot hold the symbol, the interval and the four buttons that open screens. Tasks 5 and 8 test this.
2. **Every kind of server and reply for the lists.**
   - 2.0.3.8: "Default list" with the update line.
   - Signed in on 2.0.3.8, server since upgraded to 2.0.3.9: the next app open reads discovery once, then the web lists.
   - 304: the kept copy.
   - 429 or no answer: the copy with the stale line, or without a copy the default list with the unreachable line.
   - 403: the default list with the no-scope line, and the copy deleted.
   - A copy made under another sign-in: deleted when read.
   - Zero lists: one empty tab.
   - 300 items: 250 kept.
   - Sign-out, or a sign-in the server ended: the copy deleted.

   Task 2 tests this.
3. **Scrolling fast through a 250-symbol list.**
   - At most 15 tiles hold quotes at any moment, and they are always the mounted rows.
   - Depth is acquired only for a tile the focus rested on for 300 ms, never for one it passed.
   - 20 ticks a second re-render that tile at most 5 times in the second, and no other tile.

   Tasks 4 and 6 test this.
4. **The depth panel at any hour, with any broker.**
   - An index: no depth subscription, its sentence, and open, high, low and close.
   - Feed live, no depth tick for 2,000 ms: exactly one `POST /api/v1/depth`, and an empty book gives the no-depth sentence with no second read.
   - Feed polling: depth comes from the polling engine.
   - 18:00 IST, and Saturday 11:00: "Market closed", and the last values stay.

   Task 6 tests this.
5. **Focus is never lost when things change under it.**
   - A refresh removes the focused symbol, or the shown list: the first tile, or the tab, takes the focus.
   - Lists arrive while loading: the focus moves from the loading tab to the first tile.
   - Back from the watchlist or the option chain with no pick: the focus goes to that button in the top bar.
   - A pick: the active pane, maximized, takes the focus.
   - A new expiry's chain: the ATM call takes the focus. A failed read: Try again takes it.

   Tasks 4, 5 and 8 test this.

---

### Task 1: The design records Milestone 3's decisions

**Files:**
- Modify: `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md`

**Interfaces:**
- Produces: the amended sections that Tasks 2 to 9 cite.

- [ ] **Step 1: Amend the design.** Each decision below is marked "Claude's call, Milestone 3 plan".
  - **5.2, Tiles.**
    - 3 columns (`TILE_COLUMNS`) and 3 rows on screen (`TILE_ROWS_SHOWN`).
    - The rows are windowed by hand: those on screen and one either side are mounted. The window moves a row at a time to keep the focused row shown.
    - A derivative tile shows its underlying in bold and its contract on a second line (`26000 CE 2 Dec`), so no two contracts look the same.
  - **5.2, Depth panel.**
    - The panel switches 300 ms after the focus stops.
    - Depth is WS mode 3 with 5 levels. While the feed is live and no depth tick has come within 2,000 ms, there is one REST `depth` read. While the feed is polling, depth comes from the polling engine's depth consumer.
    - An empty book from that read gives the no-depth sentence.
    - "Market closed" comes from the app's fixed exchange hours (`isExchangeOpen`), with no holidays. The "Updated 10:42:13" time stays true on a holiday.
    - Index exchanges are `*_INDEX`.
    - Quantity bars and Buy are `trade.buy`; Sell is `trade.sell`.
  - **5.2, Lines.** One line under the list tabs says one of:
    - `'from OpenAlgo web'`
    - the update sentence
    - `'Sign this TV in again with Charts ticked to see your web watchlists'` (403, or no `read:charts`)
    - `'Could not fetch your web watchlists: showing the default list'` (no copy)
    - `'Could not refresh your web watchlists: showing the last ones fetched'` (copy kept)
    - `'Fetching your web watchlists…'` (first read out, no copy)
  - **5.2, Hints.**
    - A tile in the top row: the spec's hint.
    - Any other row: `'OK: open chart · Arrows: move · Back: return to chart'`.
    - The tabs: `'Left/Right: lists · Down: symbols · Back: return to chart'`, or `'Left/Right: lists · Back: return to chart'` when the list is empty.
    - Focusing a tab shows that list.
  - **5.2, The default list (section 13 decided).** `NSE_INDEX:NIFTY`, `NSE_INDEX:BANKNIFTY`, `BSE_INDEX:SENSEX`, `NSE:RELIANCE`, `NSE:HDFCBANK`, `NSE:INFY`, `NSE:TCS`, `NSE:ICICIBANK`, `NSE:SBIN`. These are the phone's default list widened to three rows of three.
  - **5.3, The top bar.**
    - From Milestone 3 its eight buttons are dense pills: caption-size words (16 sp, the hint line's size) and 8 dp side padding.
    - Measured in Roboto, body size cannot hold the symbol, the interval, Watchlist, Option chain, Layout and Settings beside a monthly option. Dense pills keep every button except the chart type whole at the longest option (Review Focus 1).
    - The TV check confirms the words read from 3 m (Task 9).
    - Watchlist, Option chain, Layout and Settings have the hint `'OK: open · Left/Right: move · Down: chart'`.
    - Back from the watchlist or the option chain with no pick returns the focus to its own button.
  - **5.3, Symbol search.** Before anything is typed, the search lists the shown watchlist's symbols under `'From your watchlist: <name>'`, and the field's hint is `'Type a symbol · Down: your watchlist'`. In the pane menu's Symbol entry, "watchlists in Milestone 3" now reads that way.
  - **5.3.1:** the three keep-awake tags (Global Constraints).
  - **5.4, The option chain at TV size.**
    - **Layout.** A header row has `Underlying: NIFTY`, the live spot, and the view pill (`View: Prices` or `View: Greeks`). Below it is the expiry row, nearest first, using the phone's `expiryChip`. Then the ladder: 21 strikes (`strike_count` 10, ATM centred, 7 rows on screen and windowed like the tiles). Each row has a call half and a put half, each focusable. Last comes a footer with `footerLine`.
    - **Columns.** Prices: `OI · IV · Change · LTP | Strike | LTP · Change · IV · OI`. Greeks: `Vega · Theta · Gamma · Delta | Strike | Delta · Gamma · Theta · Vega`.
    - **Live data.** Legs on mounted rows hold WS mode 1 for a live LTP, change and top of the book. OI, IV and Greeks are the server's, from the chain poll. The poll runs every 30,000 ms while the feed is live, and every 5,000 home or 10,000 tunnel ms while polling. There is no Black-76 repricing on the TV, because the web's engine is not in the phone's git.
    - **Where it opens.** On the active pane's underlying (`chainTargetOf`), else NIFTY on NFO. The first focus is the ATM call.
    - **The underlying picker.** A side panel holding a search field, then the index underlyings (`INDEX_OPTION_UNDERLYINGS`: NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX, SENSEX50), then the shown watchlist's underlyings. Back closes it.
  - **8.**
    - While the profile's endpoints hold no valid `watchlists` block, each app open reads discovery once.
    - The copy is kept as `oa.<pid>.webWatchlists` with its sign-in and origin. It is deleted at the end of the sign-in, and deleted when read under another sign-in.
    - 404 means an old server. 403 means no scope. 429, a 5xx or no answer keeps the copy.
  - **11:** the Maestro TV e2e joins in the release plan (owner, 2026-12-01: the release is its own plan).
  - **14:** item 14 reads "2026-12-01: one 0.1.0 release holds Milestones 2 and 3; the release is a later plan".
- [ ] **Step 2: Check.** `npm run lint && npm run typecheck && npm test && npm run test:scripts && npm run boundaries` exits 0, and CI's emoji check passes on the file.
- [ ] **Step 3: Commit.** `docs(design): Milestone 3's decisions: the dense top bar, the tile window, depth reads, the TV's option chain, the lists' copy`
- [ ] **Step 4: Push and CI** (Global Constraints).

### Task 2: The web's watchlists reach the TV

**Files:**
- Create: `src/core/watchlists/{contract.ts,schemas.ts,controller.ts}` with `schemas.test.ts` and `controller.test.ts`.
- Modify:
  - `src/core/auth/contract.ts`
  - `src/core/auth/discovery.ts`, `discovery.test.ts`
  - `src/core/config/profile.ts`, `profile.test.ts`
  - `src/core/http/conditional.ts`, `conditional.test.ts`
  - `src/core/services/services.tsx`, `services.test.ts`
  - `src/features/account/signOut.ts`, `signOut.test.ts`
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/core/watchlists`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `createConditionalGet`, `BearerSource` and `XhrFactory` (`core/http/conditional.ts`)
  - `ProfileStorage`
  - chart sync's `OpenKind`, `AppStateName` and `LONG_BACKGROUND_MS`
  - the services' `readAvailability()`
- Produces:
  - In `core/auth/contract.ts`:
    - `WATCHLIST_PATHS = { lists: '/watchlist/api/device/lists' } as const`
    - `WatchlistsEndpoints = { version: number; lists: string }`
    - `DeviceEndpoints.watchlists?: WatchlistsEndpoints | null`
  - In discovery: `watchlistsOf(v, base)` follows `chartSyncOf`'s rules. It returns undefined when there is no block, and null when the block is unreadable or its URL is not the origin plus its path.
  - The profile schema gains `watchlists: WatchlistsEndpointsSchema.nullable().optional().catch(null)`.
  - `ConditionalRequest.area?: string` (default `'chartsync'`). The log line and the error endpoint are `${area}.${route}`.
  - In `core/watchlists/contract.ts`:
    - `WatchItem = { exchange: string; symbol: string }`
    - `WebList = { id: string; name: string; items: WatchItem[] }`
    - `WatchlistsNote = 'old_server' | 'no_scope' | 'unreachable' | 'stale'`
    - `WatchlistsView = { kind: 'loading' } | { kind: 'lists'; source: 'web' | 'default'; lists: WebList[]; note: WatchlistsNote | null }`
    - `WatchlistsState = { view: WatchlistsView; shown: string | null }`
    - `WebWatchlists = { getState(): WatchlistsState; subscribe(fn: () => void): () => void; setShown(listId: string): void }`
    - `WatchlistsContext`
    - `useWatchlists(): WatchlistsState & { setShown(listId: string): void }`
    - `DEFAULT_LIST: WebList`, with id `'default'`, name `'Default list'` and Task 1's nine items in order
    - `EMPTY_WEB_LIST: WebList = { id: 'none', name: 'Watchlist', items: [] }`
    - `WEB_WATCHLISTS_NAME = 'webWatchlists'`. This is not `'watchlists'`, which `USER_CONTENT` keeps.
    - `WATCHLIST_LIMITS = { lists: 50, items: 250 }`, `MAX_LISTS_CHARS = 1_000_000`, `MAX_ITEM_CHARS = 64`
  - `parseLists(json: unknown): WebList[] | null`. It returns null for anything but `version: 1` with a `lists` array. It drops malformed items, empty items and items longer than `MAX_ITEM_CHARS`. It turns ids into strings, trims names (an empty name becomes `'Watchlist'`) and applies the limits.
  - `createWebWatchlists(d: WatchlistsDeps): WebWatchlistsController`, where:
    - `WatchlistsDeps = { profile: () => ServerProfile; storage: ProfileStorage; xhr: XhrFactory | null; bearer: BearerSource; canSend: () => boolean; onBan: (e: unknown) => void; readDiscovery: () => Promise<unknown>; now: () => number; monotonicNow: () => number }`
    - `WebWatchlistsController = WebWatchlists & { open(kind: OpenKind): void; appState(next: AppStateName): void; poke(): void; forget(): Promise<void>; dispose(): void; idle(): Promise<void> }`
    - The stored record is `{ v: 1, signIn: number | null, origin: string, etag: string | null, lists: WebList[], fetchedAt: number }`.
  - `Services.watchlists: WebWatchlistsController`. `ServicesProvider` provides `WatchlistsContext`.
  - The lifecycle calls `open('cold')`, `poke()`, `appState()` and `dispose()` wherever it calls chart sync's. `leave()` and `signOut()` call `watchlists.forget()` beside `chartSync.forget()`.

- [ ] **Step 1: Write the failing tests.**
  - `discovery.test.ts`:
    - The 2.0.3.9 fixture's block parses to `{ version: 1, lists: 'http://192.168.1.6:5000/watchlist/api/device/lists' }`.
    - A `lists_endpoint` on another origin or path, or a `version` of `0` or `1.5`, gives `watchlists: null`, and the result is still `kind: 'on'`.
    - A document with no block has no `watchlists` key.
  - `profile.test.ts`: a stored profile whose `watchlists` is `{ version: 'x' }` loads with `watchlists: null`, and its `auth` stays.
  - `conditional.test.ts`: `area: 'watchlists', route: 'lists'` logs `watchlists.lists 200 <n>ms`. With no `area`, it logs as before.
  - `schemas.test.ts`:
    - `parseLists({version: 1, lists: [{id: 7, name: ' Banks ', items: [{symbol: 'HDFCBANK', exchange: 'NSE'}, {symbol: '', exchange: 'NSE'}, {exchange: 'NSE'}]}]})` returns `[{id: '7', name: 'Banks', items: [{exchange: 'NSE', symbol: 'HDFCBANK'}]}]`.
    - 60 lists give 50, and 300 items give 250.
    - `{version: 2, lists: []}` and `{version: 1}` give null.
  - `controller.test.ts`, with memory storage and the XHR fake from chart sync's controller tests (Review Focus 2):
    - **Cold open.**
      - It GETs the `lists` URL once with `Authorization: Bearer <token>`, and no token appears in the URL.
      - The view is `{kind: 'lists', source: 'web', lists: <the reply's, in order>, note: null}`.
      - The kept record holds the ETag `"wl1-<32hex>"`.
    - **Next opens.**
      - A long open sends `If-None-Match`.
      - A 304 leaves `getState()` the same object.
      - A return after 119,000 ms reads nothing; one after 120,000 ms reads.
    - **No block on the profile.**
      - `readDiscovery` is called once per open.
      - If the profile now has a block, the same open reads the lists.
      - If it still has none, the view is `{source: 'default', lists: [DEFAULT_LIST], note: 'old_server'}`.
    - **Replies other than 200 and 304.**
      - 403: `note: 'no_scope'`, and `webWatchlists` is deleted.
      - Scopes without `read:charts`: no request, and `no_scope`.
      - 404: `old_server`.
      - 429, 500, no answer, or a body over `MAX_LISTS_CHARS`: the copy with `stale`, or without a copy `[DEFAULT_LIST]` with `unreachable`.
    - **The copy.**
      - A cold open with a copy shows it at once while the read is out. Without a copy the view is `{kind: 'loading'}`.
      - A copy whose `signIn` or `origin` differs from the profile's is deleted and never shown.
      - Zero lists give `lists: [EMPTY_WEB_LIST]`.
    - **Sending and stopping.**
      - With `canSend()` false nothing is sent; `poke()` after it turns true sends that open's read once.
      - `forget()` deletes `webWatchlists`, and nothing is written after it.
    - `setShown('banks')` sets `shown` and notifies subscribers.
  - `services.test.ts`:
    - `coldStart()` reads the lists once.
    - A long background read reads them again.
    - A sign-in the server ended runs `watchlists.forget()`.
  - `signOut.test.ts`: sign-out deletes `oa.<pid>.webWatchlists`.
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/core/auth src/core/config src/core/http/conditional src/core/watchlists src/core/services src/features/account` fails: the `core/watchlists` modules are missing, and the discovery cases see no `watchlists`.
- [ ] **Step 3: Implement.**
  - Follow chart sync's controller pattern: one read in flight, exclusive writes, and `forget` ending all writes.
  - `services.tsx` passes `deps.chartSync?.xhr ?? null`, chart sync's bearer source, `canSend` and `onBan`, and `readAvailability` as `readDiscovery`.
  - `sameEndpoints` (`JSON.stringify`) already sees a new block.
  - Record in `docs/shared-from-mobile.md` (milestone 3, task 2) that `conditional.ts` gained `area`, which the phone does not need, and that `services.tsx` and `signOut.ts` are TV changes.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, and the five CI checks exit 0.
- [ ] **Step 5: Commit.** `feat(watchlists): the web's lists reach the TV on every app open, kept per sign-in, with the default list on older servers`
- [ ] **Step 6: Push and CI.**

### Task 3: Live quotes for a screen, and the pieces both screens share

**Files:**
- Copy from mobile `77b8a83`:
  - `src/core/realtime/useQuote.ts`, `useQuote.test.tsx`
  - `src/core/realtime/useLive.ts`, `useLive.test.tsx`
  - `src/ui/format.ts`, `format.test.ts`
- Create:
  - `src/ui/clock.ts`, `clock.test.ts` (`istTime`, from the phone's `src/features/optionchain/model.ts`)
  - `src/market/instruments/derivative.ts`, `derivative.test.ts`
  - `src/ui/tv/rowWindow.ts`, `rowWindow.test.ts`
  - `src/ui/tv/WindowedRows.tsx`
  - `src/ui/tv/useRested.ts`, `useRested.test.tsx`
  - `src/ui/tv/useKeepAwake.ts`, `useKeepAwake.test.tsx`
- Modify:
  - `src/core/services/services.tsx` (`ServicesProvider` provides `LiveContext` and `TickStoreContext`)
  - `src/features/chart/copy.ts` (`symbolLabel` uses `derivativeOf`)
  - `src/features/chart/useChartKeepAwake.ts` (wraps `useKeepAwake`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `TickStore`, `PollingEngine` and `Realtime` (`acquire`, `confirmedDepth`) from M2
  - `istDate` and `istClock` (`core/realtime/marketHours.ts`)
- Produces:
  - `useQuoteFrom(store: TickStore, key: string, active: boolean, everyMs = 0): Quote | undefined` and `useQuote(key, active, everyMs = 0)`. When `everyMs > 0`, notifications are throttled: at most one per `everyMs`, with a trailing call that shows the last value. `useDepth`, `useFeedStale` and `TickStoreContext` are unchanged.
  - `LIVE_EVERY_MS = 250` (in `useLive.ts`: both screens' throttle).
  - `useLiveQuote(exchange: string, symbol: string, mode: 1 | 2 = 2, everyMs = 0): Quote | undefined` holds `realtime.acquire({exchange, symbol, mode})` and a `quotes` polling consumer while the screen is active. `LiveContext` and `LiveServices` are unchanged. `useLiveDepth` is not copied, because the panel's depth flow is Task 6's.
  - `fmtPrice`, `fmtSigned`, `fmtPct`, `fmtQty`, `fmtOi`, `fmtStrike` and `signOf` are unchanged (`'--'` when missing).
  - `istTime(ms: number): string` gives `HH:MM:SS` in IST.
  - `derivativeOf(symbol: string, now = Date.now()): { underlying: string; contract: string } | null`. This is the chart's `DERIVATIVE` regex and compact expiry, moved here. `contract` is `'26000 CE 2 Dec'`, `'FUT 29 Dec'`, or `'26000 CE 2 Dec 2027'` past twelve months. `symbolLabel(s)` becomes `` `${underlying} ${contract}` `` or `shortSymbol(s)`.
  - Row windows:
    - `firstShownRow(focusRow: number, firstRow: number, rowsShown: number, rowCount: number): number` moves the window the least so `focusRow` is shown.
    - `mountedRows(firstRow: number, rowsShown: number, rowCount: number): { from: number; to: number }` gives the shown rows and one either side, clamped, with `to` exclusive.
    - `centredFirstRow(row: number, rowsShown: number, rowCount: number): number`.
  - `WindowedRows({ testID, rowCount, rowsShown, firstRow, gap, renderRow })` mounts only `mountedRows(...)`. It places each row at its offset from `firstRow` inside a clipped view, inset by `ceil(width x (focus.scale - 1) / 2)` so the grow is never cut.
  - `useRested<T>(value: T | null, ms: number, id: (v: T) => string): T | null` gives the value once its id has been unchanged for `ms`.
  - `useKeepAwake(tag: string, on: boolean): void`. `KEEP_AWAKE_TAG` stays the chart's.

- [ ] **Step 1: Write the failing tests.**
  - The copied `useQuote.test.tsx` and `useLive.test.tsx` cases, with `useLiveDepth`'s case left out. New cases:
    - "with everyMs 250, 20 ticks in 1,000 ms render at most 5 times, and the last tick's ltp shows 250 ms after it"
    - "useLiveQuote(…, 2, 250) acquires mode 2 once and releases on unmount"
  - `clock.test.ts`: `istTime(Date.UTC(2026, 11, 1, 5, 12, 13))` is `'10:42:13'`.
  - `derivative.test.ts`, with the clock at 2026-12-01 IST:
    - `NIFTY02DEC2626000CE` gives `{underlying: 'NIFTY', contract: '26000 CE 2 Dec'}`.
    - `NIFTY29DEC26FUT` gives `{NIFTY, 'FUT 29 Dec'}`.
    - `NIFTY02DEC2726000CE` gives `'26000 CE 2 Dec 2027'`.
    - `NATURALGAS26DEC26325.5CE` gives `'325.5 CE 26 Dec'`.
    - `RELIANCE` and `NIFTY31FEB2626000CE` give `null`.
    - `src/features/chart/copy.test.ts` passes unchanged.
  - `rowWindow.test.ts`:
    - `firstShownRow(3, 0, 3, 84)` is `1`, `firstShownRow(0, 2, 3, 84)` is `0`, and `firstShownRow(1, 0, 3, 2)` is `0`.
    - `mountedRows(0, 3, 84)` is `{from: 0, to: 4}`, `mountedRows(5, 3, 84)` is `{4, 9}`, and `mountedRows(81, 3, 84)` is `{80, 84}`.
    - `centredFirstRow(10, 7, 22)` is `7`, and `centredFirstRow(1, 7, 22)` is `0`.
  - `useRested.test.tsx`: A at 0 ms, B at 100 ms and C at 200 ms give `null` until 500 ms, then C. A and B are never returned.
  - `useKeepAwake.test.tsx`:
    - `on` activates the tag, and off or unmount deactivates it.
    - `openalgo-tv-watchlist` stays active when `openalgo-tv-chart` is released.
    - `src/features/chart/keepAwake.test.tsx` passes unchanged.
  - `services.test.ts`: under `ServicesProvider`, `useContext(LiveContext)` is the services' `{realtime, polling, store}`.
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/core/realtime src/ui src/market/instruments src/features/chart/copy src/core/services` fails on the missing modules.
- [ ] **Step 3: Implement.**
  - Copy the files and fix only their imports.
  - Add the throttle inside `useQuoteFrom`'s subscribe: one timer per subscription, cleared on unsubscribe.
  - Move the derivative parse; the chart's outputs stay identical.
  - Record the copies and changes in the ledger (milestone 3, task 3). The throttle is TV-only, and the phone does not need it.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, and the five CI checks exit 0.
- [ ] **Step 5: Commit.** `feat(live): quotes for a screen at most four times a second, windowed rows, a resting focus and per-screen keep-awake`
- [ ] **Step 6: Push and CI.**

### Task 4: The watchlist: the web's lists as live tiles

**Files:**
- Create:
  - `src/features/watchlist/{model.ts,copy.ts,Tile.tsx,ListTabs.tsx,WatchlistScreen.tsx}`
  - `model.test.ts`, `watchlist.test.tsx`
  - `src/features/chart/{pick.ts,index.ts}`
  - `src/app/(app)/watchlist.tsx`
- Modify:
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/features/watchlist`)
  - `docs/shared-from-mobile.md` ("Written for the TV")

**Interfaces:**
- Consumes: Task 2's `useWatchlists` and Task 3's `useLiveQuote`, `LIVE_EVERY_MS`, `WindowedRows`, `firstShownRow`, `useKeepAwake`, `derivativeOf` and `format`. Also `useScreenActive` and `Focusable`/`TvButton`.
- Produces:
  - `pickForChart(inst: Inst): void` sets `useGridStore.getState().setPick(inst, null)`. `features/chart/index.ts` exports only this.
  - Constants: `TILE_COLUMNS = 3`, `TILE_ROWS_SHOWN = 3`, `WATCHLIST_KEEP_AWAKE_TAG = 'openalgo-tv-watchlist'`.
  - `tileRows(items: readonly WatchItem[], columns: number): WatchItem[][]`.
  - `TileModel = { name: string; detail: string | null; exchange: string; price: string; change: string; pct: string; dir: 1 | -1 | 0; mark: number | null }`.
  - `tileModel(item: WatchItem, q: Quote | undefined, now: number): TileModel`.
  - `rangeMark(low?: number, high?: number, ltp?: number): number | null`, clamped to 0..1 and null when `high <= low`.
  - `listLine(view: WatchlistsView): string`.
  - `tileHint(row: number): string`.
  - `WATCHLIST_COPY` and `WATCHLIST_HINT`, with Task 1's words.
  - `Tile` is `memo`'d, takes `{ item, preferred, onFocus, onPress }`, and holds `useLiveQuote(item.exchange, item.symbol, 2, LIVE_EVERY_MS)`.
  - testIDs: `watchlist-screen`, `wl-tab-<id>`, `wl-tab-loading`, `wl-line`, `wl-empty`, `wl-tile-<EX>-<SYM>`, `wl-hint`.
  - The route `/watchlist` renders `<WatchlistScreen/>`.

- [ ] **Step 1: Write the failing tests.**
  - `model.test.ts`:
    - `tileRows` over 7 items and 3 columns gives rows of 3, 3 and 1.
    - `tileModel` of `NSE:RELIANCE` with `{ltp: 1285.6, close: 1271.5, low: 1270, high: 1290}` gives `price '1,285.60'`, `change '+14.10'`, `dir 1` and `mark` close to `0.78`.
    - `NFO:NIFTY02DEC2626000CE` gives `name 'NIFTY'` and `detail '26000 CE 2 Dec'`.
    - No quote gives `price '--'` and `mark null`.
    - `rangeMark(10, 10, 10)` is `null`.
  - `watchlist.test.tsx`, on the `seedSignedIn` harness with `ServicesProvider`, the expo-router mock and `jest.spyOn(services.realtime, 'acquire')`:
    - "the web lists in order as tabs; the shown list's tiles three to a row; the line reads 'from OpenAlgo web'"
    - "on 2.0.3.8: one tab 'Default list', the update line, and NSE_INDEX:NIFTY first"
    - "a 250-symbol list: rows 0 to 3 mounted at first (12 mode-2 acquires). Focus on row 3: rows 1 to 3 shown and row 4 mounted. Focus on row 83: only rows 80 to 83 hold quotes. Never more than 15 held, and the released ones are exactly those unmounted" (Review Focus 3)
    - "20 RELIANCE ticks in 1,000 ms call tileModel for RELIANCE at most 5 times, and for no other tile" (a spy on `model.tileModel`; Review Focus 3)
    - "Left and Right on the tabs show each list; an empty list says 'This list is empty on OpenAlgo web' and its tab has the focus"
    - "a refresh without the focused symbol gives the focus to the first tile; loading shows the focused 'Fetching your web watchlists…' tab, and the lists arriving give the first tile the focus" (Review Focus 5)
    - "OK on a tile: pickForChart({exchange: 'NSE', symbol: 'RELIANCE'}) and router.back() once, even on a double press; Back: router.back() and no pick"
    - "hints: a top-row tile, a lower row, the tabs, as Task 1 words them"
    - "a rising tile's edge and change are tokens.trade.dark.profit; a falling one's loss"
    - "the watchlist keep-awake tag is active while the screen is in front"
    - "no BUY or SELL on the screen"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/features/watchlist` fails on the missing modules.
- [ ] **Step 3: Implement.**
  - Tiles take `flex: 2` of the row. The panel's place (`flex: 1`) stays empty until Task 6.
  - Tabs are a horizontal `ScrollView` of `TvButton` pills, and focusing one calls `setShown`.
  - Re-focus by remaking the element with a new key (TopBar's pattern).
  - The screen opens on `shown`, else the first list.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and so does the export chain (`scripts` changed).
- [ ] **Step 5: Commit.** `feat(watchlist): the web's lists as live tiles, a row at a time, and OK opens the symbol in the active pane`
- [ ] **Step 6: Push and CI.**

### Task 5: The top bar reaches the watchlist, and the search offers it

**Files:**
- Modify:
  - `src/ui/tv/TvButton.tsx`, `TvButton.test.tsx`
  - `src/features/chart/{TopBar.tsx,ChartScreen.tsx,SearchScreen.tsx,copy.ts}`
  - `screen.test.tsx`, `search.test.tsx`
  - `test/appRoutes.test.tsx`

**Interfaces:**
- Consumes:
  - Task 4's `/watchlist` and `pickForChart`
  - Task 2's `useWatchlists`
- Produces:
  - `TvButton` gains `dense?: boolean`: caption words and `paddingHorizontal: spacing.sm`. Every top bar button is dense.
  - The top bar:
    - `TopItem` adds `'watchlist'`, and `TopBar` gains `onWatchlist(): void`.
    - It also gains `onFocus?: (item: TopItem) => void`.
    - testID `top-watchlist`, placed between the spacer and Layout.
  - In ChartScreen:
    - `AwayFrom = 'symbol' | 'pane' | 'watchlist' | 'optionChain'`.
    - `openAway(href: Href, from: AwayFrom)` replaces `openSearch` and keeps the `SEARCH_OPEN_GUARD_MS` guard.
    - The return effect sends a no-pick return from `'watchlist'` to `focusTop('watchlist')`.
  - Copy:
    - `CHART_COPY.watchlist = 'Watchlist'`
    - `HINT_COPY.topBarOpen = 'OK: open · Left/Right: move · Down: chart'`, for Watchlist, Layout and Settings
    - `SEARCH_HINT.fieldWatchlist = 'Type a symbol · Down: your watchlist'`
    - `SEARCH_COPY.fromWatchlist = (name: string) => \`From your watchlist: ${name}\``

- [ ] **Step 1: Write the failing tests.**
  - `TvButton.test.tsx`: `dense` sets `fontSize 16` and `paddingHorizontal 8`.
  - `screen.test.tsx` (Review Focus 1, 5):
    - `BAR` gains `'top-watchlist'` before `'top-layout'`, and `topBarLaidOut()` measures at `size.caption`.
    - Measured at the longest symbols and every library chart type, every button except `topbar-charttype` is whole, and `used <= room`.
    - A weekly NIFTY option at Candles and 15m is all whole, and `weekly.room` is `960 - 2 * 48 - 7 * 8 - 8`.
    - "Watchlist opens /watchlist once on a quick double press"
    - "Back from the watchlist with no pick gives the top bar's Watchlist the focus"
    - "a pick from the watchlist goes into the active pane, which is maximized and focused, and is markTvChange'd once shown"
    - "the top bar's hint is 'OK: open …' on Watchlist, Layout and Settings, and 'OK: change …' on the value buttons"
  - `search.test.tsx`:
    - "with the field empty, the shown list's symbols are rows under 'From your watchlist: Banks', and the field's hint is 'Type a symbol · Down: your watchlist'"
    - "a watchlist row picks for that pane"
    - "typing replaces the rows; clearing the field brings them back"
  - `appRoutes.test.tsx`: "the chart's Watchlist reaches /watchlist, and Back returns to the chart".
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/ui/tv src/features/chart test/appRoutes` fails: there is no `top-watchlist`, and the room assertions fail.
- [ ] **Step 3: Implement.** No other change to the pick effect is needed: a pick with `pane: null` goes to `targetPane`.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass and the five CI checks exit 0.
- [ ] **Step 5: Commit.** `feat(chart): the top bar's Watchlist, dense pills so every button fits, and the search offers the watchlist`
- [ ] **Step 6: Push and CI.** This APK is the first that reaches the watchlist on the TV.

### Task 6: The depth panel follows the focused tile

**Files:**
- Create:
  - `src/features/watchlist/depth.ts`, `depth.test.ts` (`ladderRows` from the phone's `src/features/depth/model.ts`)
  - `src/features/watchlist/useDepthPanel.ts`
  - `src/features/watchlist/DepthPanel.tsx`
- Modify:
  - `src/features/watchlist/{WatchlistScreen.tsx,copy.ts}`, `watchlist.test.tsx`
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `useRested`, `useQuoteFrom`, `realtime.acquire` and `realtime.status()`/`onStatus`
  - `polling.register({kind: 'depth'})`, `api.call('depth', {symbol, exchange}, DepthSchema)`, `depthRestToPatch` and `store.put`
  - `isExchangeOpen`, `istTime` and `format`
- Produces:
  - Constants: `DEPTH_REST_MS = 300`, `DEPTH_STREAM_WAIT_MS = 2_000`, `DEPTH_LEVELS = 5`.
  - `ladderRows(depth: { buy: readonly DepthLevel[]; sell: readonly DepthLevel[] } | undefined, n: number): { bids: LadderRow[]; asks: LadderRow[] }`, changed so that `share` is a level's quantity over the largest of both sides.
  - `buyShare(totalBuy?: number, totalSell?: number): number | null`.
  - `isIndex(exchange: string): boolean` (`/_INDEX$/`).
  - `DepthLine = 'index' | 'noDepth' | 'readFailed' | null`.
  - `useDepthPanel(item: WatchItem | null): { quote: Quote | undefined; line: DepthLine; closed: boolean }`.
  - `DEPTH_COPY`: `index`, `noDepth`, `closed`, `readFailed: 'Market depth could not be read'`, `updated: (ms) => \`Updated ${istTime(ms)}\``, and the labels `Qty`, `Bid`, `Ask`, `Buy`, `Sell`, `Open`, `High`, `Low`, `Prev close`, `Volume`, `ATP` and `Circuit`.
  - The panel is not focusable. testIDs: `wl-depth`, `wl-depth-line`, `wl-depth-bid-<i>`, `wl-depth-ask-<i>`, `wl-depth-ratio`, `wl-depth-circuit`, `wl-depth-updated`.

- [ ] **Step 1: Write the failing tests.**
  - `depth.test.ts`:
    - Bids of quantity 400 and asks of 1000 give shares 0.4 and 1.
    - `buyShare(120_000, 90_000)` is `120/210`, and `buyShare(0, 0)` is `null`.
    - `isIndex('NSE_INDEX')` and `isIndex('MCX_INDEX')` are true; `isIndex('NSE')` is false.
  - `watchlist.test.tsx` (Review Focus 3, 4):
    - "focus passing three tiles 100 ms apart acquires depth for none of them; resting 300 ms on HDFCBANK acquires {mode: 3, depth: 5} for it once, and moving on releases it"
    - "the panel shows HDFCBANK's 5 bids and 5 asks, Buy and Sell totals with the ratio bar, O, H, L, Prev close, Volume, ATP and 'Updated 10:42:13'; the circuit row only when both limits are sent"
    - "NSE_INDEX:NIFTY: no mode-3 acquire; 'Indices have no market depth' with open, high, low and close"
    - "feed live, no depth tick within 2,000 ms: exactly one POST /api/v1/depth; an empty book shows 'Your broker sends no depth for this symbol' and the quote's values; 20 s later still one POST"
    - "feed polling: the depth comes from the polling engine's depth consumer (POST /api/v1/depth every 2,000 ms home), and stops on leaving"
    - "at 18:00 IST and on Saturday 11:00 the panel says 'Market closed' and keeps the last values"
    - "10 depth ticks in 1,000 ms re-render the panel at most 5 times"
    - "bid bars are trade.buy, ask bars trade.sell"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/features/watchlist` fails: there is no `wl-depth`.
- [ ] **Step 3: Implement.**
  - The rested item is `useRested(focusedItem, DEPTH_REST_MS, key)`.
  - While the feed is live, there is no depth polling consumer. While it is polling, register one.
  - Record `ladderRows` in the ledger. Its scale is the panel's largest quantity, not each side's own, and the phone does not need the change.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass and the five CI checks exit 0.
- [ ] **Step 5: Commit.** `feat(watchlist): the market depth panel follows the resting focus, one depth subscription at a time`
- [ ] **Step 6: Push and CI.**

### Task 7: The option chain's data

**Files:**
- Copy from mobile `77b8a83`:
  - `src/market/options/{schemas.ts,expiry.ts}` and `expiry.test.ts`, unchanged
  - `src/market/options/live.ts` and `live.test.ts`, partial
  - `test/helpers/chains.ts`, unchanged
  - `src/features/optionchain/model.ts` and `model.test.ts`, partial
- Create:
  - `src/market/options/target.ts`, `target.test.ts`
  - `src/features/optionchain/useOptionChain.ts`, `useOptionChain.test.tsx`
- Modify: `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `api.call('expiry' | 'optionchain', …)` and `polling.register({kind: 'custom'})`
  - `realtime.status()`, `pollNetwork` and `isExchangeOpen`
  - `derivativeOf` and Task 2's `WatchItem`
- Produces:
  - Copied unchanged: `ExpirySchema`, `OptionChainSchema`, `OptionChain`, `ChainRow`, `ChainLeg`, `toDdmmmyy`, `toDashed`, `expiryInstantMs`, `parseOptionSymbol` and `optionsExchangeOf`.
  - From `live.ts`, partial: `STRIKE_COUNTS`, `DEFAULT_STRIKE_COUNT` (10), `CHAIN_REFRESH_LIVE_MS`, `QuoteOf`, `mergeLeg`, `mergeRow`, `underlyingOf` and `needsFutures`. Left out, because the TV does not reprice: `livePricing`, `priceRow`, `liveChain`, `chainExpiryTs`, `FORWARD_THROTTLE_MS` and `ChainPricing`.
  - In `target.ts`:
    - `INDEX_OPTION_UNDERLYINGS`, from the phone's `src/market/optionChain.ts`.
    - `ChainTarget = { optionsExchange: string; underlying: string }`.
    - `DEFAULT_TARGET = { optionsExchange: 'NFO', underlying: 'NIFTY' }`.
    - `chainTargetOf(exchange: string, symbol: string): ChainTarget | null`.
    - `pickerTargets(items: readonly WatchItem[]): ChainTarget[]`, distinct and in order.
  - From `model.ts`, partial: `LadderRow`, `LadderItem`, `ladderItems`, `strikeId`, `maxOi`, `changePct`, `GREEKS`, `GREEK_LABEL`, `GREEK_DP`, `greekOf`, `expiryLabel`, `daysTo`, `expiryChip`, `refreshFailed`, `noStrikes`, `noExpiries`, `chainTotals` and `footerLine`, with `istTime` taken from `src/ui/clock.ts`. Plus the TV-only `chainEveryMs(live: boolean, network: 'home' | 'tunnel'): number`.
  - `useOptionChain(target: ChainTarget, expiry: string | null): OptionChainView`, where:
    - `OptionChainView = { expiries: { kind: 'loading' } | { kind: 'ready'; list: string[] } | { kind: 'failed'; message: string }; expiry: string | null; chain: { kind: 'loading' } | { kind: 'ready'; chain: OptionChain; at: number; refreshFailedAt: number | null } | { kind: 'failed'; message: string }; retry(): void }`
    - Expiry body: `{symbol: underlying, exchange: optionsExchange, instrumenttype: 'options'}`.
    - Chain body: `{underlying, exchange: optionsExchange, expiry_date: DDMMMYY, strike_count: 10, with_greeks: true}`.
    - The poll is a `custom` consumer at `chainEveryMs`, active while the screen is.

- [ ] **Step 1: Write the failing tests.**
  - `target.test.ts` (each line is an input, then its target):
    - `NSE_INDEX:NIFTY` gives `{NFO, NIFTY}`.
    - `BSE_INDEX:SENSEX` gives `{BFO, SENSEX}`.
    - `NSE_INDEX:INDIAVIX` gives `null`.
    - `NSE:RELIANCE` gives `{NFO, RELIANCE}`.
    - `BSE:RELIANCE` gives `null`.
    - `NFO:NIFTY02DEC2626000CE` and `NFO:BANKNIFTY30DEC26FUT` give their underlying on NFO.
    - `BFO:SENSEX04DEC2685000PE` gives `{BFO, SENSEX}`.
    - `MCX:CRUDEOIL19DEC26FUT` gives `{MCX, CRUDEOIL}`.
    - `CRYPTO:BTCUSD` gives `null`.
    - `pickerTargets` over `NSE_INDEX:NIFTY`, `NFO:NIFTY02DEC2626000CE` and `NSE:RELIANCE` gives `[{NFO, NIFTY}, {NFO, RELIANCE}]`.
  - `model.test.ts`:
    - The phone's "one live spot marks ATM, the money and its own place (ux OC-3)".
    - `chainEveryMs(true, 'home')` is `30_000`, `(false, 'home')` is `5_000` and `(false, 'tunnel')` is `10_000`.
  - `live.test.ts`: the phone's `mergeLeg`, `mergeRow` and `underlyingOf` cases.
  - `useOptionChain.test.tsx`, with `chainReply` from `test/helpers/chains.ts`:
    - "reads the expiries, then the nearest expiry's chain with with_greeks true and strike_count 10"
    - "switching the expiry twice fast shows only the last reply"
    - "live: the chain every 30,000 ms; polling home: 5,000; tunnel: 10,000; the screen hidden: none"
    - "a failed refresh keeps the rows and sets refreshFailedAt"
    - "no expiries: ready with list []; retry() reads the list again"
    - "a failed first read: failed with userMessage"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/market/options src/features/optionchain` fails on the missing modules.
- [ ] **Step 3: Implement.** Copy the files, cut the partial ones, and fix their imports. `test/helpers/chains.ts` needs no change. Record every row in the ledger (milestone 3, task 7), and note under "Not copied, on purpose" that the Black-76 engine and repricing were left out.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass and the five CI checks exit 0.
- [ ] **Step 5: Commit.** `feat(options): the option chain's expiries, chain poll and live leg merge, from the phone`
- [ ] **Step 6: Push and CI.**

### Task 8: The option chain screen, from the top bar

**Files:**
- Create:
  - `src/features/optionchain/{copy.ts,StrikeRow.tsx,ExpiryRow.tsx,UnderlyingPicker.tsx,OptionChainScreen.tsx}`
  - `optionchain.test.tsx`
  - `src/features/chart/away.ts`
  - `src/app/(app)/optionchain.tsx`
- Modify:
  - `src/features/chart/{TopBar.tsx,ChartScreen.tsx,copy.ts}`, `screen.test.tsx`
  - `test/appRoutes.test.tsx`
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/features/optionchain`)

**Interfaces:**
- Consumes: Task 7's data, `pickForChart`, `WindowedRows`, `centredFirstRow`, `useLiveQuote`, `useKeepAwake`, `useWatchlists` and `SearchSchema`.
- Produces:
  - Constants: `LADDER_ROWS_SHOWN = 7`, `OPTION_CHAIN_KEEP_AWAKE_TAG = 'openalgo-tv-option-chain'`.
  - Hrefs: `optionChainHref(inst: Inst | null): Href` gives `/optionchain?exchange=<EX>&symbol=<SYM>` (each part encoded), or `/optionchain` when null. `watchlistHref = '/watchlist'`.
  - `OptionChainScreen({ from: Inst | null })` opens on `(from && chainTargetOf(from.exchange, from.symbol)) ?? DEFAULT_TARGET`.
  - `CHART_COPY.optionChain = 'Option chain'`; its top bar hint is `HINT_COPY.topBarOpen`.
  - The top bar: `TopItem` adds `'optionChain'`, `onOptionChain(): void`, and testID `top-optionchain` between `top-watchlist` and `top-layout`.
  - `CHAIN_COPY`:
    - `underlying: (u) => \`Underlying: ${u}\``
    - `view: { price: 'View: Prices', greeks: 'View: Greeks' }`
    - `search: 'Search for an underlying'`, `indices: 'Indices'`, `fromWatchlist: 'From your watchlist'`
    - `retry: 'Try again'`
  - `CHAIN_HINT`:
    - `leg: 'OK: open chart · Up/Down: strikes · Left/Right: call or put · Back: return to chart'`
    - `expiry: 'OK: show this expiry · Left/Right: move · Down: strikes · Back: return to chart'`
    - `header: 'OK: open · Left/Right: move · Down: expiries · Back: return to chart'`
    - `picker: 'OK: show its option chain · Back: close'`
    - `retry: 'OK: try again · Back: return to chart'`
  - testIDs: `oc-screen`, `oc-underlying`, `oc-view`, `oc-expiry-<DDMMMYY>`, `oc-ce-<strikeId>`, `oc-pe-<strikeId>`, `oc-spot`, `oc-footer`, `oc-error`, `oc-retry`, `oc-picker`, `oc-hint`.

- [ ] **Step 1: Write the failing tests.**
  - `optionchain.test.tsx`:
    - "from NSE_INDEX:NIFTY: NIFTY on NFO, the nearest expiry, 21 strikes with the spot row, the ATM row centred, and the ATM call focused"
    - "only mounted rows' legs hold mode-1 quotes (at most 18), and leaving releases all and stops the poll"
    - "OK on a call: pickForChart({exchange: 'NFO', symbol: <its symbol>}) and router.back() once"
    - "View: Prices shows OI, IV, Change and LTP each side; View: Greeks shows Delta, Gamma, Theta and Vega"
    - "an expiry pill shows its chain, and the new chain's ATM call has the focus" (Review Focus 5)
    - "no expiries: 'No option expiries for RELIANCE.' with Try again focused; a failed read: its sentence with Try again; a failed refresh keeps the rows and the footer says 'Couldn't refresh at 10:42:13. Retrying.'"
    - "the picker lists the field, then NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX, SENSEX50, then the shown list's underlyings; typing RELI lists NSE:RELIANCE, whose chain opens on NFO; Back closes the picker and Underlying has the focus"
    - "while the first reads are out, the header, the expiry row and empty ladder rows show (the screen's layout, no spinner)"
    - "Back with no picker open: router.back() and no pick"
    - "no BUY, SELL or ticket anywhere on the screen"
    - "the option chain keep-awake tag is active while the screen is in front"
  - `screen.test.tsx` (Review Focus 1):
    - `BAR` gains `'top-optionchain'`. At the longest symbols and every chart type, every button except the chart type is whole and the row is within 792 dp. A weekly NIFTY option at Candles and 15m keeps all eight whole, and `room` is `960 - 2 * 48 - 8 * 8 - 8`.
    - "Option chain opens /optionchain?exchange=NFO&symbol=NIFTY02DEC2626000CE for the active pane once on a double press, and Back with no pick focuses it; its hint is 'OK: open · Left/Right: move · Down: chart'"
  - `appRoutes.test.tsx`: "the chart reaches the option chain, and a leg's pick shows in the active pane".
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/features/optionchain src/features/chart test/appRoutes` fails.
- [ ] **Step 3: Implement.**
  - The ladder's items are `ladderItems(rows, chain.underlying_ltp)`, and the spot item is not focusable.
  - The header's spot is live through `underlyingOf` at mode 2, or `underlying_ltp` when that is null.
  - Each half calls `useLiveQuote(optionsExchange, leg.symbol, 1, LIVE_EVERY_MS)` and `mergeLeg`.
  - The picker is a focus guide that traps the focus while it is open.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and so does the export chain (`scripts` changed).
- [ ] **Step 5: Commit.** `feat(optionchain): the option chain at TV size from the top bar, and a leg opens in the active pane`
- [ ] **Step 6: Push and CI.**

### Task 9: Check on the owner's TV in market hours, and open the pull request

**Files:**
- Modify:
  - `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md`: 5.2 and 5.4 "Checked on the owner's TV", 6.3 memory with the screens open, and the walk's press counts under 5.0
  - `README.md` (status: watchlist and option chain)
- Fixes found here each get a test-first commit of their own before Step 6.

**Interfaces:**
- Consumes:
  - the CI artifact `android-tv-apk`
  - `scripts/install-tv.mjs 192.168.1.9 <apk>`
  - `scripts/tv-check.mjs 192.168.1.9 launch|shot|keys|mem|log`

- [ ] **Step 1: Install.**
  - Rebase onto `main` if the M2 PR has merged, then Push and CI.
  - Run `gh run download <id> -n android-tv-apk -D dist-tv`, then `node scripts/install-tv.mjs 192.168.1.9 dist-tv/<apk>`.
  - Use NSE hours (09:15 to 15:30 IST), and finish before the server's 03:00 IST logout.
- [ ] **Step 2: Run the scripted walk.** Screenshots go to `dist-tv/` and are not committed. Record each path's key count.
  - `launch`
  - keys to the top bar's Watchlist, then `shot wl`
  - `keys down` x 30 through a 250-symbol list (rest 1 s at row 10), then `shot wl-deep`
  - `keys select` on a tile: `shot picked` shows it maximized, then `keys back` shows the grid with it in place
  - the same path to Option chain, an expiry and a leg: `shot oc`, then `shot oc-leg`
  - `log`: `scanLog` finds no token-shaped text
- [ ] **Step 3: The owner's check.**
  - Tiles: prices and changes move, and depth follows the resting focus with 5 levels, the totals and the ratio bar.
  - NIFTY: the index sentence with OHLC.
  - Any symbol the broker gives no depth for: the no-depth sentence.
  - The default list on a 2.0.3.8 profile, if one is to hand.
  - The option chain: live LTPs move, and the Greeks refresh with the 30 s poll.
  - The top bar's 16 sp words read from 3 m.
  - 3 or 4 columns: the owner's pick. 4 changes only `TILE_COLUMNS`, with its tests.
- [ ] **Step 4: The first-time-person walk (5.0 item 9).** Reach the watchlist, open a symbol, zoom, change the layout, return to the chart, then open the option chain, pick an expiry and open a leg. Record each step's presses beside the scripted count. Any step that confuses, or that takes more than twice the scripted presses, is a fix.
- [ ] **Step 5: Memory on the 32-bit TV.** Run `tv-check mem`:
  - on the 4-pane chart
  - with the watchlist open over it, after scrolling a 250-symbol list down and back
  - with the option chain open 10 minutes
  - every 10 minutes through a 30-minute soak, alternating watchlist, chain and chart

  M2's rule holds: app plus renderer PSS at or under 400 MB, and no renderer loss or low-memory kill. Anything over that goes to the owner before the PR.
- [ ] **Step 6: Record and open the PR.**
  - Write the figures, the press counts and the owner's picks into the design and README.
  - Commit `docs: the watchlist and the option chain checked on the owner's TV`, then Push and CI.
  - Open the PR `feat/m3-watchlist` into `main`. Its body has the CI run, the screenshots described, the memory figures, the press counts and the owner's check, and ends with the attribution line.
  - Merging needs the owner's OK.
