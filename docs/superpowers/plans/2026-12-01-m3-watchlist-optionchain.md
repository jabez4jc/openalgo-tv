# OpenAlgo TV Milestone 3: the watchlist with market depth, and the option chain

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the chart's top bar reaches two new screens. The watchlist shows the trader's OpenAlgo web watchlists as live tiles, with a market depth panel that follows the focused tile. The option chain shows live LTPs, OI, IV and Greeks. OK on a tile or a leg opens that symbol in the active pane, full screen. A server older than 2.0.3.9 shows a default list. Every task ends with a CI-built APK that can be installed, and the milestone is checked on the owner's Xiaomi TV during market hours and after the NSE close.

**Architecture:**
- **Lists.** The web's lists come from one read-only device route (OpenAlgo 2.0.3.9). A small controller beside chart sync (`src/core/watchlists`) reads them on every app open, with the device token and an ETag. It keeps them per profile and deletes them when the sign-in ends.
- **Prices.** Live prices come from Milestone 2's feed: one device WebSocket, with polling as the fallback. Screens read it through the phone's `useQuote` and `useLive` hooks, adapted to throttle re-renders. As on the phone, one batched `multiquotes` snapshot seeds the tiles a screen mounts, so a price shows before the first tick and after the close.
- **Market hours.** "Market closed" comes from the server's holiday-aware calendars that the chart already reads once per services container, shared from `src/market/chart`, with the fixed hours as the fallback until they are read.
- **Rows.** Each screen draws its rows in a hand-windowed list. Only the rows on screen and one row either side are mounted, so only they hold quotes. Rows follow the focused item by its key, so a refresh that moves things never loses the focus.
- **Screens.** The watchlist (`src/features/watchlist`) and the option chain (`src/features/optionchain`) are routes pushed over the chart. A pick goes back through the chart's `pickForChart`, the same path the symbol search uses.
- **Limits.** Nothing places an order, and nothing is written to OpenAlgo.

**Tech Stack:** Expo 58, react-native-tvos 0.88.1-0 (Android's focus engine, `TVFocusGuideView`), expo-router, zustand, zod, expo-keep-awake, jest (`native` and `dom` projects), node:test, dependency-cruiser, gitleaks, adb, gh. No new package: no FlashList, TanStack Query or expo-sqlite.

**Spec:** `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md` and `CLAUDE.md`. The spec sections used are:
- 5.0, the UX bar
- 5.2
- 5.3: the top bar, and "Where a picked symbol opens"
- 5.3.1, keep-awake
- 5.4, 6.3, 8, 9, 11, 13 and 14

Task 1 amends these sections. Owner decisions made since the spec was drafted:
- No voice, anywhere (ruling M2-R21).
- The TV keeps its own changes (rulings M2-R12 and M2-R13).
- One 0.1.0 release holds Milestones 2 and 3. That release is a later plan, and it includes design 11's Maestro TV e2e, which the release process requires.

## Global Constraints

- **Branch:** `feat/m3-watchlist`, cut from `feat/m2-chart` at `7911be2`. The M2 pull request (#2) merged into `main` at `4731e9a` on 2026-12-01. Before Task 1, run `git fetch origin && git rebase origin/main`; the first push after it, and after any later rebase, uses `--force-with-lease` (Push and CI). Open the PR into `main` at the end; merging needs the owner's OK.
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
- **Layout:** 960x540 dp inside the safe area: 48 dp at the sides, 27 dp top and bottom, so 864 x 486 dp of content. Colours come from `src/ui/tokens.ts` only. Rises and falls use `trade.profit` and `trade.loss`. Bid bars and Buy use `trade.buy` (green); ask bars and Sell use `trade.sell` (red). No text below `type.caption` (16 sp) on either screen (Task 1).
- **Watchlist data and cost (5.2), word for word:**
  - "live quotes only for the tiles on screen and one row either side; market depth for one symbol at a time, switched once focus has rested on a tile for about 300 ms ... at most 4 updates a second per tile and for the panel. Depth comes over the WebSocket's depth mode, with one REST `/api/v1/depth` read when the stream gives none."
  - "Market closed: the last values stay, with "Market closed" in the panel."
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
- **Keep-awake (5.3.1):** "Milestone 3 adds Watchlist and Option chain to the screens that keep it." and "a chart that cannot be shown" lets the screensaver run. Each screen has its own tag: `openalgo-tv-chart` (unchanged), `openalgo-tv-watchlist` and `openalgo-tv-option-chain`.
- **Security (9), word for word:** "it never reaches the WebView, a bridge message, a log, a crash report or a backup". A list read sends the token only in its `Authorization` header and logs only `watchlists.lists <status> <ms>` (or `watchlists.lists unreadable`).
- **Timings:**

  | Constant | Value (ms) |
  |---|---|
  | `DEPTH_REST_MS` (the focus rests, then the panel or the shown list switches) | 300 |
  | `LIVE_EVERY_MS` (no two renders of a tile or the panel closer than this) | 250 |
  | `DEPTH_STREAM_WAIT_MS` (no priced depth tick yet, so one REST read) | 2,000 |
  | `OPEN_WAIT_MS` (chart sync's; the lists' loading view ends after it) | 3,000 |
  | `CHAIN_REFRESH_LIVE_MS` (the chain's poll while the feed is live) | 30,000 |
  | `POLL_RATES.optionchain` (the chain's poll while polling) | 5,000 home / 10,000 tunnel |
  | `MARKET_OPEN_RECHECK_MS` (an open screen re-reads "Market closed") | 60,000 |
  | `LONG_BACKGROUND_MS` (an app open) | 120,000 |
  | `SEARCH_OPEN_GUARD_MS` (every screen the top bar opens) | 1,000 |
  | `SEARCH_DEBOUNCE_MS` | 400 |

  `SEARCH_MAX_ROWS` is 50: no list of rows the search or the underlying picker offers mounts more.
- **The clock in tests:** every screen and hook test that polls or reads market hours pins the clock in `beforeEach` with `jest.useFakeTimers({ now: Date.UTC(2026, 11, 1, 5, 12, 13) })` (Tuesday 10:42:13 IST, NSE open). A case about another hour sets its own clock: 18:00 IST is `Date.UTC(2026, 11, 1, 12, 30)`, Saturday 11:00 IST is `Date.UTC(2026, 11, 5, 5, 30)`, and the holiday case is Friday 2026-12-25 11:00 IST, `Date.UTC(2026, 11, 25, 5, 30)`. No result may depend on the hour CI runs at.
- **Code copied from the phone:** the source is openalgo-mobile at `77b8a83`. For every path copied here, its tree is the same as at the v0.2.0 merge `c1963f7` and at mobile HEAD `f085058`. Each task records its copies in `docs/shared-from-mobile.md` under its own section "(milestone 3, task N)", with:
  - an intro
  - the table `| Mobile path | Mobile commit | TV path | What changed |`, giving each test its own row and naming a partial copy's symbols (or kept cases) in parentheses
  - "Written for the TV (not a copy):", naming the phone file each TV rewrite stands for
  - "Not copied, on purpose:"

  Each commit says whether the phone needs the same change.
- **Boundaries:** `features/*` imports another feature only through its `index.ts`. `scripts/no-orders.test.mjs` `SCANNED` gains each new folder as it is created: `src/core/watchlists`, `src/features/watchlist` and `src/features/optionchain`. Task 8 adds the option and GTT order routes to `ORDER_WORDS`.
- **CLAUDE.md applies.**
  - Write the test first.
  - Before every push, run `npm run lint && npm run typecheck && npm test && npm run test:scripts && npm run boundaries`, checking each exit code and never piping into `tail`.
  - A change to `src/dom`, `package.json` or `scripts` also runs the export chain: `npm run export && node scripts/check-dom-export.mjs dist-export && npm run bundles && node scripts/check-bundle-keys.mjs dist-export && gitleaks dir --redact --config .gitleaks.toml dist-export`.
  - Every code task also runs `npm run export && npm run bundles` at its Step 4. The android bundle has about 185 KB of room (5% of 3,701,733 bytes). A bundle past its budget (`bundle-baseline.json`, growth `0.05`) gets its own commit before the task's, `chore(bundles): rebaseline <bundle> for <what grew and why>`, made with the repo's rebaseline script and named in the PR body.
  - Run at most two heavy jobs at once.
  - No emojis.
- **Push and CI (the last step of every task):**
  1. Run `gitleaks git --redact . && git push`. After a rebase, run `gitleaks git --redact . && git push --force-with-lease`.
  2. Run `gh workflow run ci.yml --ref feat/m3-watchlist`. CI runs on its own only for `main` and pull requests.
  3. Run `gh run list --workflow ci.yml --branch feat/m3-watchlist --event workflow_dispatch --json databaseId,headSha -L 5` and take the run whose `headSha` equals `git rev-parse HEAD`. The dispatch takes seconds to register: until that run is listed, list again every 10 s. Then run `gh run watch <id> --exit-status`.

  The task is done when every job is green and that run carries the `android-tv-apk` artifact for the controller to install.
- **The owner's server:** the TV at `192.168.1.9` reaches `http://192.168.1.6:5000`. Nothing on the Mac touches that server, its ports 5000 and 8765, or `/Users/openalgo/openmobile/openalgo`.

## Review Focus

1. **The fullest rows at TV size.**
   - The top bar: eight buttons, the widest symbols (`WWWWWWWWWWWWWWW…`, `BAJAJ-AUTO 10000 CE 30 Dec`), interval `240m`, and every chart type in the library. Every button except the chart type stays whole, and the row is within 792 dp (960 - 96 - 8 x 8 - 8). A weekly NIFTY option at Candles and 15m shows all eight buttons whole.
   - The fullest tile, `NFO:BAJAJ-AUTO30DEC2610000CE`: `BAJAJ-AUTO`, `10000 CE 30 Dec`, `1,30,000.00` and `-12,345.60 (-10.00%)`, each within the tile's inner width and together within its inner height.
   - The fullest depth panel: the header `BAJAJ-AUTO 10000 CE 30 Dec`, the level row `99.9L 1,30,000.00 1,30,000.00 99.9L`, the totals, the stats, the circuit line and `Market closed` beside `Updated 10:42:13`, within the panel; the broker sentence within two lines.
   - The fullest ladder row: Prices `12.5Cr · 245.67 · +1,234.50 · 12,345.65` and Greeks `99.99 · -99.99 · 0.0012 · -0.5000`, each within its column, and 7 rows plus the screen's other rows within 486 dp.
   - Measured in Roboto (`test/helpers/textWidth.ts`), no text below 16 sp. Tasks 4, 5, 6 and 8 test this, and Task 9 reads all four from 3 m.
2. **Every kind of server and reply for the lists.**
   - 2.0.3.8 (discovery answers with no block): "Default list" with the update line.
   - Discovery gets no answer: the copy with the stale line, or the default list with the unreachable line; never the update line.
   - Signed in on 2.0.3.8, server since upgraded to 2.0.3.9: the next app open reads discovery once, then the web lists.
   - 304: the kept copy. A 200 the TV cannot read: the copy kept, its ETag not stored.
   - 429, 401 after its one retry, or no answer: the copy with the stale line, or without a copy the default list with the unreachable line, and Try again.
   - 403: the default list with the no-scope line, and the copy deleted.
   - No reply within 3,000 ms and no copy: the default list with the unreachable line, never an endless "Fetching".
   - A copy made under another sign-in: deleted when read. No token in any log line or stored value.
   - Zero lists: one empty tab. 300 items: 250 kept.
   - Sign-out, or a sign-in the server ended: the copy deleted.
   - Each of these shows its own sentence on screen.

   Tasks 2 and 4 test this.
3. **Scrolling fast through a 250-symbol list.**
   - At most 15 tiles hold quotes at any moment, and they are always the mounted rows. Each newly mounted row is seeded by one `multiquotes` read; rows already seeded are not read again.
   - Depth is acquired only for a tile the focus rested on for 300 ms, never for one it passed. A tab the focus passes shows nothing and acquires nothing.
   - 20 ticks a second re-render that tile with no two renders closer than 250 ms, and the last tick shows within 250 ms of it. No other tile re-renders, and moving the focus re-renders none.

   Tasks 3a, 4 and 6 test this.
4. **The depth panel at any hour, with any broker.**
   - An index (`NSE_INDEX:NIFTY`): no depth subscription, its sentence, and open, high, low and close.
   - Feed live, no priced depth tick for 2,000 ms (none, or five price-0 levels): exactly one `POST /api/v1/depth`. An empty or all-zero book in open hours gives the no-depth sentence with no second read.
   - Feed not live (polling, reconnecting): depth comes from the polling engine; back to live, the poll stops and the 2,000 ms wait runs again.
   - `NSE:HDFCBANK` at 18:00 IST with the feed live and no tick: the tile and the panel show the snapshot's values, an all-zero REST book gives "Market closed" and never the broker sentence. The same on Saturday 11:00, and on the NSE holiday 2026-12-25 at 11:00.
   - `MCX:CRUDEOIL19DEC26FUT` at 18:00 IST is open, and `CRYPTO:BTCUSD` is never closed.

   Tasks 3b, 4 and 6 test this.
5. **Focus is never lost when things change under it.**
   - A list refresh removes the focused symbol: the first tile takes the focus. It removes the shown list: the first list shows and its tab takes the focus. It inserts rows above the focused tile: the same tile keeps the focus and stays shown.
   - Lists arrive while loading: the focus moves from the loading tab to the first tile.
   - A chain refresh shifts the strikes by one, or the spot row crosses a strike: the focused leg keeps the focus and stays shown. A refresh without the focused strike: the nearest strike's same side takes the focus.
   - Back from the watchlist or the option chain with no pick: the focus goes to that button in the top bar. A pick: the active pane, maximized, takes the focus.
   - A new expiry's chain: the ATM call takes the focus. A failed read: its one button takes it.

   Tasks 4, 5 and 8 test this.

---

### Task 1: The design records Milestone 3's decisions

**Files:**
- Modify: `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md`

**Interfaces:**
- Produces: the amended sections that Tasks 2 to 9 cite.

- [ ] **Step 1: Amend the design.** Each decision below is marked "Claude's call, Milestone 3 plan".
  - **5.0, Text size.** No text on the watchlist or the option chain is below `type.caption` (16 sp, the hint line's size). Line heights are `ceil(1.2 x size)`. Layout tests measure the fullest rows in Roboto (Review Focus 1).
  - **5.2, Screen rows.** Top to bottom, inside 864 x 486 dp: the tabs (36 dp of dense pills), the list line (32 dp), the tiles and the panel (370 dp), the hint line (24 dp), with 8 dp between them.
  - **5.2, Tiles.**
    - 3 columns (`TILE_COLUMNS`) and 3 rows on screen (`TILE_ROWS_SHOWN`). Tiles take two thirds of the width after a 16 dp gap, the panel one third. By the plan's arithmetic a tile is about 180 x 116 dp, and its inner box, inside the 3 dp ring and 4 dp padding, about 166 x 102 dp.
    - Four lines, no gaps between them: the name (`type.body` 20, bold), the detail (`type.caption` 16: the contract for a derivative, `26000 CE 2 Dec`, else the exchange), the price (`type.heading` 26, the live price large), and the change with its percentage (`type.caption` 16). A 4 dp range bar sits under them. A derivative's underlying is the name, so no two contracts look the same.
    - The rows are windowed by hand: those on screen and one either side are mounted. Rows are keyed by row index and tiles by `EXCHANGE:SYMBOL`. The window moves a row at a time to keep the focused tile shown, and after a list refresh it is recomputed from the focused tile's new index.
    - A repeated `EXCHANGE:SYMBOL` within a list is shown once, the first time.
    - When rows mount, one batched `multiquotes` read seeds the newly mounted tiles (the phone's snapshot), so a price shows before the first tick and after the close. A newer tick wins. The seeded set starts again each time the screen comes to the front.
  - **5.2, Depth panel.**
    - The panel switches 300 ms after the focus stops. It is not focusable.
    - Inside its 8 dp padding, top to bottom: the header (the name and contract, `type.caption` bold), the status line (the sentence on the left, `Updated 10:42:13` on the right), the level head, 5 level rows (quantities in `fmtOi`, prices in `fmtPrice`), the totals with the ratio bar, the stats as three rows of two label-over-value cells (Open, High, Low, Prev close, Volume, ATP), and the circuit line, with 2 dp between blocks. All at `type.caption`. When a sentence replaces the levels (index, no depth, read failed), it takes up to two lines.
    - Depth is WS mode 3 with 5 levels. A level priced 0 is not drawn, and a book with no priced level, from the stream or the read, counts as no depth. While the feed is live and no priced depth tick has come within 2,000 ms, there is one REST `depth` read. While the feed is not live (polling, reconnecting, or any other state), depth comes from the polling engine's depth consumer, which it skips while depth is live; back to live, the 2,000 ms wait and its one read run again.
    - "Market closed" comes from the server's calendars, timings and holidays, as the chart reads them once per services container. Until they are read, the fixed hours (`isExchangeOpen`) answer. An open screen checks again every 60,000 ms. `NSE_INDEX` and `BSE_INDEX` follow NSE and BSE, `MCX_INDEX` follows MCX, and CRYPTO is always open.
    - One line, in this order of precedence: index, then closed, then no depth, then read failed. While the symbol's market is closed, the panel never shows the no-depth sentence: it shows "Market closed" with the last priced book, or with the quote's values when there is none.
    - A failed read says `'Market depth could not be read'`, the quote's values stay, and the focus resting on the tile again reads once more.
    - Index exchanges are `*_INDEX`.
    - Quantity bars scale to the largest quantity on either side. Bars and Buy are `trade.buy`; Sell is `trade.sell`.
    - While the lists load, the tile area shows 3 x 3 empty tile frames and the panel an empty frame.
  - **5.2, Lines.** One line under the list tabs says one of:
    - `'from OpenAlgo web'`
    - the update sentence (discovery answered with no `watchlists` block)
    - `'Sign this TV in again with Charts ticked to see your web watchlists'` (403, or no `read:charts`)
    - `'Could not fetch your web watchlists: showing the default list'` (no copy)
    - `'Could not refresh your web watchlists: showing the last ones fetched'` (copy kept)
    - `'Fetching your web watchlists…'` (first read out, no copy, at most 3,000 ms; then the default list with the could-not-fetch line, and the read can still land)
    - The two could-not lines have one button, `Try again`, at the right end of the tabs row. The update and sign-in sentences have none, as chart sync's do.
  - **5.2, Hints.**
    - A tile in the top row: the spec's hint.
    - Any other row: `'OK: open chart · Arrows: move · Back: return to chart'`.
    - The tabs: `'OK or Down: symbols'` unless the list is empty, then `'Left/Right: lists'` when there is more than one list (else `'Right: try again'` when Try again shows), then `'Back: return to chart'`, joined by ` · `.
    - Try again: `'OK: try again · Back: return to chart'`.
    - A tab the focus rests on for 300 ms shows its list; OK on a tab shows it at once and moves the focus to its first tile. Up from the top row reaches the shown list's tab.
  - **5.2, The default list (section 13 decided).** `NSE_INDEX:NIFTY`, `NSE_INDEX:BANKNIFTY`, `BSE_INDEX:SENSEX`, `NSE:RELIANCE`, `NSE:HDFCBANK`, `NSE:INFY`, `NSE:TCS`, `NSE:ICICIBANK`, `NSE:SBIN`. These are the phone's default list widened to three rows of three.
  - **5.3, The top bar.**
    - From Milestone 3 its eight buttons are dense pills: caption-size words (16 sp, the hint line's size) and 8 dp side padding.
    - Measured in Roboto, body size cannot hold the symbol, the interval, Watchlist, Option chain, Layout and Settings beside a monthly option. Dense pills keep every button except the chart type whole at the longest option (Review Focus 1).
    - The TV check confirms the words read from 3 m (Task 9).
    - Watchlist, Option chain, Layout and Settings have the hint `'OK: open · Left/Right: move · Down: chart'`.
    - Back from the watchlist or the option chain with no pick returns the focus to its own button.
  - **5.3, Symbol search.** Before anything is typed, the search lists the shown watchlist's first 50 symbols under `'From your watchlist: <name>'`, and the field's hint is `'Type a symbol · Down: your watchlist'`. With the shown list empty there is no heading, and the hint stays `'Type a symbol · Back: return to chart'`. In the pane menu's Symbol entry, "watchlists in Milestone 3" now reads that way.
  - **5.3.1:** the three keep-awake tags (Global Constraints). The option chain releases its tag while its chain cannot be shown (a failed first read), as the chart does.
  - **5.4, The option chain at TV size.**
    - **Layout.** Top to bottom, inside 864 x 486 dp: a header row (44 dp) with `Underlying: NIFTY`, the live spot, and the view pill (`View: Prices` or `View: Greeks`); the expiry row (36 dp of dense pills), nearest first, using the phone's `expiryChip`; the column head (`type.caption`); the ladder; the footer with `footerLine`; the hint line; 8 dp between them. The ladder has 21 strikes (`strike_count` 10, ATM centred) plus the spot row, with 7 rows on screen (`LADDER_ROW_H` 38 dp, 4 dp between rows) and windowed like the tiles. Each row has a call half and a put half, each focusable, with 8 dp side padding and 4 dp top and bottom inside its ring, around a 96 dp strike column. Rows are keyed by `strikeId`.
    - **Columns.** Prices: `OI · IV · Change · LTP | Strike | LTP · Change · IV · OI`. Greeks: `Vega · Theta · Gamma · Delta | Strike | Delta · Gamma · Theta · Vega`. Each half's columns, outer to inner, are 68, 68, 94 and 94 dp with 6 dp between them. Values are `type.body` (20 sp).
    - **Live data.** While the feed is live, legs on mounted rows hold WS mode 1 for a live LTP, and the change follows it. While it is not live, the legs show the chain poll's values and register no polling consumers of their own. OI, IV and Greeks are the server's, from the chain poll. The poll runs every 30,000 ms while the feed is live, and every 5,000 home or 10,000 tunnel ms while polling. While the options exchange is closed, the chain is read once when the screen opens or the expiry changes, and not polled. There is no Black-76 repricing on the TV, because the web's engine is not in the phone's git.
    - **The spot.** The header's spot is live (mode 2 on the underlying). The ladder's spot row and its ATM and in-the-money shading follow the latest chain read, so a tick never re-renders a strike row. The two can differ by up to one poll; this is deliberate.
    - **Focus after a refresh.** The focus is kept as a strike and a side. After each chain read the window is recomputed from that strike's new place. If the strike is gone, the nearest strike's same side takes the focus.
    - **Where it opens.** On the active pane's underlying (`chainTargetOf`, which accepts only underlyings matching the phone's `/^[A-Z0-9&-]{1,40}$/`), else NIFTY on NFO. The first focus is the ATM call.
    - **The underlying picker.** Not a menu: a side panel with a search field over a windowed list, like the search's rows, of at most 50 rows: the index underlyings (`INDEX_OPTION_UNDERLYINGS`: NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX, SENSEX50), then the shown watchlist's underlyings. Typing searches as the symbol search does. A search that finds nothing says `No underlyings match <words>`; one that fails says the search's sentence with Retry. Back closes the picker.
    - **No expiries.** `No option expiries for <underlying>.` with one button, `Change underlying`, which opens the picker.
  - **6.3.** "The chart screen hidden (Settings or Search on top, …)" adds the watchlist and the option chain to the screens on top.
  - **8.**
    - `DeviceEndpointsSchema` (the profile's `auth.endpoints`) gains the `watchlists` block. While it holds no valid block, each app open reads discovery once. Only an answer with device sign-in on and no valid block means an old server; no answer means the lists could not be fetched.
    - The copy is kept as `oa.<pid>.webWatchlists` with its sign-in and origin. It is deleted at the end of the sign-in, and deleted when read under another sign-in.
    - 404 means an old server. 403 means no scope. 429, a 401 after its one retry, a 5xx or no answer keeps the copy. A 200 whose body cannot be read keeps the copy and does not store its ETag.
  - **11:** the Maestro TV e2e joins in the release plan (owner, 2026-12-01: the release is its own plan).
  - **14:** item 14 reads "2026-12-01: one 0.1.0 release holds Milestones 2 and 3; the release is a later plan".
- [ ] **Step 2: Check.** `npm run lint && npm run typecheck && npm test && npm run test:scripts && npm run boundaries` exits 0, and CI's emoji check passes on the file.
- [ ] **Step 3: Commit.** `docs(design): Milestone 3's decisions: text sizes, the dense top bar, the tile window and seed, depth reads and closed markets, the TV's option chain, the lists' copy`
- [ ] **Step 4: Push and CI** (Global Constraints). This is the first push after the rebase: `--force-with-lease`.

### Task 2: The web's watchlists reach the TV

**Files:**
- Create:
  - `src/core/watchlists/{contract.ts,schemas.ts,controller.ts}` with `schemas.test.ts` and `controller.test.ts`
  - `test/helpers/fakeXhr.ts` (the `Xhr` fake moved out of `src/core/chartsync/controller.test.ts`, which imports it from here)
  - `test/helpers/fakeWatchlists.ts`
- Modify:
  - `src/core/auth/contract.ts`
  - `src/core/auth/discovery.ts`, `discovery.test.ts`
  - `src/core/config/profile.ts`, `profile.test.ts`
  - `src/core/http/conditional.ts`, `conditional.test.ts`
  - `src/core/chartsync/controller.test.ts` (imports the moved fake; no case changes)
  - `src/core/services/services.tsx`, `services.test.ts`
  - `src/features/account/signOut.ts`, `signOut.test.ts`
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/core/watchlists`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `createConditionalGet`, `BearerSource` and `XhrFactory` (`core/http/conditional.ts`)
  - `ProfileStorage`
  - chart sync's `OpenKind`, `AppStateName`, `LONG_BACKGROUND_MS` and `OPEN_WAIT_MS`
  - the services' `readAvailability(): Promise<DeviceAvailability>`
- Produces:
  - In `core/auth/contract.ts`:
    - `WATCHLIST_PATHS = { lists: '/watchlist/api/device/lists' } as const`
    - `WatchlistsEndpoints = { version: number; lists: string }`
    - `DeviceEndpoints.watchlists?: WatchlistsEndpoints | null`
  - In discovery: `watchlistsOf(v, base)` follows `chartSyncOf`'s rules. It returns undefined when there is no block, and null when the block is unreadable or its URL is not the origin plus its path.
  - `DeviceEndpointsSchema` (`core/config/profile.ts`, the profile's `auth.endpoints`, beside `chartSync`) gains `watchlists: WatchlistsEndpointsSchema.nullable().optional().catch(null)`. `sameEndpoints` and `readAvailability` compare `auth.endpoints`, so an upgraded server's new block is seen.
  - `ConditionalRequest.area?: string` (default `'chartsync'`). The log line and the error endpoint are `${area}.${route}`.
  - In `core/watchlists/contract.ts`:
    - `WatchItem = { exchange: string; symbol: string }`
    - `WebList = { id: string; name: string; items: WatchItem[] }`
    - `WatchlistsNote = 'old_server' | 'no_scope' | 'unreachable' | 'stale'`
    - `WatchlistsView = { kind: 'loading' } | { kind: 'lists'; source: 'web' | 'default'; lists: WebList[]; note: WatchlistsNote | null }`
    - `WatchlistsState = { view: WatchlistsView; shown: string | null }`
    - `WebWatchlists = { getState(): WatchlistsState; subscribe(fn: () => void): () => void; setShown(listId: string): void; retry(): void }`
    - `WatchlistsContext`
    - `useWatchlists(): WatchlistsState & { setShown(listId: string): void; retry(): void }`
    - `DEFAULT_LIST: WebList`, with id `'default'`, name `'Default list'` and Task 1's nine items in order
    - `EMPTY_WEB_LIST: WebList = { id: 'none', name: 'Watchlist', items: [] }`
    - `WEB_WATCHLISTS_NAME = 'webWatchlists'`. This is not `'watchlists'`, which `USER_CONTENT` keeps.
    - `WATCHLIST_LIMITS = { lists: 50, items: 250 }`, `MAX_LISTS_CHARS = 1_000_000`, `MAX_ITEM_CHARS = 64`
  - `parseLists(json: unknown): WebList[] | null`. It returns null for anything but `version: 1` with a `lists` array. It drops malformed items, empty items, items longer than `MAX_ITEM_CHARS`, and a repeated `exchange:symbol` within a list (the first stays). It turns ids into strings, trims names (an empty name becomes `'Watchlist'`) and applies the limits.
  - `createWebWatchlists(d: WatchlistsDeps): WebWatchlistsController`, where:
    - `WatchlistsDeps = { profile: () => ServerProfile; storage: ProfileStorage; xhr: XhrFactory | null; bearer: BearerSource; canSend: () => boolean; onBan: (e: unknown) => void; readDiscovery: () => Promise<DeviceAvailability>; now: () => number; monotonicNow: () => number }`
    - `WebWatchlistsController = WebWatchlists & { open(kind: OpenKind): void; appState(next: AppStateName): void; poke(): void; forget(): Promise<void>; dispose(): void; idle(): Promise<void> }`
    - The stored record is `{ v: 1, signIn: number | null, origin: string, etag: string | null, lists: WebList[], fetchedAt: number }`.
    - With `xhr` null, the view is `{ kind: 'lists', source: 'default', lists: [DEFAULT_LIST], note: null }` and nothing is requested.
    - Discovery: only `{ kind: 'on' }` with no valid block gives `old_server`. Every other kind (`unknown` for no reply, a 5xx or a ban; `off`; `absent`; `unusable`) gives `stale` with a copy, or `unreachable` without.
    - The loading view lasts at most `OPEN_WAIT_MS` (3,000) from the open, whatever `canSend()` says. Then it is the default list with `unreachable`, and a read that lands later replaces it.
    - `retry()` sends one read now, unless a 429's `Retry-After` has not passed, when it sends nothing.
    - A 401 after `conditional`'s one retry: `stale` with a copy, `unreachable` without. A 200 that `parseLists` rejects, or that is not JSON: the copy kept, the log line `watchlists.lists unreadable`, and its ETag not stored.
  - `Services.watchlists: WebWatchlistsController`. `ServicesProvider` provides `WatchlistsContext`.
  - The lifecycle calls `open('cold')`, `poke()`, `appState()` and `dispose()` wherever it calls chart sync's. `leave()` and `signOut()` call `watchlists.forget()` beside `chartSync.forget()`.
  - `test/helpers/fakeXhr.ts`: the moved `Xhr` fake, unchanged.
  - `test/helpers/fakeWatchlists.ts`: `fakeWatchlists(view?: WatchlistsView, shown?: string | null): WebWatchlists & { set(view: WatchlistsView, shown?: string | null): void; retries: number }`. It starts at `{ kind: 'loading' }`, tells subscribers on `set` and `setShown`, and counts `retry()` calls. Screen tests wrap the screen in `WatchlistsContext.Provider value={fake}` inside `ServicesProvider`.

- [ ] **Step 1: Write the failing tests.**
  - `discovery.test.ts`:
    - The 2.0.3.9 fixture's block parses to `{ version: 1, lists: 'http://192.168.1.6:5000/watchlist/api/device/lists' }`.
    - A `lists_endpoint` on another origin or path, or a `version` of `0` or `1.5`, gives `watchlists: null`, and the result is still `kind: 'on'`.
    - A document with no block has no `watchlists` key.
  - `profile.test.ts`: a stored profile whose `auth.endpoints.watchlists` is `{ version: 'x' }` loads with `auth.endpoints.watchlists: null`, and its `auth` stays.
  - `conditional.test.ts`: `area: 'watchlists', route: 'lists'` logs `watchlists.lists 200 <n>ms`. With no `area`, it logs as before.
  - `schemas.test.ts`:
    - `parseLists({version: 1, lists: [{id: 7, name: ' Banks ', items: [{symbol: 'HDFCBANK', exchange: 'NSE'}, {symbol: '', exchange: 'NSE'}, {exchange: 'NSE'}, {symbol: 'HDFCBANK', exchange: 'NSE'}]}]})` returns `[{id: '7', name: 'Banks', items: [{exchange: 'NSE', symbol: 'HDFCBANK'}]}]`.
    - 60 lists give 50, and 300 items give 250.
    - `{version: 2, lists: []}` and `{version: 1}` give null.
  - `controller.test.ts`, with memory storage and `test/helpers/fakeXhr.ts` (Review Focus 2):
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
      - If it answers `kind: 'on'` with a block, the same open reads the lists.
      - If it answers `kind: 'on'` with none, the view is `{source: 'default', lists: [DEFAULT_LIST], note: 'old_server'}`.
      - "discovery gets no answer: unreachable, never old_server": `{kind: 'unknown'}` gives `unreachable` without a copy, and `stale` with one.
    - **Replies other than 200 and 304.**
      - 403: `note: 'no_scope'`, and `webWatchlists` is deleted.
      - Scopes without `read:charts`: no request, and `no_scope`.
      - 404: `old_server`.
      - 429, 500, no answer, or a body over `MAX_LISTS_CHARS`: the copy with `stale`, or without a copy `[DEFAULT_LIST]` with `unreachable`.
      - "a 401, then a 401 after the one retry: the copy with stale, or unreachable without".
      - "a 200 with `{version: 2}`, and a 200 that is not JSON: the copy kept, `watchlists.lists unreadable` logged, and the stored ETag unchanged".
    - **The copy.**
      - A cold open with a copy shows it at once while the read is out. Without a copy the view is `{kind: 'loading'}`.
      - A copy whose `signIn` or `origin` differs from the profile's is deleted and never shown.
      - Zero lists give `lists: [EMPTY_WEB_LIST]`.
    - **Loading never lasts.**
      - "no reply within 3,000 ms and no copy: the default list with unreachable; the reply at 5,000 ms then shows the web lists".
      - "canSend() false from the open: the default list with unreachable at 3,000 ms, and no request".
    - **Try again.**
      - "retry() after a 500 sends one read and a 200 shows the web lists".
      - "retry() within a 429's Retry-After: 60 sends nothing; after 60,000 ms it sends one".
    - **No xhr.** "with xhr null: the default list with note null, at once, and no request".
    - **The token stays out (spec 9).** "after a 200, a 401-then-200 and a no-answer read, neither getLogLines() nor any `oa.<pid>.*` value in the memory KV contains the token string".
    - **Sending and stopping.**
      - With `canSend()` false nothing is sent; `poke()` after it turns true sends that open's read once.
      - `forget()` deletes `webWatchlists`, and nothing is written after it.
    - `setShown('banks')` sets `shown` and notifies subscribers.
  - `services.test.ts`:
    - `coldStart()` reads the lists once.
    - A long background read reads them again.
    - A sign-in the server ended runs `watchlists.forget()`.
    - Under `ServicesProvider`, `useWatchlists()` gives the controller's state.
  - `signOut.test.ts`: sign-out deletes `oa.<pid>.webWatchlists`.
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/core/auth src/core/config src/core/http/conditional src/core/watchlists src/core/chartsync/controller src/core/services src/features/account` fails: the `core/watchlists` modules and `test/helpers/fakeXhr.ts` are missing, and the discovery cases see no `watchlists`.
- [ ] **Step 3: Implement.**
  - Follow chart sync's controller pattern: one read in flight, exclusive writes, and `forget` ending all writes.
  - `services.tsx` passes `deps.chartSync?.xhr ?? null`, chart sync's bearer source, `canSend` and `onBan`, and `readAvailability` as `readDiscovery`.
  - `sameEndpoints` (`JSON.stringify`) already sees a new block.
  - Record in `docs/shared-from-mobile.md` (milestone 3, task 2) that `conditional.ts` gained `area`, which the phone does not need, and that `services.tsx`, `signOut.ts` and the two test helpers are TV changes. "Not copied, on purpose": the phone's `src/market/watchlists/store.ts` (the phone edits its lists; the TV only reads the web's).
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and so does the export chain (`scripts` changed).
- [ ] **Step 5: Commit.** `feat(watchlists): the web's lists reach the TV on every app open, kept per sign-in, with the default list on older servers`
- [ ] **Step 6: Push and CI.**

### Task 3a: Live quotes for a screen, at most four renders a second

**Files:**
- Copy from mobile `77b8a83`:
  - `src/core/realtime/useQuote.ts`, `useQuote.test.tsx`
  - `src/core/realtime/useLive.ts`, `useLive.test.tsx` (partial: `useLiveDepth` and its case "B7 useLiveDepth(…, 20) acquires mode 3 depth 20 and reports confirmedDepth 5" left out)
- Modify:
  - `src/core/services/services.tsx` (`ServicesProvider` provides `LiveContext` and `TickStoreContext`)
  - `src/core/services/services.test.ts`
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes: `TickStore`, `PollingEngine` and `Realtime` (`acquire`) from M2.
- Produces:
  - `useQuoteFrom(store: TickStore, key: string, active: boolean, everyMs = 0): Quote | undefined` and `useQuote(key, active, everyMs = 0)`. When `everyMs > 0`, notifications are throttled: no two closer than `everyMs`, with a trailing call that shows the last value. `useDepth`, `useFeedStale` and `TickStoreContext` are unchanged.
  - `LIVE_EVERY_MS = 250` (in `useLive.ts`: both screens' throttle).
  - `useLiveQuote(exchange: string, symbol: string, mode: 1 | 2 = 2, everyMs = 0, poll = true): Quote | undefined` holds `realtime.acquire({exchange, symbol, mode})` while the screen is active, and a `quotes` polling consumer when `poll` is true. `LiveContext` and `LiveServices` are unchanged.
  - The `LiveContext` value `ServicesProvider` gives is made with `useMemo` over the services, so it is the same object across renders.

- [ ] **Step 1: Write the failing tests.**
  - The copied `useQuote.test.tsx` and `useLive.test.tsx` cases, less the `useLiveDepth` case. New cases (Review Focus 3):
    - "with everyMs 250, 20 ticks in 1,000 ms: no two renders closer than 250 ms, and the last tick's ltp shows within 250 ms of it"
    - "a parent re-render between ticks neither resets the 250 ms window nor drops the trailing update"
    - "useLiveQuote(…, 2, 250) acquires mode 2 once and releases on unmount"
    - "useLiveQuote(…, 1, 250, false) acquires mode 1 and registers no quotes consumer"
  - `services.test.ts`: "under ServicesProvider, useContext(LiveContext) is the services' {realtime, polling, store}, and the same object after a re-render".
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/core/realtime/useQuote src/core/realtime/useLive src/core/services` fails on the missing modules.
- [ ] **Step 3: Implement.**
  - Copy the files and fix only their imports.
  - The throttle lives in the hook, not in each subscription. The phone passes an inline subscribe to `useSyncExternalStore`, which React re-subscribes on every render; here the subscribe is memoised with `useCallback` over `[store, key, active, everyMs]`, the last notify time and the trailing timer live in `useRef`s, and the timer is cleared on unmount or when `key` changes.
  - Record the copies in the ledger (milestone 3, task 3a). The throttle and `poll` are TV-only, and the phone does not need them.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0 (Global Constraints for a bundle past its budget).
- [ ] **Step 5: Commit.** `feat(live): a screen's quotes from the phone's hooks, at most four renders a second`
- [ ] **Step 6: Push and CI.**

### Task 3b: Numbers, times, contracts and market hours both screens share

**Files:**
- Copy from mobile `77b8a83`: `src/ui/format.ts`, `format.test.ts`
- Create:
  - `src/ui/clock.ts`, `clock.test.ts` (`istTime`, from the phone's `src/features/optionchain/model.ts`)
  - `src/market/instruments/derivative.ts`, `derivative.test.ts`
  - `src/market/chart/marketOpen.ts`, `marketOpen.test.tsx`
- Modify:
  - `src/market/chart/sources.ts` (`chartSourcesFor` moves here from `src/features/chart/useGridGateway.ts`)
  - `src/features/chart/useGridGateway.ts`, `src/features/chart/useGridPage.ts` (import it from there)
  - `src/features/chart/copy.ts` (`symbolLabel` uses `derivativeOf`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes: `istDate` and `isExchangeOpen` (`core/realtime/marketHours.ts`); `calendarExchange`, `inSession`, `DEFAULT_CALENDARS` and `createChartSources` (`market/chart`).
- Produces:
  - `fmtPrice`, `fmtSigned`, `fmtPct`, `fmtQty`, `fmtOi`, `fmtStrike` and `signOf` are unchanged (`'--'` when missing).
  - `istTime(ms: number): string` gives `HH:MM:SS` in IST.
  - `derivativeOf(symbol: string, now = Date.now()): { underlying: string; contract: string } | null`. This is the chart's `DERIVATIVE` regex and compact expiry, moved here. `contract` is `'26000 CE 2 Dec'`, `'FUT 29 Dec'`, or `'26000 CE 2 Dec 2027'` past twelve months. `symbolLabel(s)` becomes `` `${underlying} ${contract}` `` or `shortSymbol(s)`.
  - `chartSourcesFor(s: Services): ChartSourcesReader`, unchanged, now in `src/market/chart/sources.ts`: one reader per services container, so the chart and both new screens share one calendar read.
  - `MARKET_OPEN_RECHECK_MS = 60_000`.
  - `isMarketOpen(calendars: Readonly<Record<string, CalendarSpecJson>> | null, exchange: string, now: number): boolean`: `inSession` of `calendars[calendarExchange(exchange)]` when there is one, else `isExchangeOpen(exchange, now)`.
  - `useMarketOpen(exchange: string | null): boolean` reads `chartSourcesFor(services).get(Date.now(), false)` once per mount, answers with `isMarketOpen(null, …)` until it lands, and checks again every `MARKET_OPEN_RECHECK_MS` while the screen is active. `null` gives `false`.

- [ ] **Step 1: Write the failing tests.**
  - `clock.test.ts`: `istTime(Date.UTC(2026, 11, 1, 5, 12, 13))` is `'10:42:13'`.
  - `derivative.test.ts`, with the clock at 2026-12-01 IST:
    - `NIFTY02DEC2626000CE` gives `{underlying: 'NIFTY', contract: '26000 CE 2 Dec'}`.
    - `NIFTY29DEC26FUT` gives `{NIFTY, 'FUT 29 Dec'}`.
    - `NIFTY02DEC2726000CE` gives `'26000 CE 2 Dec 2027'`.
    - `NATURALGAS26DEC26325.5CE` gives `'325.5 CE 26 Dec'`.
    - `BAJAJ-AUTO30DEC2610000CE` gives `{BAJAJ-AUTO, '10000 CE 30 Dec'}`.
    - `RELIANCE` and `NIFTY31FEB2626000CE` give `null`.
    - `src/features/chart/copy.test.ts` passes unchanged.
  - `marketOpen.test.tsx` (Review Focus 4), with calendars built from a holidays fixture that marks 2026-12-25 a `TRADING_HOLIDAY` closing NSE, BSE, NFO and BFO:
    - "NSE at 18:00 IST is closed; MCX at 18:00 IST is open; MCX_INDEX follows MCX"
    - "CRYPTO is open on Saturday 11:00 and at 03:00 IST"
    - "NSE_INDEX at 11:00 IST on 2026-12-25 is closed with the server's calendars, and open by the fixed hours alone"
    - "useMarketOpen('NSE') answers from the fixed hours until the calendars land, then from them, and turns false at 15:30 IST within 60,000 ms"
    - "the chart and useMarketOpen share one calendar read per services container" (one `market/holidays` request)
  - `src/features/chart` tests pass unchanged after the move.
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/ui/clock src/ui/format src/market/instruments src/market/chart src/features/chart/copy` fails on the missing modules.
- [ ] **Step 3: Implement.**
  - Copy `format.ts` and fix only its imports.
  - Move the derivative parse; the chart's outputs stay identical.
  - Move `chartSourcesFor` with no change to what it does.
  - Record the copies and changes in the ledger (milestone 3, task 3b).
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0.
- [ ] **Step 5: Commit.** `feat(market): shared number and time formats, contract labels, and market hours from the server's calendars`
- [ ] **Step 6: Push and CI.**

### Task 3c: Windowed rows, a resting focus and per-screen keep-awake

**Files:**
- Create:
  - `src/ui/tv/rowWindow.ts`, `rowWindow.test.ts`
  - `src/ui/tv/WindowedRows.tsx`, `WindowedRows.test.tsx`
  - `src/ui/tv/useRested.ts`, `useRested.test.tsx`
  - `src/ui/tv/useKeepAwake.ts`, `useKeepAwake.test.tsx`
- Modify: `src/features/chart/useChartKeepAwake.ts` (wraps `useKeepAwake`)

**Interfaces:**
- Consumes: `focus` and `spacing` (`src/ui/tokens.ts`), `expo-keep-awake`.
- Produces:
  - `firstShownRow(focusRow: number, firstRow: number, rowsShown: number, rowCount: number): number` moves the window the least so `focusRow` is shown.
  - `mountedRows(firstRow: number, rowsShown: number, rowCount: number): { from: number; to: number }` gives the shown rows and one either side, clamped, with `to` exclusive.
  - `centredFirstRow(row: number, rowsShown: number, rowCount: number): number`.
  - `WindowedRows({ testID, rowCount, rowsShown, firstRow, rowHeight, itemWidth, gap, rowKey, renderRow })` mounts only `mountedRows(...)`, each under `rowKey(i)`. It places each row at its offset from `firstRow` inside a clipped view, inset by `x = ceil(itemWidth x (focus.scale - 1) / 2)` and `y = ceil(rowHeight x (focus.scale - 1) / 2)` so the grow is never cut. `windowInset(itemWidth: number, rowHeight: number): { x: number; y: number }` is exported for the layout tests.
  - `useRested<T>(value: T | null, ms: number, id: (v: T) => string): T | null` gives the value once its id has been unchanged for `ms`.
  - `useKeepAwake(tag: string, on: boolean): void`. `KEEP_AWAKE_TAG` stays the chart's.

- [ ] **Step 1: Write the failing tests.**
  - `rowWindow.test.ts`:
    - `firstShownRow(3, 0, 3, 84)` is `1`, `firstShownRow(0, 2, 3, 84)` is `0`, and `firstShownRow(1, 0, 3, 2)` is `0`.
    - `mountedRows(0, 3, 84)` is `{from: 0, to: 4}`, `mountedRows(5, 3, 84)` is `{4, 9}`, and `mountedRows(81, 3, 84)` is `{80, 84}`.
    - `centredFirstRow(10, 7, 22)` is `7`, and `centredFirstRow(1, 7, 22)` is `0`.
  - `WindowedRows.test.tsx`:
    - "rowCount 84, rowsShown 3, firstRow 5: rows 4 to 8 are rendered and no other"
    - "moving firstRow from 5 to 6 unmounts row 4, mounts row 9, and keeps rows 5 to 8 mounted (renderRow is not called again for them)"
    - "the clip view is inset by windowInset(180, 116), {x: 5, y: 3}"
  - `useRested.test.tsx`: A at 0 ms, B at 100 ms and C at 200 ms give `null` until 500 ms, then C. A and B are never returned.
  - `useKeepAwake.test.tsx`:
    - `on` activates the tag, and off or unmount deactivates it.
    - `openalgo-tv-watchlist` stays active when `openalgo-tv-chart` is released.
    - `src/features/chart/keepAwake.test.tsx` passes unchanged.
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/ui/tv src/features/chart/keepAwake` fails on the missing modules.
- [ ] **Step 3: Implement.** `useChartKeepAwake` keeps its behaviour and calls `useKeepAwake(KEEP_AWAKE_TAG, on)`.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0.
- [ ] **Step 5: Commit.** `feat(tv): windowed rows, a resting focus and per-screen keep-awake`
- [ ] **Step 6: Push and CI.**

### Task 4: The watchlist: the web's lists as live tiles

**Files:**
- Create:
  - `src/features/watchlist/{model.ts,copy.ts,layout.ts,seed.ts,Tile.tsx,ListTabs.tsx,WatchlistScreen.tsx}`
  - `model.test.ts`, `layout.test.ts`, `watchlist.test.tsx`
  - `src/features/chart/{pick.ts,index.ts}`
  - `src/ui/tv/box.ts`
  - `src/app/(app)/watchlist.tsx`
- Modify:
  - `test/helpers/textWidth.ts` (adds Roboto Regular's advance widths for `,`, `(`, `)`, `%`, `+` and `:`, from the same font file)
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/features/watchlist`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes: Task 2's `useWatchlists`, `WatchlistsView`, `DEFAULT_LIST` and `fakeWatchlists`; Task 3a's `useLiveQuote` and `LIVE_EVERY_MS`; Task 3b's `format` and `derivativeOf`; Task 3c's `WindowedRows`, `windowInset`, `firstShownRow`, `useRested` and `useKeepAwake`. Also `useScreenActive`, `Focusable`/`TvButton`, `api.call('multiquotes', …, MultiQuotesSchema)`, `multiquoteToPatch` and `store.seed`.
- Produces:
  - `pickForChart(inst: Inst): void` sets `useGridStore.getState().setPick(inst, null)`. `features/chart/index.ts` exports only this.
  - Constants: `TILE_COLUMNS = 3`, `TILE_ROWS_SHOWN = 3`, `WATCHLIST_KEEP_AWAKE_TAG = 'openalgo-tv-watchlist'`.
  - In `src/ui/tv/box.ts` (both screens use it): `Box = { width: number; height: number }`; `CONTENT: Box = { width: 864, height: 486 }`, from the screen size and the safe area; `lineOf(size: number): number` (`ceil(1.2 x size)`).
  - In `layout.ts`: `watchlistLayout(): { tile: Box; tileInner: Box; panel: Box; panelInner: Box }`, from the tokens and Task 1's 5.2 rows; `TILE_TEXT = { name: type.body, detail: type.caption, price: type.heading, change: type.caption }`.
  - `tileRows(items: readonly WatchItem[], columns: number): WatchItem[][]`.
  - `TileModel = { name: string; detail: string; price: string; change: string; dir: 1 | -1 | 0; mark: number | null }`, where `change` is `` `${fmtSigned(change)} (${fmtPct(pct)})` ``.
  - `tileModel(item: WatchItem, q: Quote | undefined, now: number): TileModel`.
  - `rangeMark(low?: number, high?: number, ltp?: number): number | null`, clamped to 0..1 and null when `high <= low`.
  - `listLine(view: WatchlistsView): string | null` (null for the default list with no note).
  - `tileHint(row: number): string`; `tabsHint(o: { lists: number; empty: boolean; retry: boolean }): string`.
  - `WATCHLIST_COPY` and `WATCHLIST_HINT`, with Task 1's words; `WATCHLIST_COPY.retry = 'Try again'`.
  - `useSeedMounted(items: readonly WatchItem[], active: boolean): void` (in `seed.ts`): for keys mounted and not yet seeded since the screen came to the front, one `multiquotes` read, its time `at` taken before the request, then `store.seed(key, multiquoteToPatch(r.data), at)` for each entry with data. A failed read leaves its keys unseeded, so the next mount of them reads again.
  - `Tile` is `memo`'d on `{ item, preferred, onFocus, onPress }` and holds `useLiveQuote(item.exchange, item.symbol, 2, LIVE_EVERY_MS)`. `onFocus(item: WatchItem)` and `onPress(item: WatchItem)` are the screen's own `useCallback` handlers, the same for every tile and every render.
  - The screen keeps the focus as an `EXCHANGE:SYMBOL` key and its list id. After each change of the shown list's items, `firstRow` is recomputed from that key's new row; if the key is gone, the first tile takes the focus.
  - The shown list follows `useRested(focusedTab, DEPTH_REST_MS, id)` (`DEPTH_REST_MS` is defined here, `300`, and Task 6 uses it). OK on a tab calls `setShown` at once and focuses its first tile.
  - testIDs: `watchlist-screen`, `wl-tab-<id>`, `wl-tab-loading`, `wl-line`, `wl-retry`, `wl-empty`, `wl-frame-<i>`, `wl-tile-<EX>-<SYM>`, `wl-hint`.
  - The route `/watchlist` renders `<WatchlistScreen/>`.

- [ ] **Step 1: Write the failing tests.**
  - `model.test.ts`:
    - `tileRows` over 7 items and 3 columns gives rows of 3, 3 and 1.
    - `tileModel` of `NSE:RELIANCE` with `{ltp: 1285.6, close: 1271.5, low: 1270, high: 1290}` gives `price '1,285.60'`, `change '+14.10 (+1.11%)'`, `dir 1` and `mark` close to `0.78`.
    - `NFO:NIFTY02DEC2626000CE` gives `name 'NIFTY'` and `detail '26000 CE 2 Dec'`; `NSE:RELIANCE` gives `detail 'NSE'`.
    - No quote gives `price '--'` and `mark null`.
    - `rangeMark(10, 10, 10)` is `null`.
    - "listLine gives each of Task 1's six lines for its view": web with no note, `old_server`, `no_scope`, `unreachable`, `stale` and `loading`; and null for the default list with no note.
    - `tabsHint`: `{3, false, false}` is `'OK or Down: symbols · Left/Right: lists · Back: return to chart'`; `{1, false, false}` is `'OK or Down: symbols · Back: return to chart'`; `{1, false, true}` is `'OK or Down: symbols · Right: try again · Back: return to chart'`; `{3, true, false}` is `'Left/Right: lists · Back: return to chart'`.
  - `layout.test.ts` (Review Focus 1), measuring with `textWidth` (bold words at 1.05 times their Regular width):
    - "the fullest tile fits": `BAJAJ-AUTO` at `TILE_TEXT.name` bold, `10000 CE 30 Dec`, `1,30,000.00` at `TILE_TEXT.price`, and `-12,345.60 (-10.00%)` each `<= tileInner.width`; the four `lineOf` heights plus the 4 dp bar `<= tileInner.height`.
    - "three rows of tiles and the window's inset fit in the 370 dp grid, and the panel is a third of the width after the 16 dp gap".
  - `watchlist.test.tsx`, on the `seedSignedIn` harness with `ServicesProvider`, `WatchlistsContext.Provider value={fakeWatchlists(...)}`, the expo-router mock, `jest.spyOn(services.realtime, 'acquire')`, and the clock pinned (Global Constraints):
    - "the web lists in order as tabs; the shown list's tiles three to a row; the line reads 'from OpenAlgo web'"
    - "on 2.0.3.8: one tab 'Default list', the update line, no Try again, and NSE_INDEX:NIFTY first"
    - "each note's sentence shows in wl-line: no_scope, unreachable and stale; Try again shows for unreachable and stale only, and OK on it calls retry() once"
    - "a 250-symbol list: rows 0 to 3 mounted at first (12 mode-2 acquires). Focus on row 3: rows 1 to 3 shown and row 4 mounted. Focus on row 83: only rows 80 to 83 hold quotes. Never more than 15 held, and the released ones are exactly those unmounted" (Review Focus 3)
    - "scrolling seeds only the newly mounted rows": the first `multiquotes` body holds rows 0 to 3; focus on row 3 sends one more holding only row 4's three symbols; focus back on row 0 sends none (Review Focus 3)
    - "at 18:00 IST, feed live, no tick: every mounted tile shows the snapshot's price, change and range" (Review Focus 4)
    - "a tick after the seed wins": a tick with an older seed in the store shows the tick's ltp; a seed reply that lands after a tick taken later than its `at` changes nothing
    - "after a socket reconnect the mounted tiles are re-subscribed once and no unmounted tile is" (the fake socket's subscribe frames after the reconnect)
    - "20 RELIANCE ticks in 1,000 ms: tileModel for RELIANCE runs with no two calls closer than 250 ms, the last tick shows within 250 ms of it, and tileModel runs for no other tile" (a spy on `model.tileModel`; Review Focus 3)
    - "moving the focus across 6 tiles calls tileModel for none of them" (Review Focus 3)
    - "passing three tabs 100 ms apart acquires quotes for none of their tiles; resting 300 ms on the third shows its list" (Review Focus 3)
    - "Left and Right on the tabs show each list after the rest; an empty list says 'This list is empty on OpenAlgo web' and its tab has the focus"
    - "OK on a tab shows its list at once and focuses its first tile"
    - "loading: the focused 'Fetching your web watchlists…' tab and 9 empty tile frames (wl-frame-0 to 8); the lists arriving give the first tile the focus" (Review Focus 5)
    - "a refresh without the focused symbol gives the focus to the first tile" (Review Focus 5)
    - "a refresh without the shown list shows the first list, and its tab has the focus" (Review Focus 5)
    - "a refresh that inserts two rows above the focused tile keeps the focus on the same tile, shown" (Review Focus 5)
    - "OK on a tile: pickForChart({exchange: 'NSE', symbol: 'RELIANCE'}) and router.back() once, even on a double press; Back: router.back() and no pick"
    - "hints: a top-row tile, a lower row, the tabs with one list and with three, and Try again, as Task 1 words them"
    - "a rising tile's edge and change are tokens.trade.dark.profit; a falling one's loss"
    - "the watchlist keep-awake tag is active while the screen is in front"
    - "no focusable element names Buy, Sell or an order"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/features/watchlist` fails on the missing modules.
- [ ] **Step 3: Implement.**
  - Tiles take `flex: 2` of the row. The panel's place (`flex: 1`) stays an empty frame until Task 6.
  - Tabs are a horizontal `ScrollView` of dense `TvButton` pills; `wl-retry` sits at the row's right end.
  - Up from the top row reaches the shown tab through a `TVFocusGuideView` whose destination is that tab.
  - Re-focus by remaking the element with a new key (TopBar's pattern).
  - The screen opens on `shown`, else the first list.
  - Record in the ledger (milestone 3, task 4):
    - Copied, partial: the phone's `src/features/watchlist/api.ts` (`useSeedQuotes`: the seed time taken before the request and `store.seed(k, multiquoteToPatch(r.data), at)` only), as `src/features/watchlist/seed.ts`. Left out: the unknown-symbol set, the broker block and the instrument cache.
    - "Written for the TV (not a copy)": `Tile.tsx` (the phone's `components/WatchRow.tsx`), `ListTabs.tsx` (the phone's `components/ListTabs.tsx`), `WatchlistScreen.tsx` (the phone's `screens/`).
    - "Not copied, on purpose": the phone's edit controls, sheets, search-to-add bar and index strip.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and so does the export chain (`scripts` changed).
- [ ] **Step 5: Commit.** `feat(watchlist): the web's lists as live tiles, seeded and a row at a time, and OK opens the symbol in the active pane`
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
  - Task 2's `useWatchlists` and `fakeWatchlists`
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
  - The search's watchlist rows are the shown list's first `SEARCH_MAX_ROWS` items, drawn as its found rows are.

- [ ] **Step 1: Write the failing tests.**
  - `TvButton.test.tsx`: `dense` sets `fontSize 16` and `paddingHorizontal 8`.
  - `screen.test.tsx` (Review Focus 1, 5):
    - `BAR` gains `'top-watchlist'` before `'top-layout'`, and `topBarLaidOut()` measures at `size.caption`.
    - Measured at the longest symbols and every library chart type, every button except `topbar-charttype` is whole, and `used <= room`.
    - A weekly NIFTY option at Candles and 15m is all whole, and `weekly.room` is `960 - 2 * 48 - 7 * 8 - 8`.
    - "Watchlist opens /watchlist once on a quick double press"
    - "Back from the watchlist with no pick gives the top bar's Watchlist the focus"
    - "a pick from the watchlist goes into the active pane, which is maximized and focused, and is markTvChange'd once shown"
    - "with /watchlist in front, every pane is switched off and its live subscription released" (design 6.3)
    - "the top bar's hint is 'OK: open …' on Watchlist, Layout and Settings, and 'OK: change …' on the value buttons"
  - `search.test.tsx`, with `fakeWatchlists`:
    - "with the field empty, the shown list's symbols are rows under 'From your watchlist: Banks', and the field's hint is 'Type a symbol · Down: your watchlist'"
    - "with the shown list empty: no 'From your watchlist' heading, and the hint is 'Type a symbol · Back: return to chart'"
    - "a 250-symbol list offers its first 50 rows, and no more are mounted"
    - "a watchlist row picks for that pane"
    - "typing replaces the rows; clearing the field brings them back"
  - `appRoutes.test.tsx`: "the chart's Watchlist reaches /watchlist, and Back returns to the chart".
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/ui/tv src/features/chart test/appRoutes` fails: there is no `top-watchlist`, and the room assertions fail.
- [ ] **Step 3: Implement.** No other change to the pick effect is needed: a pick with `pane: null` goes to `targetPane`.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0.
- [ ] **Step 5: Commit.** `feat(chart): the top bar's Watchlist, dense pills so every button fits, and the search offers the watchlist`
- [ ] **Step 6: Push and CI.** This APK is the first that reaches the watchlist on the TV.

### Task 6: The depth panel follows the focused tile

**Files:**
- Create:
  - `src/features/watchlist/depth.ts`, `depth.test.ts` (`ladderRows` from the phone's `src/features/depth/model.ts`, and cases from its `model.test.ts`)
  - `src/features/watchlist/useDepthPanel.ts`
  - `src/features/watchlist/DepthPanel.tsx`
- Modify:
  - `src/features/watchlist/{WatchlistScreen.tsx,copy.ts,layout.test.ts}`, `watchlist.test.tsx`
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `useRested`, `DEPTH_REST_MS`, `useQuoteFrom`, `LIVE_EVERY_MS`, `realtime.acquire` and `useConnection((c) => c.feed)`
  - `polling.register({kind: 'depth'})`, `api.call('depth', {symbol, exchange}, DepthSchema)`, `depthRestToPatch` and `store.put`
  - Task 3b's `useMarketOpen`, `istTime` and `format`; Task 4's `watchlistLayout`, `lineOf` and `textWidth`
- Produces:
  - Constants: `DEPTH_STREAM_WAIT_MS = 2_000`, `DEPTH_LEVELS = 5`.
  - `ladderRows(depth: { buy: readonly DepthLevel[]; sell: readonly DepthLevel[] } | undefined, n: number): { bids: LadderRow[]; asks: LadderRow[] }`, changed so that levels priced 0 are dropped and `share` is a level's quantity over the largest of both sides.
  - `hasPricedLevel(depth?: { buy: readonly DepthLevel[]; sell: readonly DepthLevel[] }): boolean`.
  - `buyShare(totalBuy?: number, totalSell?: number): number | null`.
  - `isIndex(exchange: string): boolean` (`/_INDEX$/`).
  - `DepthLine = 'index' | 'closed' | 'noDepth' | 'readFailed' | null`.
  - `depthLine(f: { index: boolean; closed: boolean; noDepth: boolean; readFailed: boolean }): DepthLine`, in that precedence.
  - `useDepthPanel(item: WatchItem | null): { quote: Quote | undefined; line: DepthLine; book: DepthBook | null; at: number | null }`. `book` is the last book with a priced level, and `at` its time.
    - It holds `acquire({mode: 3, depth: 5})` for the rested item (not an index) whatever the feed's state.
    - Feed `'live'`: one REST read once `DEPTH_STREAM_WAIT_MS` passes with no priced depth tick, and none while one has come.
    - Any other feed state: a `depth` polling consumer for the item. Back to `'live'`, the consumer is unregistered and the wait with its one read starts again.
    - A failed read sets `readFailed` until the focus rests on a tile again.
  - `DEPTH_COPY`: `index`, `noDepth`, `closed`, `readFailed: 'Market depth could not be read'`, `updated: (ms) => \`Updated ${istTime(ms)}\``, and the labels `Qty`, `Bid`, `Ask`, `Buy`, `Sell`, `Open`, `High`, `Low`, `Prev close`, `Volume`, `ATP` and `Circuit`.
  - The panel is not focusable. testIDs: `wl-depth`, `wl-depth-frame`, `wl-depth-line`, `wl-depth-bid-<i>`, `wl-depth-ask-<i>`, `wl-depth-ratio`, `wl-depth-circuit`, `wl-depth-updated`.

- [ ] **Step 1: Write the failing tests.**
  - `depth.test.ts`:
    - Bids of quantity 400 and asks of 1000 give shares 0.4 and 1.
    - The phone's "keeps price, quantity and orders; a level without orders has none", "at most n levels a side, the share taken over those shown" and "an empty side, or a side of zero quantities, has no bars", unchanged.
    - "five price-0 levels a side give no rows, and hasPricedLevel is false"
    - `buyShare(120_000, 90_000)` is `120/210`, and `buyShare(0, 0)` is `null`.
    - `isIndex('NSE_INDEX')` and `isIndex('MCX_INDEX')` are true; `isIndex('NSE')` is false.
    - "depthLine: index over closed, closed over noDepth, noDepth over readFailed"
  - `layout.test.ts` (Review Focus 1): "the fullest panel fits": the header `BAJAJ-AUTO 10000 CE 30 Dec` (bold), `Market closed` beside `Updated 10:42:13`, the level row `99.9L 1,30,000.00 1,30,000.00 99.9L` with 4 dp between, `Buy 12,34,56,789` beside `Sell 12,34,56,789`, a stats cell `Prev close` over `1,30,000.00` and `Volume` over `12,34,56,789` in half the width, and `Circuit 1,17,000.00 to 1,43,000.00`, each `<= panelInner.width`; the lines' heights `<= panelInner.height`; `'Your broker sends no depth for this symbol'` within two lines.
  - `watchlist.test.tsx` (Review Focus 3, 4), the clock pinned:
    - "focus passing three tiles 100 ms apart acquires depth for none of them; resting 300 ms on HDFCBANK acquires {mode: 3, depth: 5} for it once, and moving on releases it"
    - "the panel shows HDFCBANK's 5 bids and 5 asks, Buy and Sell totals with the ratio bar, O, H, L, Prev close, Volume, ATP and 'Updated 10:42:13'; the circuit row only when both limits are sent"
    - "NSE_INDEX:NIFTY: no mode-3 acquire; 'Indices have no market depth' with open, high, low and close"
    - "feed live, no depth tick within 2,000 ms: exactly one POST /api/v1/depth; an empty book shows 'Your broker sends no depth for this symbol' and the quote's values; 20 s later still one POST"
    - "a WS tick of five price-0 levels: still one REST read at 2,000 ms, and no zero rows drawn"
    - "the REST depth read fails: 'Market depth could not be read', the quote's values stay, and resting on the tile again reads once more"
    - "feed polling: the depth comes from the polling engine's depth consumer (POST /api/v1/depth every 2,000 ms home), and stops on leaving"
    - "feed reconnecting: the depth consumer is registered"
    - "resting on HDFCBANK, the feed drops to polling: a depth consumer registers. Back to live: it unregisters, mode 3 is still held, and the 2,000 ms wait with at most one REST read runs again"
    - "NSE:HDFCBANK at 18:00 IST, feed live, no tick: the panel shows the snapshot's open, high, low and prev close; an all-zero REST book gives 'Market closed' and no broker sentence"
    - "on Saturday 11:00 IST the panel says 'Market closed' and keeps the last values"
    - "NSE:HDFCBANK at 11:00 IST on 2026-12-25 (the holidays fixture): 'Market closed', and the last values stay"
    - "MCX:CRUDEOIL19DEC26FUT at 18:00 IST is not closed: its depth shows"
    - "CRYPTO:BTCUSD on Saturday 11:00 IST is not closed"
    - "10 depth ticks in 1,000 ms: no two panel renders closer than 250 ms, and the last tick shows within 250 ms of it"
    - "while the lists load, the panel shows its empty frame (wl-depth-frame)"
    - "bid bars are trade.buy, ask bars trade.sell"
    - "no focusable element names Buy, Sell or an order; the panel's Buy and Sell totals are text that cannot take the focus"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/features/watchlist` fails: there is no `wl-depth`.
- [ ] **Step 3: Implement.**
  - The rested item is `useRested(focusedItem, DEPTH_REST_MS, key)`.
  - The feed state is `useConnection((c) => c.feed)`; branch on `=== 'live'` only.
  - `closed` is `!useMarketOpen(item.exchange)`.
  - Record in the ledger (milestone 3, task 6): `ladderRows` copied and changed (the panel-wide scale and price-0 levels dropped), `model.test.ts`'s three cases copied unchanged and its first case changed, the phone's ticket case not copied, and `DepthPanel.tsx` written for the TV (the phone's `src/features/depth/components/DepthPanel.tsx` and `Ladder.tsx`). The phone does not need the change.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0.
- [ ] **Step 5: Commit.** `feat(watchlist): the market depth panel follows the resting focus, true at any hour, one depth subscription at a time`
- [ ] **Step 6: Push and CI.**

### Task 7: The option chain's data

**Files:**
- Copy from mobile `77b8a83`:
  - `src/market/options/{schemas.ts,expiry.ts}`, unchanged
  - `src/market/options/expiry.test.ts`, partial
  - `src/market/options/live.ts` and `live.test.ts`, partial
  - `test/helpers/chains.ts`, changed
  - `src/features/optionchain/model.ts`, partial
  - into `src/features/optionchain/model.test.ts`: one case from the phone's `src/features/optionchain/optionchain.test.tsx`
- Create:
  - `src/market/options/target.ts`, `target.test.ts`
  - `src/features/optionchain/useOptionChain.ts`, `useOptionChain.test.tsx`
- Modify: `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes:
  - `api.call('expiry' | 'optionchain', …)` and `polling.register({kind: 'custom'})`
  - `useConnection((c) => c.feed)`, `pollNetwork` and Task 3b's `useMarketOpen` and `istTime`
  - `derivativeOf` and Task 2's `WatchItem`
- Produces:
  - Copied unchanged: `ExpirySchema`, `OptionChainSchema`, `OptionChain`, `ChainRow`, `ChainLeg`, `toDdmmmyy`, `toDashed`, `expiryInstantMs`, `serverYears`, `parseOptionSymbol` and `optionsExchangeOf`.
  - From `live.ts`, partial: `STRIKE_COUNTS`, `DEFAULT_STRIKE_COUNT` (10), `CHAIN_REFRESH_LIVE_MS`, `QuoteOf`, `mergeLeg`, `mergeRow`, `underlyingOf` and `needsFutures`. Left out, because the TV does not reprice: `livePricing`, `priceRow`, `liveChain`, `chainExpiryTs`, `FORWARD_THROTTLE_MS`, `ChainPricing` and the `@/lib/optionGreeks` import.
  - In `target.ts`:
    - `INDEX_OPTION_UNDERLYINGS`, from the phone's `src/market/optionChain.ts`.
    - `UNDERLYING = /^[A-Z0-9&-]{1,40}$/`, from the phone's `src/features/optionchain/model.ts`.
    - `ChainTarget = { optionsExchange: string; underlying: string }`.
    - `DEFAULT_TARGET = { optionsExchange: 'NFO', underlying: 'NIFTY' }`.
    - `chainTargetOf(exchange: string, symbol: string): ChainTarget | null`, null for any underlying `UNDERLYING` refuses.
    - `pickerTargets(items: readonly WatchItem[]): ChainTarget[]`, distinct and in order.
  - From `model.ts`, partial: `LadderRow`, `LadderItem`, `ladderItems`, `strikeId`, `maxOi`, `changePct`, `GREEKS`, `GREEK_LABEL`, `GREEK_DP`, `greekOf`, `expiryLabel`, `daysTo`, `expiryChip`, `refreshFailed`, `noStrikes`, `noExpiries`, `chainTotals` and `footerLine`, with `istTime` taken from `src/ui/clock.ts`. Plus the TV-only:
    - `chainEveryMs(live: boolean, network: 'home' | 'tunnel', open: boolean): number | null`: `30_000` live, `5_000` home or `10_000` tunnel otherwise, and `null` (no poll after the read) while `open` is false.
    - `nearestStrike(strikes: readonly number[], strike: number): number | null`.
  - `chainReply(s: ChainSpec & { greeks?: boolean })` in `test/helpers/chains.ts`: `greeks: true` fills each leg's `implied_volatility`, `delta`, `gamma`, `theta` and `vega`, rounded as the server rounds them (IV 2 dp, delta 4, gamma 6, theta 4, vega 4), and sets `greeks_included: true`.
  - `useOptionChain(target: ChainTarget, expiry: string | null): OptionChainView`, where:
    - `OptionChainView = { expiries: { kind: 'loading' } | { kind: 'ready'; list: string[] } | { kind: 'failed'; message: string }; expiry: string | null; chain: { kind: 'loading' } | { kind: 'ready'; chain: OptionChain; at: number; refreshFailedAt: number | null } | { kind: 'failed'; message: string }; retry(): void }`
    - Expiry body: `{symbol: underlying, exchange: optionsExchange, instrumenttype: 'options'}`.
    - Chain body: `{underlying, exchange: optionsExchange, expiry_date: DDMMMYY, strike_count: 10, with_greeks: true}`.
    - The poll is a `custom` consumer at `chainEveryMs(feed === 'live', network, useMarketOpen(optionsExchange))`, active while the screen is; `null` registers none.

- [ ] **Step 1: Write the failing tests.**
  - `expiry.test.ts`, partial copy: the phone's "cut-offs: NFO 15:30, CDS 12:30, MCX 23:30 IST", "an expiry that is not a calendar date has no instant", "expiries convert between DD-MMM-YY and DDMMMYY", "symbols parse: NIFTY28NOV2424000CE, USDINR28NOV2483.50CE, M&M28NOV241500PE, BAJAJ-AUTO…", "what parse_option_symbol refuses does not parse", "the options exchange of an underlying, as the services derive it" and "serverYears floors at 1e-4 before the cut-off and is 0 after it". Left out: "expiry day after the cut-off: every spot leg is null and withGreeksChain is all null (RF 1)", which needs `black76` and `test/helpers/golden`.
  - `target.test.ts` (each line is an input, then its target):
    - `NSE_INDEX:NIFTY` gives `{NFO, NIFTY}`.
    - `BSE_INDEX:SENSEX` gives `{BFO, SENSEX}`.
    - `NSE_INDEX:INDIAVIX` gives `null`.
    - `NSE:RELIANCE` gives `{NFO, RELIANCE}`.
    - `NSE:M&M` gives `{NFO, M&M}`.
    - `BSE:RELIANCE` gives `null`.
    - `NFO:NIFTY02DEC2626000CE` and `NFO:BANKNIFTY30DEC26FUT` give their underlying on NFO.
    - `BFO:SENSEX04DEC2685000PE` gives `{BFO, SENSEX}`.
    - `MCX:CRUDEOIL19DEC26FUT` gives `{MCX, CRUDEOIL}`.
    - `CRYPTO:BTCUSD` gives `null`.
    - `NSE:../x` and `NSE:` followed by 41 `A`s give `null`.
    - `pickerTargets` over `NSE_INDEX:NIFTY`, `NFO:NIFTY02DEC2626000CE` and `NSE:RELIANCE` gives `[{NFO, NIFTY}, {NFO, RELIANCE}]`.
  - `model.test.ts`:
    - The phone's "one live spot marks ATM, the money and its own place (ux OC-3)", from `optionchain.test.tsx`.
    - `chainEveryMs(true, 'home', true)` is `30_000`, `(false, 'home', true)` is `5_000`, `(false, 'tunnel', true)` is `10_000`, and `(false, 'home', false)` is `null`.
    - `nearestStrike([24500, 24550, 24600], 24560)` is `24550`, and `nearestStrike([], 1)` is `null`.
  - `live.test.ts`, partial copy: the phone's three `underlyingOf` cases unchanged; "the strike counts, the refresh and the throttle are the web page's" with the throttle line removed; "a tick replaces the LTP and the top of the book, rounded to the tick" changed to call `mergeRow` instead of `liveChain`.
  - `useOptionChain.test.tsx`, with `chainReply({greeks: true})` and the clock pinned:
    - "reads the expiries, then the nearest expiry's chain with with_greeks true and strike_count 10; the ATM call's IV, delta, gamma, theta and vega are the reply's"
    - "switching the expiry twice fast shows only the last reply"
    - "live: the chain every 30,000 ms; polling home: 5,000; tunnel: 10,000; the screen hidden: none"
    - "the feed going to polling moves the chain poll from 30,000 to 5,000 ms, and back to live moves it to 30,000"
    - "NFO at 18:00 IST: one read and no poll; MCX (CRUDEOIL) at 18:00 IST: polled"
    - "a failed refresh keeps the rows and sets refreshFailedAt"
    - "no expiries: ready with list []; retry() reads the list again"
    - "a failed first read: failed with userMessage"
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/market/options src/features/optionchain` fails on the missing modules.
- [ ] **Step 3: Implement.** Copy the files, cut the partial ones, and fix their imports. Record every row in the ledger (milestone 3, task 7), naming the kept symbols and cases: `expiry.test.ts` partial; `live.ts` and `live.test.ts` partial; `test/helpers/chains.ts` changed (`greeks`), which the phone does not need since it computes Greeks itself; the OC-3 case as its own row from `src/features/optionchain/optionchain.test.tsx` to `src/features/optionchain/model.test.ts`. "Written for the TV": `useOptionChain.ts` (the phone's `src/features/optionchain/hooks/useOptionChain.ts`, `useChainFeed.ts` and `src/market/options/data.ts`, on TanStack Query there). "Not copied, on purpose": the Black-76 engine (`black76.ts`, `engine.ts`, `greeksChain.ts`, `pyRound.ts`, the web's `optionGreeks.ts`) and repricing.
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and `npm run export && npm run bundles` exits 0.
- [ ] **Step 5: Commit.** `feat(options): the option chain's expiries, chain poll and live leg merge, from the phone`
- [ ] **Step 6: Push and CI.**

### Task 8: The option chain screen, from the top bar

**Files:**
- Create:
  - `src/market/instruments/useSymbolSearch.ts`, `useSymbolSearch.test.tsx`
  - `src/features/optionchain/{copy.ts,layout.ts,StrikeRow.tsx,ExpiryRow.tsx,UnderlyingPicker.tsx,OptionChainScreen.tsx}`
  - `layout.test.ts`, `optionchain.test.tsx`
  - `src/features/chart/away.ts`
  - `src/app/(app)/optionchain.tsx`
- Modify:
  - `src/features/chart/{TopBar.tsx,ChartScreen.tsx,SearchScreen.tsx,copy.ts}`, `screen.test.tsx`, `search.test.tsx`
  - `test/appRoutes.test.tsx`
  - `scripts/no-orders.test.mjs` (`SCANNED` adds `src/features/optionchain`; `ORDER_WORDS` adds `optionsorder`, `optionsmultiorder`, `placegttorder`, `modifygttorder` and `cancelgttorder`)
  - `docs/shared-from-mobile.md`

**Interfaces:**
- Consumes: Task 7's data, `pickForChart`, `WindowedRows`, `windowInset`, `centredFirstRow`, `firstShownRow`, `useLiveQuote`, `LIVE_EVERY_MS`, `useKeepAwake`, `useWatchlists`, `useMarketOpen`, `textWidth` and `SearchSchema`.
- Produces:
  - `useSymbolSearch(query: string): { kind: 'idle' } | { kind: 'searching' } | { kind: 'found'; rows: Instrument[] } | { kind: 'none' } | { kind: 'failed'; message: string; retry(): void }`, with `SEARCH_DEBOUNCE_MS` and `SEARCH_MAX_ROWS` moved here from `SearchScreen.tsx`: 400 ms after the last change, one `search` call with abort of the one before, distinct rows, at most 50. `SearchScreen` uses it with no change to what it shows.
  - Constants: `LADDER_ROWS_SHOWN = 7`, `LADDER_ROW_H = 38`, `LADDER_COLS = [68, 68, 94, 94]` (outer to inner), `STRIKE_COL = 96`, `OPTION_CHAIN_KEEP_AWAKE_TAG = 'openalgo-tv-option-chain'`.
  - `chainLayout(): { half: Box; halfInner: Box; used: Box }` in `layout.ts`, with `Box`, `CONTENT` and `lineOf` from `src/ui/tv/box.ts`; `used` is the width of a ladder row with the window's inset and the height of the screen's rows (Task 1's 5.4 layout).
  - Hrefs: `optionChainHref(inst: Inst | null): Href` gives `/optionchain?exchange=<EX>&symbol=<SYM>` (each part encoded), or `/optionchain` when null. `watchlistHref = '/watchlist'`.
  - `OptionChainScreen({ from: Inst | null })` opens on `(from && chainTargetOf(from.exchange, from.symbol)) ?? DEFAULT_TARGET`.
  - The focus is `{ strikeId: string; side: 'ce' | 'pe' }`. After each chain read, `firstRow` is recomputed from that strike's new item index; a strike no longer listed moves the focus to `nearestStrike`'s same side.
  - Each half calls `useLiveQuote(optionsExchange, leg.symbol, 1, LIVE_EVERY_MS, false)` and applies `mergeLeg` only while the feed is `'live'`. `StrikeRow` is memo'd on its row, its focus and the view.
  - `CHART_COPY.optionChain = 'Option chain'`; its top bar hint is `HINT_COPY.topBarOpen`.
  - The top bar: `TopItem` adds `'optionChain'`, `onOptionChain(): void`, and testID `top-optionchain` between `top-watchlist` and `top-layout`.
  - `CHAIN_COPY`:
    - `underlying: (u) => \`Underlying: ${u}\``
    - `view: { price: 'View: Prices', greeks: 'View: Greeks' }`
    - `search: 'Search for an underlying'`, `indices: 'Indices'`, `fromWatchlist: 'From your watchlist'`
    - `pickerNone: (q) => \`No underlyings match ${q}\``, `pickerFailed: 'The search did not work. Try again.'`, `pickerRetry: 'Retry'`
    - `retry: 'Try again'`, `changeUnderlying: 'Change underlying'`
  - `CHAIN_HINT`:
    - `leg: 'OK: open chart · Up/Down: strikes · Left/Right: call or put · Back: return to chart'`
    - `expiry: 'OK: show this expiry · Left/Right: move · Down: strikes · Back: return to chart'`
    - `underlying: 'OK: change underlying · Left/Right: move · Down: expiries · Back: return to chart'`
    - `view: { price: 'OK: show Greeks · Left/Right: move · Down: expiries · Back: return to chart', greeks: 'OK: show prices · Left/Right: move · Down: expiries · Back: return to chart' }`
    - `pickerField: 'Type an underlying · Down: results · Back: close'`
    - `picker: 'OK: show its option chain · Back: close'`
    - `pickerRetry: 'OK: try again · Back: close'`
    - `retry: 'OK: try again · Back: return to chart'`
    - `changeUnderlying: 'OK: change underlying · Back: return to chart'`
  - testIDs: `oc-screen`, `oc-underlying`, `oc-view`, `oc-expiry-<DDMMMYY>`, `oc-ce-<strikeId>`, `oc-pe-<strikeId>`, `oc-spot`, `oc-footer`, `oc-error`, `oc-retry`, `oc-change-underlying`, `oc-picker`, `oc-picker-field`, `oc-picker-row-<i>`, `oc-picker-line`, `oc-picker-retry`, `oc-hint`.

- [ ] **Step 1: Write the failing tests.**
  - `useSymbolSearch.test.tsx`: "one search 400 ms after the last key; a newer query aborts the older; at most 50 distinct rows; nothing found is none; a failure is failed, and retry() searches again". `search.test.tsx` passes unchanged after `SearchScreen` uses it.
  - `layout.test.ts` (Review Focus 1), measuring with `textWidth`: "the fullest ladder row fits": Prices `12.5Cr`, `245.67`, `+1,234.50`, `12,345.65` and Greeks `99.99`, `-99.99`, `0.0012`, `-0.5000` each `<=` its `LADDER_COLS` width at `type.body`; strike `12,345.50` `<= STRIKE_COL`; both halves, the strike column and the window's inset within 864 dp; the header, expiry row, column head, 7 rows of `LADDER_ROW_H`, footer and hint within 486 dp.
  - `optionchain.test.tsx`, with `chainReply({greeks: true})`, `fakeWatchlists` and the clock pinned:
    - "from NSE_INDEX:NIFTY: NIFTY on NFO, the nearest expiry, 21 strikes with the spot row, the ATM row centred, and the ATM call focused"
    - "feed live: only mounted rows' legs hold mode-1 quotes (at most 18), and leaving releases all and stops the poll"
    - "feed polling: the legs register no polling consumer and show the chain poll's LTP"
    - "OK on a call: pickForChart({exchange: 'NFO', symbol: <its symbol>}) and router.back() once"
    - "View: Prices shows OI, IV, Change and LTP each side with the reply's IV; View: Greeks shows the reply's Delta, Gamma, Theta and Vega at GREEK_DP"
    - "a spot tick re-renders no StrikeRow; the ladder's spot row and ATM follow the next chain read"
    - "an expiry pill shows its chain, and the new chain's ATM call has the focus" (Review Focus 5)
    - "a refresh that shifts the strikes by one keeps the focus on the same leg, still shown" (Review Focus 5)
    - "a refresh without the focused strike focuses the nearest strike's same side" (Review Focus 5)
    - "the spot row crossing a strike keeps the focused leg shown" (Review Focus 5)
    - "no expiries: 'No option expiries for RELIANCE.' with Change underlying focused, and OK on it opens the picker"
    - "a failed read: its sentence with Try again focused; a failed refresh keeps the rows and the footer says 'Couldn't refresh at 10:42:13. Retrying.'"
    - "the picker lists the field, then NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX, SENSEX50, then the shown list's underlyings; typing RELI lists NSE:RELIANCE, whose chain opens on NFO; Back closes the picker and Underlying has the focus"
    - "a picker built from a 250-item list mounts at most 50 rows, and moving down 20 rows keeps the focused row shown"
    - "the picker's search finds nothing: 'No underlyings match XYZ'; it fails: its sentence with Retry, and Retry searches again"
    - "hints: a leg, an expiry, Underlying, View in Prices and in Greeks, the picker's field and rows, Try again and Change underlying, as CHAIN_HINT words them"
    - "while the first reads are out, the header, the expiry row and empty ladder rows show (the screen's layout, no spinner)"
    - "Back with no picker open: router.back() and no pick"
    - "no focusable element names Buy, Sell or an order, and there is no ticket"
    - "the option chain keep-awake tag is active while the chain shows, and released while the first read has failed"
  - `screen.test.tsx` (Review Focus 1):
    - `BAR` gains `'top-optionchain'`. At the longest symbols and every chart type, every button except the chart type is whole and the row is within 792 dp. A weekly NIFTY option at Candles and 15m keeps all eight whole, and `room` is `960 - 2 * 48 - 8 * 8 - 8`.
    - "Option chain opens /optionchain?exchange=NFO&symbol=NIFTY02DEC2626000CE for the active pane once on a double press, and Back with no pick focuses it; its hint is 'OK: open · Left/Right: move · Down: chart'"
    - "with /optionchain in front, every pane is switched off and its live subscription released" (design 6.3)
  - `scripts/no-orders.test.mjs`: the planted-file case finds each of the five new words, and the scan of the repo still finds none.
  - `appRoutes.test.tsx`: "the chart reaches the option chain, and a leg's pick shows in the active pane".
- [ ] **Step 2: Run the tests and watch them fail.** `npx jest src/market/instruments src/features/optionchain src/features/chart test/appRoutes` and `npm run test:scripts` fail.
- [ ] **Step 3: Implement.**
  - The ladder's items are `ladderItems(rows, chain.underlying_ltp)`, and the spot item is not focusable.
  - The header's spot is live through `underlyingOf` at mode 2, or `underlying_ltp` when that is null.
  - The picker is a focus guide that traps the focus while it is open; its rows are a `WindowedRows` list.
  - Record in the ledger (milestone 3, task 8). "Written for the TV (not a copy)": `StrikeRow.tsx`, `UnderlyingPicker.tsx` and `OptionChainScreen.tsx` (the phone's same-named files under `src/features/optionchain/components` and `screens`), `ExpiryRow.tsx` (the phone's `components/ExpiryPicker.tsx`), and `useSymbolSearch.ts` (moved out of the TV's own search). "Not copied, on purpose": `LegSheet.tsx`, the ticket parts of `model.ts`, `ChainSkeleton.tsx` (the TV shows its real layout instead).
- [ ] **Step 4: Run the tests and watch them pass.** The tests pass, the five CI checks exit 0, and so does the export chain (`scripts` changed).
- [ ] **Step 5: Commit.** `feat(optionchain): the option chain at TV size from the top bar, and a leg opens in the active pane`
- [ ] **Step 6: Push and CI.** At this push, ask the owner (one message) for a web watchlist of about 250 symbols on OpenAlgo web for Task 9, including one MCX future and one CRYPTO symbol if the broker has them. The Mac never writes to the owner's server.

### Task 9: Check on the owner's TV in and after market hours, and open the pull request

**Files:**
- Modify:
  - `docs/superpowers/specs/2026-11-30-openalgo-tv-design.md`: 5.2 and 5.4 "Checked on the owner's TV", 6.3 memory with the screens open, and the walk's press counts under 5.0
  - `README.md` (status: watchlist and option chain)
- Fixes found here each get a test-first commit of their own before Step 7.

**Interfaces:**
- Consumes:
  - the CI artifact `android-tv-apk`
  - `scripts/install-tv.mjs 192.168.1.9 <apk>`
  - `scripts/tv-check.mjs 192.168.1.9 launch|shot|keys|mem|log`

- [ ] **Step 1: Install.**
  - If `main` has moved since the rebase, rebase onto `origin/main` again, then Push and CI (`--force-with-lease`).
  - Run `gh run download <id> -n android-tv-apk -D dist-tv`, then `node scripts/install-tv.mjs 192.168.1.9 dist-tv/<apk>`.
  - Use NSE hours (09:15 to 15:30 IST) for Steps 2 to 4, the after-close pass (Step 5) between 15:40 and 23:00 IST, and finish everything before the server's 03:00 IST logout.
  - The list: the owner's 250-symbol web list if it exists; otherwise the longest web list there, with its length recorded in the design.
- [ ] **Step 2: Run the scripted walk.** Screenshots go to `dist-tv/` and are not committed. Before running, write down for each press the testID expected to have the focus; after each press take a `shot` and compare. Record each path's key count.
  - **Watchlist.**
    - `launch`; `menu`, then `right` until `top-watchlist`; `select`: the first tile has the focus (`shot wl-open`).
    - `up` from the top row: the shown list's tab (`shot wl-tabs`). `right`, rest 1 s: the next tab, its list shown (`shot wl-tab-right`). `left`: back. `down` from a tab: its first tile. `select` on a tab: its first tile.
    - On the top row, `right` x 3: the focus stops on the third tile and never goes to the panel (`shot wl-right-edge`).
    - `down` x 4: row 4 focused, the window moved one row, the panel following after the rest (`shot wl-window`). `up` x 4: row 1 shown again (`shot wl-window-up`). `up`: the tab.
    - `down` x 30 through the long list (rest 1 s at row 10), then `shot wl-deep`.
    - If Try again shows: `right` from the last tab reaches it, and `down` from it reaches a tile.
    - `select` on a tile: `shot picked` shows it maximized; `back` shows the grid with it in place.
    - Watchlist again, then `back` with no pick: `top-watchlist` has the focus.
  - **Option chain.**
    - From the top bar, `right` to `top-optionchain`, `select`: the ATM call has the focus (`shot oc-open`).
    - `right`: the ATM put (`shot oc-put`); `left`: the call.
    - `down` x 5: the window moved, the focused leg shown (`shot oc-down`).
    - `up` until the expiry row: the nearest expiry (`shot oc-expiry`); `right`, `select`: the new chain, its ATM call focused (`shot oc-new-expiry`).
    - `up` from the expiry row: Underlying (`shot oc-header`); `right`: View; `select`: Greeks columns (`shot oc-greeks`); `select`: Prices again.
    - `left` to Underlying, `select`: the picker, its field focused (`shot oc-picker`); `down`: the first index row; `down` x 9: the focused row shown (`shot oc-picker-deep`); `back`: the picker closed, Underlying focused.
    - Down to a leg, `select`: the chart maximized with it (`shot oc-leg`); `back`: the grid.
    - Option chain again, then `back` with no pick: `top-optionchain` has the focus.
  - `log`: `scanLog` finds no token-shaped text.
- [ ] **Step 3: The owner's check (market hours).**
  - Tiles: prices and changes move, and depth follows the resting focus with 5 levels, the totals and the ratio bar.
  - NIFTY: the index sentence with OHLC.
  - Any symbol the broker gives no depth for: the no-depth sentence.
  - The default list on a 2.0.3.8 profile, if one is to hand.
  - The option chain: live LTPs move, and the Greeks refresh with the 30 s poll.
  - From 3 m, the owner reads the top bar's 16 sp words, a tile (name, contract, price, change), the depth panel's levels, totals and stats, and a ladder row in both views. Any line that does not read is a fix.
  - ~~3 or 4 columns: the owner's pick. 4 changes only `TILE_COLUMNS`, with its tests, and the fullest-tile layout test must still pass.~~ Decided (ruling M3-R5, owner, 2 Dec 2026: "Keep 3"): 3 columns.
- [ ] **Step 4: The first-time-person walk (5.0 item 9).** Reach the watchlist, open a symbol, zoom, change the layout, return to the chart, then open the option chain, pick an expiry and open a leg. Record each step's presses beside the scripted count. Any step that confuses, or that takes more than twice the scripted presses, is a fix.
- [ ] **Step 5: The after-close pass (15:40 to 23:00 IST, NSE closed, MCX open).**
  - The watchlist opens with every tile priced (the seed), none at `--`.
  - Resting on an NSE stock: "Market closed" with the last values; never the broker sentence (`shot wl-closed`).
  - Resting on an MCX future: live depth, not "Market closed" (`shot wl-mcx`).
  - A CRYPTO symbol, if the list has one: not closed.
  - The NFO option chain shows its last values and makes no poll after the first read (`log`); the MCX CRUDEOIL chain polls.
- [ ] **Step 6: Memory on the 32-bit TV.** Run `tv-check mem`:
  - on the 4-pane chart
  - with the watchlist open over it, after scrolling a 250-symbol list down and back
  - with the option chain open 10 minutes
  - every 10 minutes through a 30-minute soak, alternating watchlist, chain and chart

  The limit is 420 MB (ruling M3-R4, owner, 2 Dec 2026: "Accept, limit 420 MB", after the soak measured up to 409 MB against M2's 400 MB): app plus renderer PSS at or under 420 MB at 4 panes, and no renderer loss or low-memory kill. Anything over that goes to the owner before the PR.
- [ ] **Step 7: Record and open the PR.**
  - Write the figures, the press counts, the after-close results, the list length used and the owner's picks into the design and README.
  - Commit `docs: the watchlist and the option chain checked on the owner's TV`, then Push and CI.
  - Open the PR `feat/m3-watchlist` into `main`. Its body has the CI run, the screenshots described, the memory figures, the press counts, any bundle rebaselines, and the owner's check, and ends with the attribution line.
  - Merging needs the owner's OK.
