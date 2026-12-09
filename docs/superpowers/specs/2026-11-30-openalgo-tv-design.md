# OpenAlgo TV: design

**Status:** draft for the owner's approval · **Date:** 2026-11-30 · **Release:** 0.1.0 · **Repository:** `marketcalls/openalgo-tv` (public, AGPL-3.0)

## 1. Intent

OpenAlgo TV puts a trader's OpenAlgo charts on a television. It is a **charting-only** app for Android TV (Google TV,
Android TV boxes, Fire TV), driven by the TV remote. The trader signs in once with a code they approve on OpenAlgo web,
and the TV shows the same chart layout, indicators, drawings and watchlists they set up on OpenAlgo web `/trading`, with
live prices. It never places, modifies or cancels an order (owner, 2026-11-30: "it is only a charting app").
A build for Samsung's Tizen TVs and Smart Monitors, with the same screens and rules, is designed in
`2026-12-09-tizen-design.md` (in testing on `feat/tizen`; it needs the owner's OK).

Why: a trader wants their markets on the big screen beside the desk, without a PC, and without typing a 64-character API
key on a remote. Device sign-in (OpenAlgo 2.0.3.7+) was built for exactly this: its server already registers the
client `openalgo-tv` ("OpenAlgo TV", `utils/device_auth/clients.py:40`).

## 2. Goals, non-goals, anti-goals

**Goals (0.1.0)**
1. Sign in with device sign-in: the TV shows a code and a QR code, the trader approves on OpenAlgo web `/device`.
2. The chart: the latest openalgo-charts (2.7.5), with the chart setup synced one way from OpenAlgo web: the web
   layout's panes, studies and their settings, chart type, chart settings, interval favourites and drawings.
3. Indicators: the 113 built-ins and the trader's OpenScript studies; add or remove studies with the remote.
4. Watchlists: the web's own watchlists, read-only, with live prices (owner, 2026-11-30: "Web's lists").
5. Option chain: pick an underlying and expiry, see strikes around the ATM with LTP, OI, IV and Greeks; open any leg's chart.
6. Live data over the OpenAlgo WebSocket, falling back to polling as the phone does.
7. The OpenAlgo logo for the launcher icon and the Android TV banner, as openalgo-mobile uses it (owner, 2026-11-30).
8. Everything a remote can reach with the D-pad, Select and Back alone.
9. ~~Voice search for symbols with Google's voice input on the TV~~ (owner, 2026-11-30). Withdrawn on 2026-12-01 at
   the owner's request (ruling M2-R21): symbols are typed, section 5.6.

**Non-goals (0.1.0)**
- Orders of any kind, positions, holdings, funds, order books, GTT, baskets, strategies, the assistant, alerts.
- Creating or editing drawings on the TV (synced drawings are shown).
- Writing anything back to the server: chart setup and watchlists flow one way, from the web (as the phone's chart sync, owner 2 of the chart sync decisions).
- Custom JS indicators: the server lists them as `not_on_devices` for every device.
- Replay, backtest, the OpenScript editor, data export, snapshots.
- Apple TV (react-native-tvos supports tvOS; a later release can add it).
- Phones and tablets: the TV app declares itself TV-only.

**Anti-goals** (it fails even if it works, if...)
- ...the device token or any key reaches the chart's WebView, a bridge message, a log or a backup.
- ...the app asks for the Trading scope, or shows any control that could place an order.
- ...a screen leaves the remote with no visible focus, or a place the remote cannot leave.
- ...a cheap TV box (2 GB RAM) stutters with the web's layout open: the grid is capped (section 6.3) before that happens.

## 3. Constraints

- **Server:** OpenAlgo 2.0.3.7+ with device sign-in turned on under Admin, Device sign-in. Chart sync needs the server's
  `chart_sync` discovery block. Web watchlists need OpenAlgo **2.0.3.9** (section 8); older servers get a default list.
  OpenAlgo Desktop 1.0.x has no device sign-in: the TV shows the phone's Desktop "not yet" screen.
- **Plain HTTP** only on the local network (the server refuses device sign-in over HTTP from the internet or an unknown
  network, 2.0.3.8). A TV on the LAN reaches `http://<lan-ip>:5000` and `ws://<lan-ip>:8765`.
- **Scopes:** the TV requests `read:market read:charts` only (the server's `parse_requested` narrows the client's
  defaults `read:market read:account read:charts`). No `read:account`, never `write:orders`.
- **Tokens:** access tokens last 15 minutes, refresh tokens 30 days and rotate. Both live only in the Android Keystore via
  expo-secure-store, as on the phone.
- **Hardware:** the target floor is a 2 GB RAM Android TV device (Chromecast with Google TV class, Fire TV Stick 4K
  class) with Android System WebView 120+. The UI is laid out for 960x540 dp (1080p at xhdpi) inside the TV safe area
  (48 dp left and right, 27 dp top and bottom).
- **Licences:** this repository is AGPL-3.0, like openalgo-mobile, from which it copies code (section 10).
  openalgo-charts is Apache-2.0, which AGPL-3.0 can include.

## 4. Approaches (how it is built)

| Approach | What it means | Trade-off |
|---|---|---|
| **A. Expo 58 + react-native-tvos 0.88.1 (picked)** | The phone's stack (React Native 0.88.1, Expo 58) built for TV through `react-native-tvos@0.88.1-0` and `@react-native-tvos/config-tv`. The phone's device sign-in, chart sync, live data, Desktop detection and Expo DOM chart page are copied and kept in step. | Most reuse: the hard parts (sign-in, sync, the chart page and its bridge) are already built, tested and released. Focus handling is React Native's TV focus engine, less mature than Compose's. |
| B. Kotlin + Compose for TV, chart in a WebView | A native TV app; the chart page is a bundled web page. | The best focus handling, but sign-in, sync, live data and the chart bridge are rewritten in Kotlin and kept in step by hand with the phone. |
| C. A web app in the TV's browser | `/trading` itself, or a TV page, opened in a TV browser. | No install, but Android TV ships no good browser, the remote cannot drive `/trading`, and the web session is not a device sign-in. |

The owner handed over the how ("help me build it", "create the project commit and push periodically, create CI"), so
**A is Claude's call**: it builds on what openalgo-mobile already ships and keeps one behaviour across phone and TV.

## 5. What the trader sees

### 5.0 The UX bar (owner, 2026-12-01)

Owner: "make the UI experience beautiful and even kids should be able to handle it easily". Every screen is held to
this, and the Milestone 2 TV check and every later milestone's check test it on the owner's TV (ruling M2-R16):

1. The arrows, OK and Back reach everything. No long press or hidden key is ever required; Play/Pause and the channel
   keys (Page Up and Page Down in a long list) are shortcuts only. The remote's search and microphone keys are the TV's
   own (its Assistant), not the app's (ruling M2-R21, section 5.6).
2. Each screen shows one hint line at the bottom saying what the keys do there, in words (no glyphs or emojis),
   e.g. "OK: open chart · Back: return to chart". While the TV keyboard is up over a field, the hint names both of
   Back's steps, the keyboard first, then the panel, picker or screen ("Back: hide the keyboard then go back"), so it
   is true with the keyboard up and after Back has hidden it. A known one-key limitation (task 9a fix round 1, from
   the owner's TV): its keyboard, Gboard for TV, floats over the app and leaves the app's insets alone, so the app
   hears no `keyboardDidShow` or `keyboardDidHide`, and the keyboard takes the first Back itself; the app learns the
   keyboard is down only when the next D-pad key or OK reaches it, so the typing hint stays up from that Back until
   that key (Back, Menu and the media keys do not count), and the field's own hint comes back then.
3. A large, unmistakable focus ring. Focus is never lost, invisible or trapped.
4. Back always goes one step back.
5. Menus hold about 7 items at most, the most used first.
6. Plain words, no jargon in labels; text readable from 3 m. No number or word is ever cut: a row with too little room
   leaves out whole items, the least useful first (Milestone 3, task 9c; section 5.3, "Each pane's read-outs").
7. A problem is one plain sentence and one button. Loading shows the screen's layout, never an endless spinner.
8. One look: one set of colour tokens, one spacing grid, rounded tiles and panels, a gentle focus grow (about 1.05
   over 150 ms), the OpenAlgo logo.
9. The TV check includes a first-time-person walk: reach the watchlist, open a symbol, zoom, change the layout,
   return to the chart, with the presses each takes recorded; anything that confuses or takes too many is fixed.

**Text size** (Claude's call, Milestone 3 plan): no text on the watchlist or the option chain is below `type.caption`
(16 sp, the hint line's size). Line heights are `ceil(1.2 x size)`. Layout tests measure the fullest rows in Roboto
(the plan's Review Focus 1: the fullest tile, depth panel and ladder row), and the TV check reads them from 3 m.

**The walk on the owner's TV** (2 Dec 2026, Milestone 3 task 9; item 9). The scripted presses, counted on the TV with
the focused view read after each press:

- The chart (a bottom-row pane) to the watchlist: Down, OK (2).
- A symbol opened from the first tile: OK (1).
- Back to the chart: Back (1).
- The chart to the option chain: Down, Right, OK (3).
- To another expiry: Menu (1) to the shown expiry's pill, then Right once per expiry and OK (1) (checked after the
  close on 3 Dec, 5.4).
- A leg opened, with the ATM call focused as the chain opens: OK (1).
- Back from any of them: 1, the focus returning to where you left (from the watchlist or the option chain, its button
  on the bottom row).

The owner walked the option chain and the watchlist (09:16 to 11:10). That walk was not counted in presses:
only the owner's answer, "No, it was easy", is recorded (ruling M3-R5). Zoom and a layout change, the walk's other two steps,
were not counted in this check.

### 5.1 First run

1. **Server address.** One field with the TV keyboard, empty (after a sign-out it holds the last server's address),
   and a hint "The address you open OpenAlgo at, for example http://192.168.1.10:5000". A bare address is completed:
   https for a public name, http and port 5000 on the home network. (It was pre-filled `http://192.168.` until the
   M70B check on 9 Dec 2026, where an owner with a public https server had to delete it first.) The app reads
   `/.well-known/openalgo-device` and branches as the phone does: device sign-in on, turned off (tells the admin where
   to turn it on), server not ready, OpenAlgo Desktop (not yet), not OpenAlgo.
2. **Sign in.** The phone's device screen at TV size:

```
+--------------------------------------------------------------------------------+
|  OpenAlgo TV                                                                   |
|                                                                                |
|   On your phone or computer, open                +-------------+               |
|   http://192.168.1.10:5000/device                |  [QR code]  |               |
|   and enter                                      |             |               |
|                                                  +-------------+               |
|        WDJB-MJHT                                                               |
|                                                                                |
|   This TV asks to: see market data, see your chart setup.                      |
|   Code expires in 9:41                    [ Get a new code ]   [ Change server ]|
+--------------------------------------------------------------------------------+
```

3. On approval the TV loads the chart setup (one way, section 7) and the watchlists, then opens the Chart (owner,
   2026-11-30, from the TV test: "tv opened directly settings instead of charts"). A signed-in TV opens straight to the
   chart on every app open; there is no Home screen.

### 5.2 Watchlist: tiles with market depth (owner, 2026-12-01)

Owner: "in openalgo tv i want a beautiful watchlist tiles with market depth as well"; depth follows the focused tile
(owner's pick over depth in every tile and depth on Select). Reached from the **Watchlist** button at the left end of
the chart's bottom row (section 5.3; owner, 2026-12-01, ruling M3-R1); built first in Milestone 3, and until then the
chart does not show it.

```
+----------------------------------------------------------------------------------+
| [ Nifty 50 ]  [ Banks ]  [ F&O ]                              from OpenAlgo web  |
|                                                                                  |
| +------------+ +------------+ +------------+   | RELIANCE   NSE                  |
| | NIFTY      | | BANKNIFTY  | | RELIANCE   |   | 1,285.60   +14.10  +1.10%       |
| | 24,112.95  | | 52,310.40  | | 1,285.60   |   |   Qty    Bid  |  Ask    Qty      |
| | +0.42%     | | -0.18%     | | +1.10%     |   |  ####  1285.50 | 1285.70  ###    |
| | L --|--- H | | L -|---- H | | L ----|- H |   |   ###  1285.45 | 1285.75  ##     |
| +------------+ +------------+ +============+   |   (5 levels)                    |
| +------------+ +------------+ +------------+   | Buy 1.2L  [=======---]  Sell 0.9L|
| | HDFCBANK   | | INFY       | | TCS        |   | O  H  L  Prev close  Vol  ATP   |
| | 1,742.10   | | 1,563.25   | | 4,021.80   |   | Circuit 1,157.05 - 1,414.15     |
|                                                                                  |
| OK: open chart · Up: lists · Back: return to chart                               |
+----------------------------------------------------------------------------------+
```

- **Tiles** (left, about two thirds of the width, 3 columns, which the owner kept after the TV check: "Keep 3", ruling
  M3-R5): the symbol in bold with its exchange small beside it, the live price large, the change and its percentage
  in green or red, the day's low-to-high bar with the price marked on it, and a thin edge in the direction's colour.
  The focused tile gets the focus ring and grows slightly (5.0).
- **Depth panel** (right) follows the focused tile: the symbol, price and change; 5 bid and 5 ask levels, each with a
  quantity bar scaled to the panel's largest quantity; total buy and sell quantity with a ratio bar; open, high, low,
  previous close, volume, average price (ATP), and circuit limits when the broker sends them; the time of the last
  update. An index reads "Indices have no market depth" and shows open, high, low and close. A broker that gives no
  depth for a symbol: one line, "Your broker sends no depth for this symbol", and the quote's values.
- **Remote:** the arrows move between tiles; Up from the top row reaches the list tabs, where Left and Right switch
  lists; the Menu key gives the shown list's tab the focus from anywhere on the screen, as Menu reaches the top bar on
  the chart (ruling M3-R3, Claude's, task 9b); OK opens that symbol's chart (where it opens: section 5.3); Back returns
  to the chart. Nothing on this
  screen places an order (2, anti-goal).
- **Data and cost:** live quotes only for the tiles on screen and one row either side; market depth for one symbol
  at a time, switched once focus has rested on a tile for about 300 ms, so scrolling does not churn the broker's
  subscriptions; at most 4 updates a second per tile and for the panel. Depth comes over the WebSocket's depth mode,
  with one REST `/api/v1/depth` read when the stream gives none. The device's Market data scope (`read:market`)
  already covers quotes and depth; no server change.
- **Market closed:** the last values stay, with "Market closed" in the panel.
- **Lists:** the web's lists in their order (section 8), up to 250 symbols each, scrolled a row at a time. An empty
  list says "This list is empty on OpenAlgo web". On a server without web watchlists the tab reads "Default list" and
  the line says "Update OpenAlgo to 2.0.3.9 to see your web watchlists".
- **The 32-bit TV:** the grid is virtualised; tiles re-render only when their own values change.

**Milestone 3's decisions** (each Claude's call, Milestone 3 plan):

- **Screen rows.** Top to bottom, inside 864 x 486 dp: the tabs (36 dp of dense pills), the list line (32 dp), the tiles
  and the panel (370 dp), the hint line (24 dp), with 8 dp between them.
- **Tiles.**
  - 3 columns (`TILE_COLUMNS`, kept by ruling M3-R5) and 3 rows on screen (`TILE_ROWS_SHOWN`). Tiles take two thirds
    of the width after a 16 dp gap, the panel one third. By the plan's arithmetic a tile is about 180 x 116 dp, and its
    inner box, inside the 3 dp ring and 4 dp padding, about 166 x 102 dp.
  - Four lines, no gaps between them: the name (`type.body` 20, bold), the detail (`type.caption` 16: the contract for a
    derivative, `26000 CE 2 Dec`, else the exchange), the price (`type.heading` 26, the live price large), and the
    change with its percentage (`type.caption` 16). A 4 dp range bar sits under them. A derivative's underlying is the
    name, so no two contracts look the same.
  - The rows are windowed by hand: those on screen and one either side are mounted. Rows are keyed by row index and
    tiles by `EXCHANGE:SYMBOL`. The window moves a row at a time to keep the focused tile shown, and after a list
    refresh it is recomputed from the focused tile's new index.
  - A repeated `EXCHANGE:SYMBOL` within a list is shown once, the first time.
  - When rows mount, one batched `multiquotes` read seeds the newly mounted tiles (the phone's snapshot), so a price
    shows before the first tick and after the close. A newer tick wins. The seeded set starts again each time the
    screen comes to the front. A key counts as seeded only while the tick store still holds its quote or a read for
    it is out: the store lets a quote go 60 s after its last tile unmounts, and a row that comes back after that is
    read again (final review: after the close no tick would fill it).
- **Depth panel.**
  - The panel switches 300 ms after the focus stops. It is not focusable.
  - Inside its 8 dp padding, top to bottom, in the sketch's order: the header (the name and contract, `type.caption`
    bold), the live price (`type.body` bold) with the day's change and its percentage beside it, as the tile words
    them (the change gives way with an ellipsis at the fullest; the price keeps its width), the status line (the
    sentence on the left, `Updated 10:42:13` on the right), the level head (`Qty  Bid | Ask  Qty`), 5 level rows, the
    totals with the ratio bar on one line under them (`Buy 1.2L [ratio bar] Sell 90K`, the totals in the levels'
    units), the stats as three rows of two label-over-value cells (Open, High, Low, Prev close, Volume, ATP), and the
    circuit line, with 2 dp between blocks and none inside the ladder (its head, levels and totals line are one line
    each). All at `type.caption` but the price. When a sentence replaces the levels (index, no depth, read failed),
    it takes up to two lines; an index has no head or totals, and its sentence takes the ladder's place.
  - A level row is two halves 16 dp apart, so the bid and ask prices never read as one run of digits from 3 m: the
    bid's quantity at its outer edge and its price at the middle, the ask's the other way round. A level's quantity
    is exact below 1,000, else two figures and the Indian unit (`1.2K`, `46K`, `1.2L`, `13L`, `1.5Cr`), carried to
    the next unit when it rounds up to it, and 99 crore or more shows `99Cr`: the widest it can be fits beside the
    widest price (`fmtOi`'s `100.0K`, `10.00L` and wider did not). Prices are `fmtPrice`.
  - Depth is WS mode 3 with 5 levels. A level priced 0 is not drawn, and a book with no priced level, from the stream
    or the read, counts as no depth. While the feed is live and no priced depth tick has come within 2,000 ms, there is
    one REST `depth` read. While the feed is not live (polling, reconnecting, or any other state), depth comes from the
    polling engine's depth consumer, which it skips while depth is live; back to live, the 2,000 ms wait and its one
    read run again.
  - "Market closed" comes from the server's calendars, timings and holidays, as the chart reads them once per services
    container. Until they are read, the fixed hours (`isExchangeOpen`) answer. An open screen checks again every
    60,000 ms. `NSE_INDEX` and `BSE_INDEX` follow NSE and BSE, `MCX_INDEX` follows MCX, and CRYPTO is always open.
  - One line, in this order of precedence: index, then closed, then no depth, then read failed. While the symbol's
    market is closed, the panel never shows the no-depth sentence: it shows "Market closed" with the last priced book,
    or with the quote's values when there is none.
  - A failed read says "Market depth could not be read", the quote's values stay, and the focus resting on the tile
    again reads once more.
  - Index exchanges are `*_INDEX`.
  - Quantity bars scale to the largest quantity on either side. The bid bars and Buy's share of the ratio bar are
    `trade.buy`, the ask bars and Sell's share `trade.sell`. Every word and number is the foreground or the muted
    foreground, at least 4.5:1 on the panel in light and dark (`trade.buy` is 3.2:1 on white and `trade.sell` 3.8:1
    on the dark card as 16 sp text); the change is `dayText`, the day's colour at 4.5:1 or more (light's rise is the
    palette's green-700).
  - Totals of 0 on both sides from a REST depth read or a poll are not sent, as a 0 price is not (some brokers answer
    all zeros after the close): the day's last totals stay. In session one side at 0 is an answer (a stock locked at a
    circuit). While the symbol's market is closed, a 0 total, volume or OI from a depth read, a depth poll or a quotes
    poll is dropped field by field, so one side's 0 never replaces that side's last total and the panel's Volume never
    reads 0 after the close.
  - Change text (the tile's, the panel's and the option chain header's) is `dayText` in both themes; the trade colours
    are for edges, marks and bars.
  - With no symbol to follow, the panel says "Move to a symbol to see its market depth" while the shown list has
    symbols (the focus on the tabs), and "Add symbols to this list on OpenAlgo web" when the shown list is empty.
  - While the lists load, the tile area shows 3 x 3 empty tile frames and the panel an empty frame.
- **Lines.** One line under the list tabs says one of:
  - "from OpenAlgo web"
  - the update sentence, "Update OpenAlgo to 2.0.3.9 to see your web watchlists" (discovery answered with no
    `watchlists` block)
  - "Sign this TV in again with Charts ticked to see your web watchlists" (403, or no `read:charts` on a server with
    the route). The server is asked first: without the route the line is the update sentence whatever the grant,
    since signing in again cannot add it (Tasks 1 and 2 review)
  - "Could not fetch your web watchlists: showing the default list" (no copy)
  - "Could not refresh your web watchlists: showing the last ones fetched" (copy kept)
  - "Fetching your web watchlists…" (first read out, no copy, at most 3,000 ms; then the default list with the
    could-not-fetch line, and the read can still land)
  - The two could-not lines have one button, `Try again`, at the right end of the tabs row. The update and sign-in
    sentences have none, as chart sync's do.
- **Hints.**
  - A tile in the top row: the spec's hint, "OK: open chart · Up: lists · Back: return to chart".
  - Any other row: "OK: open chart · Arrows: move · Back: return to chart".
  - The tabs: "OK or Down: symbols" unless the list is empty, then "Left/Right: lists" when there is more than one list
    (else "Right: try again" when Try again shows), then "Back: return to chart", joined by " · ".
  - Try again: "OK: try again · Back: return to chart".
  - A tab the focus rests on for 300 ms shows its list; OK on a tab shows it at once and moves the focus to its first
    tile. Up from the top row reaches the shown list's tab.
- **The default list** (section 13 decided): `NSE_INDEX:NIFTY`, `NSE_INDEX:BANKNIFTY`, `BSE_INDEX:SENSEX`,
  `NSE:RELIANCE`, `NSE:HDFCBANK`, `NSE:INFY`, `NSE:TCS`, `NSE:ICICIBANK`, `NSE:SBIN`. These are the phone's default list
  widened to three rows of three.

**Checked on the owner's TV (2 Dec 2026)** (Milestone 3 task 9; the owner's Xiaomi TV of section 6.3, on Android TV
10, 32-bit ARM, 1,842 MB (1,841,820 kB) of memory; builds 08ffe70, 817299f and 92d171e):

- **The list.** The owner's web watchlist of 6 NSE symbols: RELIANCE, WIPRO, ITC, INFY, HDFCBANK and ICICIBANK. The
  250-symbol list the plan asked for was not made. Before the owner added them (08ffe70, 07:48) the list was empty: the
  screen said the empty-list sentence, and Right at the last tab stayed on it.
- **Live, 09:16** (817299f): the 6 tiles with live prices, red edges and changes and their range bars, RELIANCE
  focused with the thick ring. The depth panel in the owner's sketch order: the name, the price and change under it,
  `Updated 09:15:42`, the `Qty Bid | Ask Qty` head, 5 levels with their bars, `Buy 2.3L [ratio bar] Sell 4.5L`, then
  Open, High, Low, Prev close, Volume and ATP. The top row's hint read "OK: open chart · Up: lists · Back: return to
  chart".
- **Ticking, 11:15** (92d171e): between two screenshots the tiles' prices moved: RELIANCE 1,348.70 to 1,348.20, WIPRO
  191.70 to 191.64 and ITC 303.90 to 303.85; RELIANCE's depth panel read `Updated 11:15:32`.
- **Reaching it and back** (08ffe70 and 92d171e, the focused view read after each press): Down from a bottom-row pane
  enters the bottom row at Watchlist, with a true hint; Back from the watchlist leaves the Watchlist button focused
  ("OK: open · Left/Right: move · Up: back to the chart"); a tile pick (RELIANCE) leaves the pane it opened in
  focused; the Menu key gives the Watchlist tab the focus ("OK or Down: symbols"; ruling M3-R3).
- **The owner's picks.** 3 columns ("Keep 3"), and of the owner's own walk: "No, it was easy" (ruling M3-R5). No line-by-line
  read from 3 m of a tile or the depth panel was recorded beyond those answers.
- **Not checked on the TV** (tests cover them): more than one web list (the owner's web had one, "Watchlist", so Left and Right on the
  tabs had no list to switch to); an index tile's depth sentence, "Indices have no market depth", with its open, high,
  low and close; the no-depth sentence; a CRYPTO symbol; the default list on a 2.0.3.8 server; and a long list
  scrolled down and back.
- **After the close** (3 Dec, 21:50 to 21:57 IST; the 2 Dec pass was missed). On the release-signed 7a2e2c8 build,
  the same app code as 661f997, installed after an uninstall and signed in with a new code, as the 0.1.0 notes' "Coming
  from a CI build" says: the router had given the server's PC a new address, so the old sign-in could not reach it.
  The watchlist opened with all six tiles priced, none at `--`: RELIANCE 1,335.70, WIPRO 190.55, ITC 299.00, INFY
  1,151.80, HDFCBANK 862.00, ICICIBANK 1,643.00. The depth panel followed the focus from RELIANCE to WIPRO and then to
  ICICIBANK; each read "Market closed" with its own `Updated` time and the last values (the closing bid, such as
  RELIANCE's 13K at 1,335.70 with no asks, then Open, High, Low, Prev close, Volume and ATP), and no broker sentence.
  MCX depth was not checked: the owner's web list has no MCX symbol.

### 5.3 Chart: the landing screen

The chart is the landing screen (owner, 2026-11-30, from the TV test). It opens on every app open for a signed-in TV.

- The web layout's panes in their grid (single, two columns, two rows, one-and-two, four), each with its symbol,
  interval, chart type, studies and drawings from the web. Larger web grids (six, eight) show their first four panes and
  say so (section 6.3).
- **The top bar** (44 dp; ruling M2-R18, owner 2026-12-01: "chart setup comes from openalgo web is not required use it
  for showing other useful menus") is /trading's controls for the active pane, each a button showing what the pane
  shows now: `[NIFTY FUT 29 Dec] [15m] [Candles] [Indicators] ... [Layout] [Settings]`. The symbol opens the symbol
  search for that pane (task 9b); the interval, the chart type and Indicators open the pane menu's own panels for it,
  and Back gives the focus back to the button. The buttons follow the active pane (the one the focus was last on) as
  it changes. An option or a future shows what a trader needs first: its underlying, strike and CE or PE (or FUT),
  then a compact expiry (task 10: `NIFTY 26000 CE 2 Dec` for NIFTY02DEC2626000CE, with the year only when the expiry is
  not within the next twelve months, `NIFTY 26000 CE 2 Dec 2027`), and two contracts never look the same where they are
  named whole (the pane menu's title, which may take two lines; the top bar and the menu's Symbol row while they have
  room, which in a full row end in an ellipsis, below and in the pane menu); any other symbol ends in an ellipsis at 16
  characters. In a full row the symbol button gives up width first, its words ending in an ellipsis, and no other
  button ever does (Milestone 3, task 9b, from the owner's TV: beside `NATURALGAS 325 CE 23 Dec` the chart type read
  "Can...", although Roboto's widths said the row fit, so the TV's words are wider; until then the symbol kept its width
  and the chart type gave it up, task 9b fix round 1 and task 10); the pane menu's title names the contract whole.
  Measured in Roboto, and with words a tenth wider, the longest options (`MIDCPNIFTY 13250 PE 30 Dec`, `NIFTYNXT50 72500
  CE 30 Dec`) beside any of the library's chart types leave the interval, the chart type, Indicators, Layout and
  Settings whole on the screen. The interval is the short code the web shows (`15m`), the menu names it in words. While
  the chart loads or cannot be shown, the value buttons are dimmed and the focus passes them by (so are the chart
  tools); Layout and Settings work all the time, as the bottom row's Watchlist does. Its hint: "OK: change ·
  Left/Right: move · Down: chart"; on Layout and Settings "OK: open · Left/Right: move · Down: chart" (Claude's call,
  Milestone 3 plan; task 5). Down from any of them goes to the active pane, the one the bar acts on, or first to the
  Reload or Sync now of the line under the bar while one shows, when the hint says "Down: reload" or "Down: sync now"
  (0.1.1, Remote, below). Settings opens as every screen over the chart does (Milestone 3, task 8, from task 5's
  review): a quick double press opens one, and Back from it with no change gives Settings the focus. Milestone 3 leaves the
  top bar as it is: its 20 sp pills, chart controls only (the symbol, the interval, the chart type, Indicators,
  Layout, Settings); Watchlist and Option chain are on the chart's bottom row (ruling M3-R1, below).
- **Watchlist and Option chain** (owner, 2026-12-01, ruling M3-R1: "Bottom row, left", which replaces the Milestone 3
  plan's dense 16 sp top bar): the two buttons sit at the left end of the chart's bottom row, before Zoom in, Zoom out,
  Reset view and Grid lines, pills like the chart tools'. The top bar does not shrink anywhere: it keeps its 20 sp
  pills and stays the active pane's chart controls. On Watchlist and Option chain the hint line reads "OK: open ·
  Left/Right: move · Up: back to the chart"; the tools say "OK: apply · Left/Right: move · Up: back to the chart"
  (task 5: Left and Right move along the row, so every hint in it says so; task 8: only while another button of the
  row can take the focus, which while the chart loads, with the tools dimmed, is the other open button). Down from a
  bottom-row pane enters the row at Watchlist, its first and most used button (task 5; section 5.0, "the most used
  first"). Option chain (task 8) opens `/optionchain?exchange=<EX>&symbol=<SYM>` for the active pane's instrument
  (each part encoded; `/optionchain` before the chart is ready), once on a quick double press. Back from the
  watchlist or the option chain with no pick returns the focus to its own button (how: "Back to the chart", below). Measured in Roboto, the fullest row
  (Watchlist, Option chain, Zoom in, Zoom out, Reset view, Grid lines: Off, with their padding, ring, the focus grow
  and the gaps) fits in 864 dp. The TV check confirms the bottom row's words read from 3 m (Milestone 3, task 9).
- **Chart sync's line** (task 9a): chart sync is no longer said in the top bar. Only when it applies, one line across
  the chart's top edge, under the top bar, in the pane notice's place, says: an empty web setup, "Open the chart on
  OpenAlgo web once to bring its setup here"; a setup the TV could not fetch (still waiting, or a copy from earlier) or
  one that changed on the web ("Chart setup changed on OpenAlgo web. Select Sync now to see it.", when the web's setup
  is newer than the one the TV's own changes were made over, task 10), its sentence with a `Sync now` button; no Charts on this device or an app too old, its
  sentence alone. "Could not fetch" means a read in this run gave no answer: while an app open's first read is still out
  nothing has failed and nothing is said, on a TV that synced before and on one that never has (task 9a fix rounds 1 and
  2). A web layout larger than the grid cap says on the same line how much of it shows: "Showing 4 of the 8 charts in
  your OpenAlgo web layout" (while the web layout, not one the TV picked, is on screen). Its Sync now is a pill like the
  top bar's buttons, so it reads as a button at rest (task 9b). It never stacks with a pane's notice: the notice wins. Like the notice, it lies over the chart rather than in the layout, so the chart never changes
  size as either comes or goes, and the pane overlays start under it so Down from Sync now reaches the pane (task 9a fix
  round 1): the active pane, which Sync now names as its native Down, and Down from the top bar stops on Sync now first
  (0.1.1, Remote, below); and like the notice it shows only over a chart that is ready, never over the loading cover or a chart that
  cannot be shown (fix round 2). Settings has the same status with Sync now (section 5.5, task 10).
- **The Layout picker** (owner, 2026-11-30): a Layout item in the top bar offers `web` (the web layout, the default),
  `1x1`, `2 side by side` (1 row, 2 columns), `2 stacked` (2 rows, 1 column), `1 + 2` (one large pane left, two stacked
  right) and `2x2`, never more than the grid cap (section 6.3). A picked layout is a TV change, and the TV keeps it
  across app opens until Sync now (ruling M2-R13, 2026-12-01, which replaces the owner's first "Until the app reopens";
  section 5.3.1). **A layout pick changes only the arrangement** (task 11b, from the owner's TV, 2026-12-01: Web layout
  used to drop the TV's CRUDEOIL as Sync now does): the panes the TV has keep their symbol, interval, chart type and
  studies; the panes a smaller layout hides are kept, off screen, in the TV's desk, and a larger layout brings them back
  first, the latest hidden first, as they were (so 2 x 2, 1 x 1, 2 x 2 shows the same four panes, after an app open
  too). Only Sync now replaces the TV's chart choices with the web's setup. Cells beyond the panes the TV has are filled
  in order with the web layout's remaining panes, then `NSE_INDEX:NIFTY`, `NSE_INDEX:BANKNIFTY`, then
  the MCX CRUDEOIL front-month future (the nearest expiry on or after today, found with a symbol search when the layout
  is picked; `BSE_INDEX:SENSEX` if the search fails), each on the web's first pane's interval with no studies
  (Claude's call). Also Claude's calls (task 7): a layout is picked once the chart is ready (before that the menu only
  closes) and counts as a TV change once the chart has laid it out; the panes a layout keeps stay as they are, and a
  smaller layout keeps the active pane; a filled cell never repeats what a kept pane shows, and `BSE_INDEX:SENSEX`
  follows the front month when one more instrument is needed; a cell the TV filled links with no other pane, so its
  symbol and interval never move the web's linked panes, and nor does a pane brought back (task 11b); a return to the
  app never puts a layout back by itself (task 10 removed Task 7's long-return reset). **Web layout** is the web's
  arrangement (its slots, sizes and spans, within the cap) with the TV's chart choices in it (task 11b): its slots take
  the TV's panes in reading order, then the ones kept off screen; a slot left over takes a web pane the TV does not
  show; the TV's panes it has no room for are kept off screen. The chart is built again from that, as the TV's desk with
  the layout `web`, still the TV's change over the same web setup. Before it rearranges, the TV asks the page for its
  grid as it is now (a snapshot at once, waited for up to 1 s), so a change made a moment before is kept.
- **Studies** (owner, 2026-11-30): built-in indicators (all 113 of openalgo-charts) and the trader's OpenScript studies
  are added and removed on the TV, from the pane menu. Custom JavaScript indicators stay off on devices.
- **Each pane's read-outs at its cell's size** (Milestone 3, task 9c, from the owner's TV on 2 December 2026: in the
  owner's 2 x 2 MCX desk, cells about 430 x 230 CSS px, GOLD's RSI 14 pane was about 12 px of plot, its legend over its
  band labels, and every info line ended in a cut close, "C 8"). **Rule: in every cell the price pane keeps at least half
  the chart's height and each study's own pane at least its least plot, the height at which its legend, its level
  labels and its scale's labels do not overlap; when the cell cannot give every study pane that, the study panes
  farthest from the price pane fold to one line (the study's name and value), and when even those lines would take the
  price pane under half, the cell shows the price pane alone, until a larger cell opens them again.** The least plot is
  64 CSS px, two of the price axis's label slots (openalgo-charts plans a scale label every 32 px of plot), which holds
  the legend's row (a 6 px inset and an 18 px row) with a label slot under it; a study with levels on a declared range
  asks more, worked out from where the chart draws them. openalgo-charts 2.7.5 draws each level as a line with an 18 px
  tag on the axis and, when titled, an 18 px label at the plot's left, both centred on the line and moved out of no
  other's way, and draws the legend's row over them; on RSI's declared 0..100 (no margins) the 70 line is 0.3 of the
  plot down, so its OB label clears the 24 px legend row only from 110 px of plot ((24 + 9) / 0.3) and its 70, 50 and 30
  tags are 18 px apart from 90 px (Stochastic's OB at 80 asks 165 px). A level so near its range's edge that more than
  172 px (a third of a 1 x 1's 516 px chart) would be needed is drawn as the web draws it, and a level on a scale that
  follows the data moves with it, so it asks nothing. In a 2 x 2 cell (a 206 px chart) a study pane beside a price pane
  of half can have at most 81 px of plot, so the owner's GOLD RSI 14 is its one-line strip there ("RSI 14 close 70 30"
  and its value), and opens at 110 px or more in a 1 x 1. Where the web's pane weights already meet the rule (a 1 x 1
  at 960 x 540 with a study tall enough, as a rule) they stand as the web saved them; where they do not, a short study
  pane is raised to its least plot and the price pane gives up what it has over half. openalgo-charts 2.7.5 sizes panes by weight alone, with no least height, so this is the page's own act
  (`src/dom/chart/paneFit.ts`): no undo step, and the TV's kept desk (its snapshot) carries the web's weights and folds,
  so a cell's size never reaches the TV's desk, and nothing reaches OpenAlgo web (section 7). **The info line** (the
  widget's status line under each chart: `EXCHANGE:SYMBOL`, the interval, O, H, L, C, the bar's change, volume, the
  bar's time, the market status, the time zone) never cuts a number or a word: when it has too little room it leaves
  out whole items from its least useful end, in this order: its message, the time zone, the bar's time, open interest,
  volume, the market status, O, then H and L, then the exchange (the symbol stays), and only past all of those the
  change; the symbol, the interval and C are never left out. The library's line is one clipped row with no compact
  form, width hook or field priority (its switches take O, H, L and C off together), so the page marks what goes and
  hides it (`src/dom/chart/statusFit.ts`). Measured in Roboto with words a tenth wider, the owner's four futures at their
  widest Indian-grouped prices (SILVER 1,55,899.00, GOLD 1,25,995.00) and `NATURALGAS23DEC26330CE` keep the symbol, the
  interval, C and the change at 2 x 2, and a 1 x 1 keeps all of O, H, L and C. The TV check reads GOLD's RSI pane and
  the four info lines from 3 m.
- **Symbol search** (task 9b; typed only since task 11a, ruling M2-R21): the top bar's symbol and the pane menu's
  Symbol open it for that pane (`/search?pane=<id>`, the id encoded; the route uses it as expo-router decodes it,
  once). A quick double press opens one search (task 10). Top to bottom: the field (the first focus), the rows found.
  Typing searches 400 ms after the last key and lists at most 50 rows as `symbol · exchange · name`; a search that
  fails is its sentence with Retry; one that finds nothing says "No symbols match <words>". A search never picks for
  the trader: one symbol named exactly is a row to select like any other. Select on a row goes back to the chart,
  which puts the symbol in that pane (the active pane if that one is gone); the grid stays as it was, and the focus
  goes to that pane, in the grid (ruling M2-R22, task 11b: the owner sets up a 2 x 2 with the remote and stays in the
  grid; until then a pick opened the pane full screen). Once the page shows it, it is the TV's change (the symbol the
  pane shows already only gives the pane the focus, and is no change, task 10). Back from the search with no pick
  gives the focus back to the top bar's symbol, or to the pane whose menu opened it. After Retry (or an answer that
  takes away what had the focus) the focus goes to the first row found, or to the field when nothing is found (task
  10). Hints: in the field "OK: type · Down: results" while there are rows and "OK: type · Back: return to
  chart" while there are none, while the TV keyboard is up over the field "Done: search · Back: hide the keyboard
  then return to chart" (task 9a: the field takes the first focus with the keyboard down, OK raises it, Back hides it
  and leaves the focus in the field, and the next Back returns to the chart; the field's own hint comes back at the
  next D-pad key or OK, the one-key limitation of 5.0 item 2, task 9a fix round 1), in the list "OK: open chart ·
  Back: return to chart", on Retry
  "OK: try again · Back: return to chart". The remote's search and microphone keys open the TV's own Assistant, not the app's search (section
  5.6). **The watchlist in the search** (Claude's call, Milestone 3 plan): before anything is typed, the search lists
  the shown watchlist's first 50 symbols under "From your watchlist: <name>", and the field's hint is "OK: type ·
  Down: your watchlist". With the shown list empty there is no heading, and the hint stays "OK: type · Back:
  return to chart".
- **What the page refuses** (task 9b): a change the page cannot make (an interval it lacks, a study it refuses, a
  setting out of range, a symbol it cannot load as asked) is one line over the chart's bottom edge for 4 s, "Could not
  change the interval" (the symbol, the chart type, the indicators, the <study> settings), never focusable; nothing
  fails silently.
- Remote:
  - D-pad moves focus between panes. Up from a top-row pane, or the Menu key, reaches the top bar; Back or Down from any
    top bar button returns to the active pane (0.1.1, from the owner's TV on 3 Dec 2026: Down went to the pane under
    the button and made it active, so the next top bar action acted on that pane). Each top bar button names the
    active pane's overlay as its native Down (`nextFocusDown`), as the chart tools name it as their Up, and the screen
    asks that overlay for the focus as it is (task 9b's ask: `requestTVFocus` at once and every 100 ms until it reports
    the focus, up to 1.5 s), never making the overlays again. The top bar's hint "Down: chart" stays true.
  - The line under the top bar (0.1.1, from the review of the fix above): while the active pane's notice or the sync
    line shows a button (Reload, Sync now), every top bar button names that button as its native Down instead, and the
    screen asks it for the focus the same way, so Down from the top bar stops on it first and the top bar's hint says
    "Down: reload" or "Down: sync now". Going straight to the pane would leave the notice's Reload out of the remote's
    reach for a pane that is not in the top row under it: Up from the pane under Reload makes that pane active, and the
    notice is the active pane's. Reload and Sync now name the active pane's overlay as their native Down, so Down from
    them goes to the active pane (their hint "Down: chart"), never the pane under the button. The screen asks for the
    focus only on Down from a top bar button: the line's button shares the top bar's mode, and a Down from the top bar
    whose focus report arrived first would look like a Down from the line, so from the line the focus engine moves
    alone. A line without a button (an empty web setup, how many panes show) is passed by. Sync now is also in the pane
    menu and in Settings.
  - Select on a pane **enters the pane**:
    - Left and Right scroll the time axis.
    - Up and Down zoom.
    - Select (or Menu) opens **the pane menu** (rulings M2-R14, M2-R16, M2-R18), a side panel the focus stays in,
      with seven items: Symbol (the symbol search, which lists the shown watchlist's first 50 symbols before
      anything is typed); a row's label is never cut, and its value (the pane's symbol, interval, chart type) gives
      way on one line, its words ending in an ellipsis (task 9b, from the owner's TV: "Sym..." beside `NATURALGAS 325 CE
      23 Dec` on two lines); Interval (the web's favourites first,
      then the server's list, in plain words: "15 minutes"); Chart type (every chart type the widget offers, by
      name: 17 in openalgo-charts 2.7.5 with the indicator and transform tiers); Indicators (Add indicator: a group,
      then a study, the built-ins and the trader's OpenScript studies, never a custom JavaScript indicator; at its top
      a "Type to find" field, its first focus (task 11b, ruling M2-R23: Trend lists about 41 studies, Momentum about
      30; task 11c: the field's box takes that focus, with no keyboard, and OK in it opens the TV keyboard, since
      Android TV gives a panel's first focus only to a View, never to a text field; at rest a thin edge in the outline
      token, which reads at 3 m and is 3:1 against the focus ring; while the box or its keyboard has the focus, the
      standard focus ring and the grow of every control (task 6b); the keyboard's Done closes the keyboard, and
      Android gives the focus to the top bar for a moment, which the screen ignores while the menu is open, until the
      box, made again as the preferred view, takes it back):
      typed with the TV keyboard, it finds studies by name in every group, whatever the case, in the groups'
      place, Down goes into them and OK adds one, words that find nothing say "No indicators match <words>", and Back
      closes the keyboard, then the panel; its hint "OK: type · Down: results" (with nothing typed "OK: type · Down:
      groups", with nothing found "OK: type · Back: go back": nothing types until OK, task 6b; while the TV keyboard is
      up, "Back: hide the keyboard then go back", since Down then moves among its keys; OK holds the box's ring and
      grow while the focus passes from the box to the keyboard, final review; Back hides the keyboard and leaves the
      focus in the field, and the box's hint comes back at the next D-pad key or OK, the one-key limitation of 5.0
      item 2, or as the app hears the keyboard go on a TV that says so, which the owner's does not, task 9a and its
      fix round 1); in any of the menu's lists Page Up and Page Down, the channel keys where
      the remote has them, move the focus seven rows; Remove
      indicator: the pane's studies; Indicator settings: a study, then its settings as native rows built from its
      input descriptor, a number stepped with Left and Right by its step within its bounds, a switch turned with OK,
      a choice cycled with Left and Right, a colour picked from Blue, Red, Green, Orange, Purple, Teal, Grey, Black and
      White, then Apply or Back; task 9b: each row looks like its control, a number and a choice between Left and
      Right arrows drawn as shapes (one dimmed at a bound), a switch as a track and knob beside On or Off, a colour as
      its swatch (task 10: with an outline in the muted foreground, 2 dp, so Black and White read at 3 m in both
      themes); OK on a number or a choice applies only when something changed, and its hint offers "OK: apply" only
      then ("Left/Right: change · Back: go back" before); a setting its study turns off for now (`activeWhen`) is
      dimmed and inert (its words dimmed, never its focus ring, task 10), its hint "Off with these settings · Back: go
      back", and a switch turned
      in the menu enables what it governs before Apply; the lists inset their rows so the focus grow is never cut;
      Apply and Back are one focus guide across the panel, inset as the rows are and entered at Apply, so Left and
      Right on a row only change its value and Down from the last row reaches Apply, never Back; once something
      changed, every hint on the panel says "Back: cancel changes" (Back on the button: "OK: cancel changes"; M2
      final review); a descriptor the TV cannot read in part, such as an OpenScript input with no label, leaves that setting out and
      never stops the pane); Full screen or Exit full screen (not in a grid of one); Reset view; Sync now (not where
      chart sync is off, for a device without Charts, or for an app too old for the web's setup: nothing there to
      bring, task 10 fix round 1). Back
      closes a panel, then the menu, and the focus is back inside the pane. A change of symbol, interval, chart type,
      studies or a study's settings is the TV's change (`markTvChange`) once the page shows it; Reset view and Full
      screen are not. The page applies a study's settings with the library's own `setSettings`, after checking each
      key and value against the study's descriptor (`studySettings`).
    - Back leaves the pane.
  - Back in the grid restores a maximized pane; otherwise it leaves the app, as Milestone 1's Home did. It never signs out.
  - Media play/pause, where the remote has it, toggles full screen for the focused pane.
- **The chart tools** (owner, 2026-12-01, ruling M2-R17): one row under the chart, inside the safe area: `Zoom in`,
  `Zoom out`, `Reset view`, `Grid lines: On` / `Grid lines: Off` (the label says what the chart shows; with no TV choice,
  plain `Grid lines` until the page is ready, so it never names a state the panes do not show). From Milestone 3
  the row starts with `Watchlist` and `Option chain` (ruling M3-R1, above). Zoom in, Zoom out and Reset view act on
  the active pane; Reset view is the pane's first view, the web's (the latest 120 bars with a 4-bar pad, the
  price scale on auto). Grid lines switches every pane's lines at once; the choice is kept on the TV for the signed-in
  profile (ruling M2-R12), and every page is built with it before its first paint. Without a choice each of the web's
  panes keeps the web's lines, and the label says the web's setting as the page found it (On when any of its panes
  shows lines); every pane the TV makes then (a layout's new cell, one brought back, then filled, picked or changed)
  draws that setting too, and as the page is built a pane that disagrees with it (one with no lines beside panes with
  some, as in a desk 0.1.0 kept after its Layout added panes with the library's lines) takes it, while a pane that
  agrees keeps its own (the web's horizontal lines only, say), so the label and every pane agree (0.1.1, from the
  owner's TV on 3 Dec 2026: the label said Off while the three panes Layout 2 x 2 made drew the library's lines). Down from a bottom-row pane reaches the row's first button (Zoom in until Milestone 3, Watchlist
  since its task 5), Left and Right move along the row, and Up or Back returns to the pane. The arrows inside a pane
  stay as shortcuts. Up is the focus engine's own: each tool names the overlay of the pane the focus came from as its
  native Up (`nextFocusUp`), and the row traps Down, Left and Right only. The tools and the top bar's items are pills
  with the theme's soft fill and edge, so they read as buttons before they have the focus (Task 8 fix round 1, from
  the owner's TV).
- **The hint line** under the tools (ruling M2-R16), true for where the focus is (task 9a): in the grid of one row "OK:
  open chart · Down: watchlist and tools · Up: top bar" (Milestone 3, task 8: Down lands on Watchlist; it said "Down:
  chart tools"; a top-row pane of two rows says "Down: move", a bottom-row pane "Up: move"); on the loading cover "The
  chart is loading · Up: top bar"; on a pane notice's Reload "OK: reload · Up: top bar · Down: chart"; on a page that
  cannot be shown "OK: reload · Up: top bar" (from its top bar, Back returns to Reload); inside a pane "OK: menu ·
  Left/Right: scroll · Up/Down: zoom · Back: grid" (Milestone 3, task 8, from the owner's TV on 2026-12-02: the only
  hint not in the app's own form, and the only one saying "Select"; in 1 x 1 too, where Back leaves the pane for the
  grid's one pane); a full-screen pane (maximized in a grid of more than one; a grid of one has no full screen) names
  what Back does there (Milestone 3, task 9d, from the owner's TV on 2026-12-02: inside it the hint said "Back: grid",
  but Back leaves the pane and it stays full screen, and its own hint did not name Back): inside it "OK: menu ·
  Left/Right: scroll · Up/Down: zoom · Back: done", and on it "OK: open chart · Down: watchlist and tools · Up: top
  bar · Back: all panes", since Back there restores the grid; on the tools
  "OK: apply · Left/Right: move · Up: back to the chart"; on Watchlist and Option chain "OK: open · Left/Right: move ·
  Up: back to the chart" (ruling M3-R1, Milestone 3 task 5); in the pane menu what OK, Left/Right and Back do there. A
  pane the remote is inside has a thicker ring in an accent blue, so entering it shows. The line follows the focus as
  the TV reports it, never an ask: from the moment a screen the chart opened covers it until a view of the chart reports
  the focus again, it names no place, one blank caption line of the same height (Milestone 3, task 9b, from the owner's
  TV: back from the watchlist it named Watchlist with no view focused).
- **Back to the chart** (Milestone 3, task 9b, from the owner's TV, build 08ffe70: every return to the chart, from the
  watchlist, the option chain, the search and Settings, and a search pick from the pane menu, left no view focused, so
  the remote's first key went to Android's default, the top bar's symbol; and a leg pick left the focus on Option
  chain, not the pane). The place the focus goes back to (the button the screen was opened from, the pane a pick went
  into, the pane whose menu opened the search, Reload over a page that cannot be shown) is asked for the focus as it
  is, never made again: `requestTVFocus` on its view, at once and again every 100 ms until it reports the focus, for
  up to 1.5 s (`focusAsk.ts`). The reason is Android TV's: a pushed screen takes the chart's views out of the window,
  and on Back the navigation state changes before the native stack puts them back; a view made preferred in between
  took a focus Android cleared as it put the chart back, and Android then restored the view it had saved when the
  chart was covered, which the remake had taken away (or, after a leg pick, the Option chain button). A remote key
  after the place had the focus, Back, or any other ask on the chart ends the ask. With no focus at the place by 1.5 s
  and no view of the chart focused, the active pane's overlay is asked (Reload over a page that cannot be shown), so
  the window is never left with no view focused.
- Changes made on the TV stay on the TV across app opens until Sync now (rulings M2-R12, M2-R13, task 11b; section
  5.3.1). The phone differs: its changes last until the app is opened again.
- **Where a picked symbol opens** (Claude's call; ruling M2-R22, task 11c; ruling M3-R2, Claude's, Milestone 3 tasks 5
  and 8): there
  is one chart surface, the layout. Select on a watchlist row or an option leg puts that symbol into the **active
  pane** (the pane last focused; the first pane before any focus) and switches to Chart. In a layout of more than one
  pane the grid stays as it was and the focus goes to that pane, in the grid, as a symbol search pick does since task
  11b (the owner sets up a 2 x 2 with the remote and stays in the grid; this line said the pick maximized the pane
  until task 11c). Ruling M3-R2 is Claude's, not the owner's: it follows the owner's complaint behind ruling M2-R22
  (2026-12-01, that a pick maximized the pane, when the owner sets up a 2 x 2 with the remote and stays in the grid),
  and applies it to watchlist rows and option legs: they keep the grid, as a search pick does; the pick is the TV's
  change once the page shows it. In a 1 x 1 layout that one pane shows it, as before. One WebView, so a 2 GB device never holds two chart pages.

### 5.3.1 A TV left on all day, and the TV's own changes (Claude's call; owner 2026-12-01)

- While the chart is in front and the app is active, the app keeps the screen awake (`expo-keep-awake`, tag
  `openalgo-tv-chart`), so the TV's screensaver never starts over live prices (the owner saw it cover the chart).
  Settings, the search over the chart, the app in the background, and sign-in let the screensaver run, and so does a
  chart that cannot be shown ("The chart didn't load.", a second lost renderer: M2 final review), so a TV left on
  overnight over it still sleeps. Keep-awake needs no setting. Milestone 3 adds Watchlist and Option chain to the
  screens that keep it. Each screen has its own tag (Claude's call, Milestone 3 plan): `openalgo-tv-chart`
  (unchanged), `openalgo-tv-watchlist` and `openalgo-tv-option-chain`. The option chain releases its tag while its
  chain cannot be shown (a failed read, an underlying with no expiries, an expiry with no strikes: Milestone 3, task 8),
  as the chart does; while it loads it keeps it, as the chart's loading cover does.
- **The TV keeps its changes** (owner, 2026-12-01: "Keep on the TV"; rulings M2-R12, M2-R13). What the trader changes on
  the TV (a symbol, an interval, a chart type, a study and its settings, a layout and the panes it filled) is kept on
  the TV for the signed-in profile, as its **desk**: the grid's workspace as the page last sent it (2 s after each change,
  at most 1,000,000 characters; a larger one keeps the last desk), the layout picked, and the web setup the changes
  were made over (its revision). It holds chart setup only: no token, no server address. Nothing is written to OpenAlgo.
  - Every app open (a cold start, or a return after two minutes or more) builds the chart from the desk when there is
    one; chart sync still reads the web. When the web's setup is newer than the one the desk was made over, the line
    under the top bar says "Chart setup changed on OpenAlgo web. Select Sync now to see it." with Sync now; when it is
    the same, nothing is said.
  - A page the OS killed (a lost renderer) is built again at once with the TV's changes, at most once a minute; a
    second loss within the minute says "The chart was closed to free memory." with Reload.
  - **Sync now** (the line under the top bar, the pane menu and Settings) lets the desk and the layout picked go, the
    panes kept off screen with them, loads the web's setup and builds the chart over it; the web's revision becomes the
    new base. It is the only thing that replaces the TV's chart choices. **Web layout** in the Layout menu keeps the
    desk (task 11b): it puts the web's arrangement back with the TV's panes in it (section 5.3), and its layout is
    `web` again.
  - Sync now never trades the TV's chart for the fallback one (task 10 fix round 1). The desk goes only for the web's
    charts: when chart sync applies the web's setup (the page built for it never reads the old desk), or, with nothing
    new to apply, when the web setup the TV has shows charts. Where there is none to build from (OpenAlgo still not
    reached with no copy on the TV, nothing saved on the web yet, an app too old for what the web sent, chart sync gone
    from the server), the desk and the chart stay as they are, and the changes made while it ran are kept. A chart Sync
    now leaves as it is keeps the TV's later changes as before. Sync now waits at most an open's wait plus the longest
    read (63 s); a chart sync that cannot send then goes on by itself.
  - The end of a sign-in deletes the desk and chart sync's copy: Settings' sign-out, a sign-in the server ended, and a
    cold start with no stored tokens (M2 final review). The desk goes after any save already asked for, and nothing
    keeps it again on that sign-in (the chart, still on screen for a moment, sends its snapshot 2 s after a change). A
    desk or a chart sync copy made under another sign-in (another account, or another server on the same profile) is
    deleted when read, so no account sees another's charts.
  - There is no timed sync: a timer would replace the trader's TV changes without warning.
- "App open" keeps the phone's meaning: a cold start, or a return after more than two minutes away (for example the
  Home button, or another app).

### 5.4 Option chain

The phone's option chain at TV size: an underlying picker (watchlist symbols and search), an expiry row, and strikes
around the ATM with call and put LTP, change, OI, IV and Greeks. Select on a leg opens its chart. It uses
`/api/v1/expiry`, `/api/v1/search` and `/api/v1/optionchain` with `with_greeks`, all `read:market` (the web's panel uses
session-only scalping routes a device cannot call). It is reached from the **Option chain** button on the chart's
bottom row (ruling M3-R1, section 5.3).

**At TV size** (each Claude's call, Milestone 3 plan):

- **Layout.** Top to bottom, inside 864 x 486 dp: a header row (44 dp) with `Underlying: NIFTY`, the live spot, and the
  view pill (`View: Prices` or `View: Greeks`); the expiry row (36 dp of dense pills), nearest first, using the phone's
  `expiryChip`; the column head (`type.caption`); the ladder; the footer with `footerLine`; the hint line; 8 dp between
  them. The header is bounded (task 8b): `Underlying: <name>` gives up width, its words ending in an ellipsis, so the
  longest underlying `chainTargetOf` accepts (40 characters) never pushes the spot, its change or the view pill off
  the 864 dp; the layout test measures the fullest header in Roboto, and `Underlying: NIFTYNXT50` still reads whole
  beside the fullest spot. The ladder asks for 3 strikes either side (`strike_count` 3, contributor, 2026-12-10: the 7 strikes
  its rows hold; ATM centred) plus the spot row, with 7 rows on screen
  (`LADDER_ROW_H` 38 dp, 4 dp between rows) and windowed like the tiles. Each row has a call half and a put half, each
  focusable, with 8 dp side padding and 4 dp top and bottom inside its ring, around a 96 dp strike column. Rows are
  keyed by `strikeId`.
- **Columns.** Prices: `OI · IV · Change · LTP | Strike | LTP · Change · IV · OI`. Greeks: `Vega · Theta · Gamma ·
  Delta | Strike | Delta · Gamma · Theta · Vega`. Each half's columns, outer to inner, are 68, 68, 94 and 94 dp with
  6 dp between them. Values are `type.body` (20 sp).
- **Shading** (task 8b; the 3 m bar of 5.0). The in-the-money halves (calls below the spot, puts above it) are drawn
  on the `ladder` token's warm tint, at least 1.25:1 against the card the others sit on in light and dark (the
  palette's `muted` was 1.09:1 on white). A leg's change is green or red in the ladder's own shades, and every 20 sp
  number is at least 4.5:1 on both fills (the phone's light trade green is 3.22:1 on white, so the light ladder uses
  darker shades of the same green and red). The ATM strike is marked in blue with white bold words: the focus ring
  (`primary`) reads against it at 3:1 or more, and the mark is never the focus ring's colour.
- **Live data.** While the feed is live, legs on mounted rows hold WS mode 1 for a live LTP, and the change follows it.
  While it is not live, the legs show the chain poll's values and register no polling consumers of their own. OI, IV
  and Greeks are the server's, from the chain poll. The poll runs every 30,000 ms while the feed is live, and every
  5,000 home or 10,000 tunnel ms while polling. While the options exchange is closed, the chain is read once when the
  screen opens or the expiry changes, and not polled. There is no Black-76 repricing on the TV, because the web's
  engine is not in the phone's git.
- **The spot.** The header's spot is live (mode 2 on the underlying). The ladder's spot row and its ATM and
  in-the-money shading follow the latest chain read, so a tick never re-renders a strike row. The two can differ by up
  to one poll; this is deliberate.
- **Focus after a refresh.** The focus is kept as a strike and a side. After each chain read the window is recomputed
  from that strike's new place. If the strike is gone, the nearest strike's same side takes the focus. A new chain
  (the first, another expiry or underlying, Try again) gives the focus to its ATM call, its row in the middle; a
  problem gives it to its one button (task 8). The ATM leg is its call, or its put when the strike lists no call, for
  a new chain and for OK on the expiry shown alike (task 8b). A new chain's ATM leg takes the focus only while the
  remote has not moved since the chain was asked for: once a D-pad key moves the focus anywhere on the screen (Down
  to the expiries and Right twice while the first read is out, say), the chain that lands keeps the focus where the
  remote put it, and Down from the expiries then lands on the ATM leg. OK is not a move (task 8b). The spot's row
  next to the focused leg is shown with it, so Up or Down
  at the window's edge always reaches the strike past it (task 8: only the rows shown and one either side are
  mounted, and the spot's row is not focusable).
- **The ladder and the remote** (task 8, fix round 1). Left on a call and Right on a put stay on the ladder (Android's
  focus search would otherwise leave for Underlying or the view pill in the header), so the leg hint's "Left/Right:
  call or put" is true; Up and Down leave it. Down from the expiries lands on the focused leg, or on the nearest
  strike's same side when a refresh dropped its strike; when that side lists no contract, on the leg Android finds
  nearest. The Menu key gives the shown expiry's pill the focus from anywhere on the screen (Underlying while no pill
  shows; nothing while the picker is open), as Menu reaches the top bar on the chart (ruling M3-R3, Claude's, task 9b,
  from the owner's TV: 11 presses of Up from the ATM leg to the expiries of a 20-strike chain).
- **Where it opens.** On the active pane's underlying (`chainTargetOf`, which accepts only underlyings matching the
  phone's `/^[A-Z0-9&-]{1,40}$/`), else NIFTY on NFO. The first focus is the ATM call (its put when the strike lists
  no call), unless the remote moved first.
- **The underlying picker.** Not a menu: a side panel with a search field over a windowed list, like the search's rows,
  of at most 50 rows: the index underlyings (`INDEX_OPTION_UNDERLYINGS`: NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY,
  NIFTYNXT50, SENSEX, BANKEX, SENSEX50), then the shown watchlist's underlyings. Typing searches as the symbol search
  does. In both, the keyboard's Done searches the words again at once when their last answer failed or they have no
  answer yet, as the symbol search did before task 8; a fresh answer is not asked for again (task 8b). A search that finds nothing says "No underlyings match <words>"; one that fails says the search's sentence with
  Retry. Back closes the picker.
  Task 8: the panel (360 dp at the screen's right) keeps the focus while it is open; its field (`Search for an
  underlying`) has the first focus. Its rows read `NIFTY · NFO`, `SENSEX · BFO`, `CRUDEOIL · MCX`, under the headings
  `Indices` and `From your watchlist`, each underlying once (a watchlist's NIFTY option is the NIFTY above; a symbol
  with no options, such as `CRYPTO:BTCUSD`, is left out). A search lists the chains its rows open, each once.
  Picking the underlying already shown reads its chain again, as Try again does. Back closes the picker and gives
  Underlying the focus. While it is open nothing behind it takes the focus: a chain that lands then (the first read,
  or expiries found again for an underlying that had none) gives its ATM call no focus (fix round 1).
- **No expiries.** "No option expiries for <underlying>." with one button, `Change underlying`, which opens the picker.
- **Other problems** (task 8). A failed read, or an expiry with no strikes ("No strikes for NIFTY 02 Dec."), is its
  sentence with `Try again`. While the first reads are out the header, empty pills and empty rows show, never a
  spinner. A refresh that fails keeps the rows, and the footer says "Couldn't refresh at 10:42:13. Retrying."
- **Hints** (task 8), each true for where the focus is: on a leg "OK: open chart · Up/Down: strikes · Left/Right: call
  or put · Back: return to chart"; on an expiry "OK: show this expiry · Left/Right: move · Down: strikes · Back:
  return to chart"; on Underlying "OK: change underlying · Left/Right: move · Down: expiries · Back: return to chart";
  on the view "OK: show Greeks" (or "show prices") with the same moves. Down is named only for what it reaches now
  (task 8b): "Down: expiries" while the expiries' pills show, "Down: strikes" while the ladder shows a leg; else the
  problem's button below ("Down: try again", "Down: change underlying"); else, while the reads are out, no Down. In
  the picker's field, a framed box where nothing types until OK, "OK: type · Down: underlyings · Back: close" (with no
  row, "OK: type · Back: close"), and while the TV keyboard is up "Done: search · Back: hide the keyboard then close"
  (final review; Back hides it and leaves the focus in the field, the next Back closes the picker, and the box's hint
  comes back at the next D-pad key or OK, the one-key limitation of 5.0 item 2, task 9a and its fix round 1); on a
  row "OK: show its option chain · Back: close", on Retry "OK: try again · Back: close"; on Try again
  and Change underlying, what OK does there and "Back: return to chart". Left and Right at either end of the expiry
  row stay on it, as at either end of the watchlist's tabs: Android's search would leave by the whole screen (final
  review).
- **The reads at the screen's pace** (task 8, from task 7's review). A chain read that is out when the poll's rate
  changes still shows; reads of an expiry or an underlying no longer shown, and every read when the screen goes, are
  aborted; a refresh that keeps failing logs its first failure and its recovery; the poll registered again (the screen
  shown again, the market's open) reads at once when its last read is older than its interval. A re-read of the
  expiries that lists none never replaces a list that has expiries, even after the shown expiry's cut-off (task 8b);
  one that drops the expiry shown replaces the list once that expiry's cut-off has passed (the server's day change),
  once its chain has failed 3 reads in a row (final review: a chain that no longer reads is not polled for days), or
  when the trader pressed Try again. Until then the list stays on screen and is read again 30 s later. A live tick
  renders the half that holds its quote, never the screen or another row (task 8b, for the 32-bit TV), and in the
  Greeks view, whose cells show no LTP, not even its cells; the legs and the header's spot tick under one ticker for
  the screen, one commit per 250 ms window, as the watchlist's tiles do; each focus guide is sent its destination only
  when it changes. A new chain's ATM leg, and a problem's button, take the focus only while the remote has not moved
  since the chain was asked for; a key after which the focus did not change (Up on Underlying) is no move (final
  review).

**Checked on the owner's TV (2 Dec 2026)** (Milestone 3 task 9; the TV of 6.3; builds 08ffe70, 817299f and 92d171e):

- **Market closed** (08ffe70, 07:48 to 08:03): the active pane's NATURALGAS chain opened with the ATM 325 call focused;
  Right reached the put; the ladder's edges held; the window followed the focus; Up from the ATM leg took 11 presses
  to reach the expiries (which led to ruling M3-R3); Right at the last expiry stayed; the Greeks view; the picker (its
  field first, true hints, Down to NIFTY, Back to Underlying); a leg pick kept the grid and the pane's EMA 10/20.
- **Live** (817299f, 09:02): GOLD's chain with its 7 expiry pills fitting the row, live leg LTPs ticking (3,546 to
  3,550), the spot's change in `dayText` red, Indian digit grouping, and the chain poll about every 30 s
  (`Updated 09:03:22`, then `09:03:53`). NATURALGAS's chain (92d171e) was live at two opens: `Updated 11:11:40`, then
  `Updated 11:13:43`, its 330 call 22.95 then 23.10 and the spot 329.10 then 329.40. The owner checked their own NIFTY
  chain (09:16 to 11:10): live at 11:10:06, the spot line and ATM 25,600 right.
- **Back and Menu** (92d171e, 11:10 to 11:20, the focused view read after each press): Back from the chain leaves the
  Option chain button focused; a leg pick (NATURALGAS 330 CE) opens in the NatGas pane and leaves it focused, the grid
  and the pane's EMA 10/20 kept (ruling M3-R2); the Menu key gives the shown expiry's pill (23 Dec) the focus, with
  "OK: show this expiry · Left/Right: move · Down: strikes · Back: return to chart" (ruling M3-R3). A leg's long name:
  the top bar reads "NATURALGAS 330 CE 23 ..." with Candles and Indicators whole, and the pane menu's "Symbol" is
  whole, its value one line ending in an ellipsis.
- **Not checked on the TV:** the Greeks changing with the poll (the Greeks view was seen with the market closed), and a
  line-by-line read from 3 m of a ladder row in both views.
- **After the close** (3 Dec, 21:57 to 21:59 IST, the same build as 5.2's). NIFTY's chain (08 Dec) showed the last
  values (spot 25,648.50; at the 25,650 strike, call 193.20 and put 151.00) and `Updated 21:57:04`, and read nothing
  more: 45 s later it still said `Updated 21:57:04`. Menu, Right and OK opened the 15 Dec chain, read once
  (`Updated 21:58:06`, the 25,650 call 310.10), with the ATM call focused. CRUDEOIL's chain (16 Dec, MCX open) kept
  polling: `Updated 21:59:00`, then `21:59:30`.

### 5.5 Settings

Server and its version, signed-in account, theme (dark by default; light), check for updates (GitHub releases of
`marketcalls/openalgo-tv`), sign out (revokes the device), about with licences and the AGPL source link.

**OpenAlgo version** (task 11a; the owner's TV showed "Unknown" against OpenAlgo 2.0.3.9 on 2026-12-01): as the server
names it each time Settings opens, from its public `/auth/app-info` (keyless; discovery's `openalgo_version` is
major.minor only, "2.0"), and kept on the profile when it changed. Until the server answers, the version kept at
sign-in, or "Checking…" where none was kept (a TV signed in before the sign-in read app-info); "Unknown" only when
the server names none.

Task 10 (ruling M2-R18) adds the chart's setup, only where chart sync applies:

- **Chart setup**: chart sync's status in words (the phone's sentences with "TV" for "phone", and "Select Sync now"
  where the phone says "Reopen the chart"), then "Synced at 4:42 pm" (the day too when it was not today), or, with the
  TV's own changes on the chart, "Changes made on this TV, based on OpenAlgo web's setup of 4:42 pm".
- **Sync now**: as on the chart (section 5.3.1); it reads "Syncing…" until it has run, and a press meanwhile starts
  nothing more. Not shown where chart sync is off, for a device without Charts, or for an app too old for the web's
  setup (task 10 fix round 1), as the line under the top bar offers none there.
- **Left out on this TV**: each study the chart left out, in the phone's words with "on this TV" ("rsi_div (could not
  be compiled) on NIFTY"), how many of the web layout's charts show ("Showing 4 of the 8 charts in your OpenAlgo web
  layout", over the web's layout only: a layout the TV picked shows what it shows), and "Drawings on 3 instruments
  stayed on OpenAlgo web." Only when there is something to say.

Every control is a pill with the large ring, and one hint line says what the keys do where the focus is (design 5.0),
for example "OK: sync now · Up/Down: move · Back: return to chart". While the sign-out confirm shows, Back cancels it
wherever the focus is, and every hint says "Back: stay signed in"; while the sign-out runs, the hint says "Signing out
of this TV…" and Back waits for it (the revoke's few seconds), so its result always shows: the server step, or the
notice naming the device to remove on the web (M2 final review).

### 5.6 Voice search: removed (owner, 2026-12-01)

In-app voice search (task 9b: a microphone button on the symbol search that started Google's voice input, and the
remote's search key on the chart) was built and then removed in task 11a at the owner's request on 2026-12-01 (ruling
M2-R21). Search is typed with the TV keyboard, whose own dictation, if the keyboard has one, still fills the field.
The TV's Google Assistant (the remote's microphone key) is the system's and is not part of the app. The app holds no
microphone permission, and CI's APK check refuses `RECORD_AUDIO` and a `RecognizerIntent` query.

## 6. The chart

### 6.1 The page

One DOM page (`src/dom/chart/GridDom.tsx`) runs `createChartGrid` from `openalgo-charts/widget` with up to
`TV_MAX_PANES` cells, in one WebView over one bridge. It is built from the phone's chart page (`src/dom/chart` in
openalgo-mobile: an Expo DOM component with openalgo-charts' widget, its typed bridge, the feeds over the bridge,
OpenScript, the chart setup runner), adapted: the phone's single-widget page and its order, storage and tool-page
messages are not copied. The page holds no token, no server address and no socket: history, search and live ticks cross
the bridge, as on the phone.

- All panes share one bar cache over one history feed, and one emulated socket whose subscriptions they share by count.
  Each pane builds and repairs its live candles as OpenAlgo web's /trading does (owner, 3 December 2026; the phone's
  `liveCandles.ts`, copied): every tick into the library's candle builder at the tick's own time, bucketed in its
  exchange's session; the tail repaired from history every 30 s, 2.5 s after each bar closes and at once after a gap;
  the forming bar reconciled with history's; a refresh at once when the socket opens, when the app's feed is live
  again (`FEED_OPEN`) and when the pane is shown again. Each pane's live subscription can be switched off.
- The widget's own UI is all off: top bar, rail, indicator button, panels, grid bar, bottom bar, full-screen button,
  drawing toolbar and typing navigation. The page saves nothing: no `persist`, no storage or intent messages.
- Custom JavaScript indicators are off: the server sends devices no indicator modules, so the TV has no indicator
  worker, and the page runs under a policy with no `blob:` scripts and no workers.
- Every link is refused. The WebView is never focusable and is locked to its bundle.

### 6.2 The remote inside the chart

The WebView never takes D-pad focus on its own: it is patched non-focusable. Native code owns focus.

- **Commands.** Native sends the page typed `grid.command` messages: focus, pan, zoom, fit, maximize, symbol, interval,
  chart type, add study, remove study. It also sends `grid.init`, `grid.calendars`, `grid.visible` and `grid.redraw`.
- **Events.** The page answers with `loaded`; `ready` (per-pane status, what was left out, and the catalog of chart
  types and studies); `pane`; `active`; `layout` (the cell rectangles); `error` (with an optional pane); `snapshot`; and
  `link`, which is always refused.
- **A pane's problem** (task 7b, rulings M2-R8 and M2-R11). The widget's own toasts and status rows are hidden: their
  x and Retry sit in the WebView, which the remote never reaches. The page sends each pane's status once per change:
  `error` (no candles, its load failed) or `stale` (its candles kept, a refresh failed while its market is in session,
  or after the close before a refresh since the close answered), with the reason. A refresh that fails while the
  market is closed, once one after the close has brought the session's last candles, is not a problem: the pane polls
  on and repairs itself when history answers again (the owner's server ends its broker session at 03:00 IST). Native
  shows the active pane's problem as one line over the chart's top edge, under the top bar, with Reload (`grid.redraw`
  for that pane), which takes the focus only when the chart is in front, no menu is open and the focus is on a pane or
  nowhere (task 8); it goes when the pane is ready again. Reload is a pill, as Sync now is, so it reads as a button
  whether or not it has the focus, and so is a failed page's Reload (M2 final review). While it shows, the pane
  overlays start under it, so Down from Reload reaches the pane (the active one, which Reload names as its native
  Down, 0.1.1), and Back from Reload returns to the pane. Down from the top bar stops on Reload first (section 5.3's
  Remote). When OpenAlgo is reachable again (the feed live or polling, the broker logged in), the panes in trouble
  reload once by themselves.
- **Overlays.** In the grid, a transparent focusable overlay sits on each cell rectangle the page reports, scaled by the
  host width over the page width. The Android focus engine moves between them, and Up from the top row reaches the top
  bar; Down from the top bar returns to the active pane's overlay, which every top bar button names as its native Down
  (0.1.1, section 5.3's Remote), after the Reload or Sync now of the line under the top bar while one shows. The overlays do not grow when focused; the focus ring is 3 dp.
- **Keys.** The remote reaches the chart as key downs: react-native-tvos sends `useTVEventHandler` a key's up only
  unless `ReactFeatureFlags.enableKeyDownEvents` is set, which the app's config plugin does in `MainApplication`
  (`plugins/withKeyDownEvents.js`); the reducer takes the key down and ignores the key up. A held key is one key
  down, then the library's `long*` events, which the chart does not use.
- **Preferred focus.** A pane overlay's preferred flag is decided once, as the overlay is made (the pane the focus was
  last on, else the active one): on the TV a flag that turns true later takes the focus, and the page's `active`
  arrives a bridge round trip after the focus has moved on. Before the page reports its cells, one overlay covers the
  chart and holds the first focus. It stays until one of the cells is the home pane's, or the page is ready: the page
  reports the web workspace's cells and then its active pane as two messages, and a cover gone between them would
  leave the focus to Android, which gives it to the top bar's Layout. The home pane's overlay is made preferred as it
  takes over, unless the remote moved the focus off the cover (to the top bar or the chart tools) while the chart
  loaded; then the focus stays there.
- **The focus trap.** Select enters a pane: the pane's own overlay stays the focused view (a new view in its place left
  the focus to Android for a moment, which gave it to the top bar, and OK seemed to do nothing on the owner's TV, task
  11b), the other overlays go, and it names itself as its native next focus in all four directions, so the focus
  engine keeps the focus on it; a pure reducer turns keys into
  commands. The page applies pan and zoom as pure range functions, and fetches older history with the data controller's
  `loadMore()`, one page request per pane at a time; an older page that fails is that pane's `error`. Fit (and the
  chart tools' Reset view) is the pane's first view, the web's, never the library's reset alone, which fits every bar
  under a synced `navigation.defaultVisibleBars` of 0. Zoom in, Zoom out and Reset view on the active pane move the
  panes the web's viewport link joins it to as well (ruling M2-R19: one-way sync, the web's link setting wins). The
  panes' web viewport links still hold: a pan of a linked pane
  moves the others, as on the web.
- The widget's own toolbar and dialogs are hidden on TV; the TV's menus are native and focusable.

### 6.3 Performance

The grid is capped at `TV_MAX_PANES` live panes on TV (Claude's call). The cap is one constant: 4 since Milestone 2's
task 7, provisionally until the measurement below (ruling M2-R4), which keeps it, lowers it or, with the owner, raises
it. Milestone 3's measurement keeps it at 4 (ruling M3-R4, below). Panes past the cap are never built. Panes share
one bar cache and one bridge.

**What each pane does when it is not shown** (Claude's call):

- **One pane maximized:** the hidden panes keep their state but give up their live subscription, stop their 30 s history
  polls and draw nothing.
- **The chart screen hidden** (Settings, Search, the watchlist or the option chain on top, or the app in the
  background): every pane is switched off and native holds back requests.
- **Its market closed** (before the open, after the close, weekends and holidays, by the calendars native pushes): a
  shown pane polls its tail every 30 s as in session, as OpenAlgo web does (owner, 3 December 2026: the web's
  re-backfill replicated exactly; task 7b's session poll gate is gone with its cause). A live tick outside the session
  (a broker's pre-open snapshot) has no bucket and never becomes a candle, so every tail read reaches the last
  session's candles; the session's first tick opens its candle, and the gap repair reaches back to the last session at
  once. Its price scale shows no countdown to a bar's close (task 11a: the owner's TV counted down 00:10:22 on an NFO
  pane at 20:19). openalgo-charts 2.7.5 draws the countdown wherever it is on, so the page switches a countdown the
  web turned on off through the chart's `setAxisChromeOptions` while the market is closed, and on again in session (a
  little after the open, when the page looks again; it looks only while the chart screen shows, and at once when the
  screen shows again, so nothing waits in the background); a snapshot the TV keeps carries the web's countdown on. A
  refresh that comes back empty while the market is closed, or before a bar of the session has closed in its window,
  is not a problem (task 7b), and nor is one that fails while the market is closed once a refresh after the close
  answered.
- Each pane holds at most 10,000 bars. Its first load reaches back as OpenAlgo web does (`lookbackDays`: 7 days for
  1m, 30 for 5m, 60 for 15m, 180 for an hour, 3 years for a day), but never further than 10,000 bars of its interval
  would reach in clock time (M2 final review): a 1s pane about 2.8 hours, 5s about 14 hours, 2m about 14 days, so a
  seconds pane never pulls days of rows through native and the bridge to keep the last 10,000. History is asked by
  whole dates, so a first load can also bring the rest of its first day. Older history comes 500 bars at a time as
  the trader scrolls back. The panes share one bar cache of at most 8 series and 40,000 bars (four panes' worth); a
  larger series is not kept. A 1s first load can be larger: by whole dates it brings the rest of its first day, about
  22,500 rows on NSE and up to about 52,000 late in the MCX day. A 1s pane is kept in the cache unless that day's rows
  exceed the cache's 40,000-bar total (an MCX 1s pane late in its day), and then it is read again when
  it opens again (task 11a; the pane itself keeps its last 10,000 bars as any other).

**The owner's TV**, on which Milestones 1 to 3 were checked with the remote: a Xiaomi MiTV-MOOQ0 on Android TV 10
(API 29), 32-bit ARM only (`armeabi-v7a` and `armeabi`), a TV-only device (`leanback` and `leanback_only`) with Google
Assistant, as `adb shell getprop` read them on 2 Dec 2026, and 1,842 MB (1,841,820 kB) of memory.

**The measurement rule.** Memory is measured on the owner's TV (above) with `scripts/tv-check.mjs mem`, which
reads the app's `dumpsys meminfo` plus the WebView renderer's own process if it has one. It is read at 1 pane, at 4
panes, with one pane maximized, and after a 30-minute soak.

**One unit.** Every memory figure in this section and in section 5.2 is a kB figure that `dumpsys meminfo` (its
TOTAL, the app's PSS) or `/proc/meminfo` (MemTotal, MemAvailable) printed, divided by 1,000: 1 MB here is 1,000 kB,
so the soak's 408,994 kB is 409.0 MB, and the limits below are in the same MB. `tv-check.mjs mem` prints the total PSS
in kB and, beside it, the kB divided by 1,024, which it also calls MB: compare its kB with a limit's kB.

- The cap stays at **4** if app plus renderer memory (PSS) is at most **420 MB** (420,000 kB) at 4 panes, and the
  soak shows no renderer loss and no low-memory kill (ruling M3-R4, owner, 2 Dec 2026: "Accept, limit 420 MB"; the
  limit was 400 MB until then).
- It drops to **2** if memory is over **550 MB** or anything is killed.
- It may rise to **6** only after 4 panes measure at or under **300 MB** and the owner agrees.

**Measured** (owner's TV, 2 Dec 2026, Milestone 3 task 9). On this TV the WebView's renderer runs in the app's process,
so the app's total PSS is app plus renderer.

- **The soak**, 11:19 to 12:02 IST on 92d171e: 13 cycles of the watchlist (6 NSE tiles, moved around), the option chain
  (NATURALGAS, Down and Up) and the 4-pane chart, then the chain open 10 minutes; every key guarded by the app in front
  and the expected focus, and all held.
- **A fresh 4-pane chart:** 280 to 309 MB (280.5 MB on 432568b; 300.4 MB at 11:10 and 309.4 MB at the soak's start, on
  92d171e).
- **The 4-pane chart after use:** 382 to 409 MB with no upward trend (381.8 MB after the first cycle, 386 to 409 MB
  after the others, 389.2 MB at the end). Over the 400 MB rule then in force in 6 of its 14 readings, at most 409.0 MB
  (408,994 kB, 2.2% over), so it went to the owner: ruling M3-R4.
- **The watchlist open:** 289 to 337 MB. **The option chain open:** 307 to 336 MB, and 315 to 328 MB through its 10
  minutes.
- **Graphics** (GL): 54 MB fresh, 96 to 111 MB after redraws. Java about 10 MB, flat. 2 WebViews throughout, 2 at a
  fresh launch too (one chart page attached: not a navigation leak).
- **The TV:** MemAvailable never under 702 MB (702,188 kB) of 1,842 MB; no renderer loss and no low-memory kill.
- **One pane maximized** (GOLD full screen, 432568b): 298.7 MB.
- **Not measured:** 1 pane (a single-pane web layout), and the watchlist after scrolling a 250-symbol list down and
  back (the list had 6 symbols).

**Ruling M3-R4** (owner, 2 Dec 2026, about 12:05 IST: "Accept, limit 420 MB"): the 4-pane cap stays, and the limit at
4 panes is 420 MB of app plus renderer PSS, with the soak above as its evidence.

## 7. Chart sync (one way)

The phone's design (`openalgo-mobile/docs/superpowers/specs/2026-11-29-chart-sync-app-design.md`) applies unchanged
except where noted: OpenAlgo web is the single source of truth; the first sign-in imports its setup; every app open
(cold start, or return after more than two minutes away) syncs again; nothing is written back; alerts never sync; reads use
the device token with `read:charts` (`GET /chart-sync/api/state`, `/api/modules/<sha256>`, `/api/instrument`).
**TV difference:** the phone follows the web layout's first chart; the TV renders the layout's panes (section 5.3),
through a pure function, `projectGrid(doc, max)`, in native code (Claude's call). The projection lives in memory: the
page saves nothing, and there is no chart-storage reset.
**TV difference (task 10, rulings M2-R12, M2-R13):** the phone's "every app open puts the web's setup back" does not
hold on the TV. The TV keeps its own changes across app opens (section 5.3.1): an app open still reads and applies the
web's setup (the epoch moves and the chart is built again), but from the TV's desk when there is one. Chart sync is
told which web setup the TV's changes were made over (`markTvChange(base)`), and a web revision newer than it is
`changed`, with Sync now; Sync now lets the TV's changes go.

- **Fits:** if the web layout has no more panes than the cap, its geometry, weights, preset, active pane and link groups
  are kept as they are.
- **Too many panes:** the first `max` panes in reading order (row, then column) are kept on a uniform grid:
  `rows = n <= 3 ? 1 : 2`, `columns = ceil(n / rows)`. The active pane is the web's if it was kept, otherwise the first
  kept pane. Link groups with no kept pane are removed. The top bar says, for example, "Showing 4 of the 8 charts in
  your OpenAlgo web layout".
- **Drawings:** each pane's drawings for its own instrument go into the chart; its other instruments' documents are set
  when that instrument is shown. Drawings are read-only: there is no rail and no pointer.
- **Removed:** the web's theme and comparisons. The flat chart settings are applied after each web apply.
- **Expired futures** (contributor, 2026-12-10: "swap expired futures for the index automatically"): a pane on an NFO or BFO
  future whose expiry day has closed (15:30 IST) shows the index in its place, on its index exchange (NIFTY's on
  `NSE_INDEX`, SENSEX's on `BSE_INDEX`), and an NFO stock future shows the NSE stock. It takes that instrument's
  drawings and its data's default variant; the future's drawings stay with the future. The same holds for a pane the
  TV's desk kept, shown or kept off screen, when the app opens. MCX and CDS futures, options and a BFO future on no
  listed index are left as they are. Nothing is written to the server: the web still names the future.

## 8. Watchlists (OpenAlgo 2.0.3.9, released 2026-11-30)

Before 2.0.3.9 `/watchlist/api/*` accepted the web session only. OpenAlgo 2.0.3.9 adds one read-only route for devices:

- `GET /watchlist/api/device/lists`: the signed-in account's lists, in their order, each with its items in order
  (`symbol`, `exchange`), bounded by the existing limits (50 lists, 250 items each). ETag and 304 like chart sync.
- Auth: a device bearer token with **`read:charts`** (the web's workspace setup, which the TV already holds; no new
  scope). Session, API key and every other route unchanged.
- The `read:charts` description in `utils/device_auth/scopes.py`, shown on the approval page and on Connected devices,
  gains "and watchlists", so a trader approving Charts sees that it now covers them, for the phone too (Claude's call:
  the approval page must say what it grants).
- Discovery: `/.well-known/openalgo-device` gains
  `"watchlists": {"version": 1, "lists_endpoint": "<base>/watchlist/api/device/lists"}` (as the 2.0.3.9 server sends
  it; `<base>` is the server's address), so the app knows the server has the route and where it is.
- Tests in OpenAlgo; a PRD note in `docs/prd/`; userguide and openalgo-docs pages; a 2.0.3.9 release following
  OpenAlgo's release process. Merge and release need the owner's OK.

The TV reads the lists on every app open, with the chart setup. No edits on the TV.

**On the TV** (each Claude's call, Milestone 3 plan):

- `DeviceEndpointsSchema` (the profile's `auth.endpoints`) gains the `watchlists` block, kept when its URL is the
  profile's origin plus `/watchlist/api/device/lists` and its `version` a positive integer; a block this build cannot
  read is none (null), and the sign-in record stays. While the profile holds no valid block, each app open reads
  discovery once. Only an answer with device sign-in on and no valid block means an old server; no answer means the
  lists could not be fetched.
- The copy is kept as `oa.<pid>.webWatchlists` with the sign-in it was fetched under (the profile's `signedInAt`):
  the lists, their ETag and when they were confirmed, never a token and never the server's address (task 2: another
  server always means another sign-in, and a server address move keeps the same grant and account, so the sign-in
  alone tells a copy that is not this one's). It is deleted at the end of the sign-in (Settings' sign-out, a sign-in
  the server ended, a cold start with no stored tokens), and deleted when read under another sign-in.
- 404 means an old server, and so does discovery on with no valid block: the copy is deleted, so the next open does
  not show it for a moment before the update line (task 2). 403 means no scope, and the copy is deleted. A sign-in
  without `read:charts` reads no lists and keeps no copy: with the profile's block, or discovery's, it is no scope;
  discovery on with no valid block is still an old server, and no answer is still could-not-fetch. 429, a 401
  after its one retry, a 5xx or no answer keeps the copy. A 429's Retry-After (60 s when it names none, at most
  600 s) holds every read, Try again and app opens included. A 200 whose body cannot be read keeps the copy and does
  not store its ETag. The read logs `watchlists.lists <status> <ms>` (or `watchlists.lists unreadable`) and nothing
  else.

**Order of work** (Claude's call): the server route was built alongside the TV app and released as OpenAlgo 2.0.3.9
on 2026-11-30. TV 0.1.0 does not need it: on 2.0.3.8 and older it shows the default list (section 5.2).

## 9. Security

The phone's rules hold, word for word: the token lives only in the Android Keystore through expo-secure-store; it never
reaches the WebView, a bridge message, a log, a crash report or a backup (`allowBackup` off); the WebView loads only the
bundled page, blocks navigation and runs a CSP; OpenScript runs as on the phone. The TV requests only `read:market` and
`read:charts`. Sign out revokes the device on the server.

The app never records and holds no microphone permission: in-app voice search was removed (section 5.6).

## 10. Code shared with openalgo-mobile

Copied from openalgo-mobile's released **v0.2.0** (its merge commit on `main`, released 2026-11-30; Claude's call, so
the copy starts from code that has passed the phone's full release process), each file's origin recorded in
`docs/shared-from-mobile.md` with its mobile path and commit, so later fixes can be carried across:

- `src/core/{auth,chartsync,config,credentials,http,log,platform,query,realtime,update}`: sign-in, discovery, Desktop
  detection, tokens, the HTTP client, the WebSocket client and its fallback, update checks.
- `src/dom/{bridge,chart,web}`: the chart page, its bridge and the WebView host.
- `src/market/{optionChain,instruments,history,chart,master}` as the option chain and chart need them.
- The phone's tooling: biome, TypeScript, jest, the import boundary check, bundle budgets, secret scans, the release check.

Not copied: orders, account, GTT, tools, arbitrage, portfolio, backup, the phone's screens. A shared package is a later
option once both apps are stable.

## 11. Engineering practices

`CLAUDE.md` at the root lists them; they are openalgo-mobile's, adapted. CI runs on every push to `main` and on pull
requests:

- **Checks:** lint (`biome ci`), types, unit tests, script tests, import boundaries, Expo dependency versions, bundle
  budgets, gitleaks over the history and over the exported bundles. The Expo check compares the installed packages
  with the list the installed `expo` ships (`EXPO_OFFLINE`), not with Expo's versions API, which moves when Expo
  publishes a patch: on 2 Dec 2026 that turned every commit's CI red with no change to the lockfile. A commit's
  result is now its own (`scripts/expo-check.test.mjs`). Offline it compares the app's Expo modules with that list
  and no longer compares `expo`'s own version, `jest`, `typescript`, `@types/jest` or `@types/react` with Expo's
  latest, which only the versions API gives; taking Expo's newer patches is a dependency change with its own check on
  the owner's TV.
- **Android TV APK:** a release build, signed with the OpenAlgo release key and its certificate checked (section 12;
  the debug key where the secrets are absent, as on a fork's pull request), uploaded as an artifact. From 0.1.2 the
  same Gradle run also builds the Google Play App Bundle with the same key, and `scripts/check-aab.mjs` (the phone's,
  with the TV's checks) checks it before it is uploaded as `android-tv-aab`: the certificate, the package, the version
  and version code the app's config gives, Play's target SDK floor, what Play's review of a TV app reads in the
  manifest (leanback required, touchscreen not, a LEANBACK_LAUNCHER activity and its banner), the two ABIs and 16 KB
  pages on arm64-v8a.
- **Android TV e2e** (not in CI yet): Maestro flows on an Android TV emulator, driven by D-pad keys, against the
  phone's mock OpenAlgo server; at 1080p, dark and light. The Maestro TV e2e was moved to the release plan (owner,
  2026-12-01: the release is its own plan). 0.1.0's release work (task R1) added release signing, the release check
  (`scripts/release-check.mjs`, `scripts/lib/release.mjs`) and the 0.1.0 notes, not the e2e, so the e2e comes later.
  0.1.0 is released without it (ruling M3-R6, owner, 2026-12-03: "Release without e2e"; sections 12 and 14).

## 12. Release

Each release ships as an APK on this repository's GitHub Releases, as the phone's do, and from 0.1.2 also on Google
Play as an Android App Bundle that CI builds in the same Gradle run, from the same commit and with the same key. The
TV has one build (the phone's Play build differs from its GitHub one), so the APK and the AAB are the same app.
Application id `in.openalgo.tv`. The version is `package.json`'s (`app.config.ts` reads it) and the version code is
`android.versionCode` in `app.config.ts`, one more for each release, shared by the APK and the AAB: 0.1.0 was version
code 1; 0.1.1 (two fixes from the owner's TV, 3 Dec 2026: new panes follow the Grid lines shown, and Down from the top
bar returns to the active pane; and the candles built and repaired as OpenAlgo web's /trading does, owner, 3 Dec 2026,
the phone's code as in its 0.4.0, section 6.1) was version code 2; and the current version, 0.1.2 (0.1.1's app, now
also on Google Play), is version code 3, so it installs over either with the TV still signed in. CI's APK and AAB
checks want the package, version and version code the app's config gives (`expo config`), so a release changes them
in those two files alone (0.1.1's first CI run failed on a check that still named 0.1.0 and version code 1). The notes
are `docs/releases/v<version>.md`, in the phone's form; 0.1.1's and 0.1.2's are short (what changed, the install over
the release before, the testing and Verify), and the 0.1.0 notes, as tagged, keep the Setup a first install follows.

**Google Play's signing key.** Play signs what it delivers with its app signing key, and a new app is enrolled with a
key Google generates unless the owner changes it before the first rollout to open testing or production (Play
Console, App integrity, Change key: "Use the same key as another app in this developer account", openalgo-mobile's).
The GitHub APK and the Play install update each other only when that key is the OpenAlgo release key below: the Play
Console's app signing certificate SHA-256 must be the one below. CI signs the AAB with the release key; whether that
key is also the upload key or the owner registers a separate upload key is the owner's choice, as for the phone (its
`docs/play/signing.md`, steps 1 to 3).

**The signing key** (owner, 2026-12-01: "Reuse the phone's key"; Claude had recommended a new TV key). The TV's release
APK is signed with the OpenAlgo release key that signs openalgo-mobile. The two apps have different application ids,
so neither can replace the other. The certificate's SHA-256 is
`FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55`, the phone's
(`RELEASE_CERT_SHA256` in `scripts/lib/release.mjs`). On 2026-12-02, at the owner's request, the four secrets were set
on `marketcalls/openalgo-tv`: `ANDROID_KEYSTORE_BASE64` (the PKCS12 keystore in base64), `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The keystore itself stays outside every repository.

**How CI signs.**

- The Android TV job passes the four secrets to `.github/actions/android-build`, with `has-keystore` true when the
  keystore secret is set. A pull request from a fork gets no secrets, and its APK keeps the debug key.
- The build step alone decodes the keystore into the runner's temporary folder and hands it to Gradle as
  `OA_KEYSTORE_PATH`, with its passwords and alias as `OA_` variables, which `plugins/withReleaseSigning.js` (the phone's)
  wires into the generated `android/app/build.gradle`. The keystore file is deleted when the step ends, whether Gradle
  passes or fails, and nothing is written to `GITHUB_ENV`, so no later step sees the keystore or its passwords.
- The verify step reads the APK's signer with apksigner. With the keystore the APK must have exactly one signer, and it
  must be the certificate above (`expect-cert-sha256` in `ci.yml`, which `scripts/release.test.mjs` keeps equal to
  `RELEASE_CERT_SHA256`), or the job fails. A release-signed APK is named `openalgo-tv-<version>-<sha7>.apk`, a
  debug-key one `openalgo-tv-<version>-<sha7>-debugkey.apk`. The job summary says which key signed it and prints the
  certificate's SHA-256.
- The AAB's verify step (`scripts/check-aab.mjs`, with bundletool 1.18.3 pinned by its SHA-256) wants jarsigner to
  verify every entry, exactly one signer and the same certificate, and prints every check into the job summary, under
  "Android TV App Bundle (release key, Google Play)". The bundle is named as the APK, with `.aab`, and uploaded as
  `android-tv-aab`.

**TVs with a debug build.** Release signing came in with commit `1a28834` (2 Dec 2026). A CI APK is release-signed
only when its commit has `1a28834` in its history and the run has the secrets; every other CI APK, and a fork's pull
request build, is signed with the debug key and named `...-debugkey.apk`. The owner's TV's install is one: it was
built from a branch without release signing. So a TV with a debug build is told by its APK's name, ending in
`-debugkey.apk`, or by a release install that fails (adb: `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; on the TV: "App not
installed"), not by a date or a commit. Android refuses an update signed with another key, so such a TV uninstalls the
debug build before its first release-signed install, and then signs in again with a new code. The app's data goes
with the uninstall: the chart changes made on the TV over the web setup (section 5.3.1), the theme and the Grid lines
choice. Settings' Chart setup line starts "Changes made on this TV" on a TV that has them, so a change to keep is made
on OpenAlgo web first; the old sign-in is then removed from OpenAlgo web's Connected devices (the 0.1.0 notes, "Coming
from a CI build"). Later releases install over 0.1.0.

**Cutting a release** (the controller runs it with the owner's OK; it is `CLAUDE.md`'s release process).
`CLAUDE.md`'s step 3 asks for `main`'s CI all green, e2e included. The TV's CI has no e2e job yet (section 11: the
Maestro TV e2e comes later), so 0.1.0 is released on CI's two jobs, Checks and Android TV APK, and the owner's-TV
checks recorded in sections 5.0, 5.2, 5.4 and 6.3 stand in for the e2e (ruling M3-R6, owner, 2026-12-03: "Release
without e2e"; section 14). M3-R6 names 0.1.0: 0.1.1 still has no e2e job, so releasing it on CI's two jobs needs the
owner's OK again, and so does 0.1.2 (0.1.1's app, with no e2e job either).

1. A release-candidate CI run on the branch, every job green, its summary saying "release key".
2. A pull request into `main`, its CI green; merge it with a merge commit.
3. `main`'s CI run for the merge commit (its push run, or `gh workflow run ci.yml --ref main`), every job green.
4. Download its APK and check it, in the root of a clone of the repository:
   `gh run download <run id> -n android-tv-apk -D dist-tv/run-<run id>`, then
   `node scripts/release-check.mjs dist-tv/run-<run id>/openalgo-tv-<version>-<sha7>.apk --version <version>
   --min-version-code <the last release's version code>` (for 0.1.0, `--version 0.1.0 --min-version-code 0`; for 0.1.1,
   `--version 0.1.1 --min-version-code 1`; for 0.1.2, `--version 0.1.2 --min-version-code 2`). It
   requires the certificate above, the package `in.openalgo.tv`, the version name and a higher version code, and only
   then writes `dist-release/openalgo-tv-<version>.apk` and its `.sha256` in that folder, and prints the APK's SHA-256.
5. Tag the merge commit, push the tag and publish, from the same folder (the clone's root, which holds
   `dist-release/` and `docs/releases/`), switched to the merge commit: the block's `git switch --detach "$MERGE"`
   comes before anything reads the notes, so the release body is the notes the tag holds (`dist-release/` is ignored
   by git and stays). The notes in `docs/releases/v<version>.md` hold no APK SHA-256 (the certificate's SHA-256 is in
   them), since the APK is built from the commit that holds them: they say it is on the release page, and
   `gh release create` puts it there, as the release body's last line, `APK SHA-256: <hex>`, read from
   release-check's `.sha256`. Set `VERSION` and the merge commit first (the clone must have it: `git fetch origin`
   after the merge); `<(...)` needs bash or zsh. The block stops at the first command that fails: from `git switch`
   on it is one `&&` chain, in the shell it is pasted into (no subshell, so step 6 still has `VERSION` and `SHA`), so a
   `git switch` that fails (the clone lacks the merge commit) tags, pushes and publishes nothing, and neither a
   missing `.sha256`, a gitleaks finding nor a refused push goes on to publish. (`scripts/release-docs.test.mjs` runs
   the block's `git switch`, `SHA=` and release body lines on a release-check `.sha256`, in a git clone whose checkout
   is a later commit with other notes; and it runs the whole block as pasted, in bash without `-e`, with a merge
   commit the clone lacks, with a gitleaks finding, and with stand-ins for gitleaks and gh that pass.)

   ```sh
   VERSION=0.1.2
   MERGE=<the merge commit>
   git switch --detach "$MERGE" &&
   SHA=$(cut -d ' ' -f 1 "dist-release/openalgo-tv-$VERSION.apk.sha256") &&
   git tag -a "v$VERSION" "$MERGE" -m "OpenAlgo TV $VERSION" &&
   gitleaks git --redact . && git push origin "v$VERSION" &&
   gh release create "v$VERSION" "dist-release/openalgo-tv-$VERSION.apk" \
     "dist-release/openalgo-tv-$VERSION.apk.sha256" --verify-tag --title "OpenAlgo TV $VERSION" \
     --notes-file <(cat "docs/releases/v$VERSION.md"; printf '\nAPK SHA-256: %s\n' "$SHA")
   ```

6. Download the published APK (`gh release download "v$VERSION" -p '*.apk*' -D <an empty folder>`) and, in that
   folder, check it against its `.sha256` (`shasum -a 256 -c "openalgo-tv-$VERSION.apk.sha256"`). Then, back in the
   clone's root and in step 5's shell (it uses step 5's `VERSION` and `SHA`), check that the release body has the line
   `APK SHA-256: <hex>` with the same SHA-256:
   `gh release view "v$VERSION" --json body -q .body | grep -Fx "APK SHA-256: $SHA"` prints that line, and exits
   non-zero when the body does not have it. (`tail -n 1` would print an empty line: GitHub keeps the body's final
   newline and gh prints one more. `scripts/release-docs.test.mjs` runs this check on the body step 5 publishes, as gh
   prints it.)
7. Google Play (from 0.1.2): the same run's App Bundle is the Play upload:
   `gh run download <run id> -n android-tv-aab -D dist-tv/run-<run id>` gives `openalgo-tv-<version>-<sha7>.aab`,
   and the run's summary, "Android TV App Bundle (release key, Google Play)", holds its checks, every line `ok`. The
   owner uploads it in the Play Console. Play refuses a version code it has had before, so each release's bundle is
   its own (one more version code, as above).

## 13. Left to the builder

- ~~The exact grid cap after measurement (section 6.3).~~ Decided (ruling M3-R4, owner, 2 Dec 2026: "Accept, limit
  420 MB"): 4 panes, at most 420 MB of app plus renderer PSS at 4 panes (section 6.3).
- Pane focus styling, and the pane menu's order.
- ~~How the D-pad maps to pan and zoom steps.~~ Decided (Claude's call): Left and Right pan by 20% of the visible span,
  at least 1 bar. Up zooms in and Down zooms out, by a factor of 1.25 anchored at the right edge; the span stays between
  20 and 10,000 bars. When the visible range starts before bar 10, the pane fetches older history, one page request at
  a time.
- The Maestro TV emulator image and API level.
- ~~The default watchlist's symbols for old servers (the phone's default list is the starting point).~~ Decided
  (Claude's call, Milestone 3 plan): the phone's default list widened to three rows of three (section 5.2, "The
  default list").

## 14. Owner decisions (2026-11-30)

1. Build OpenAlgo TV at `/Users/openalgo/openmobile/openalgo-tv`, public, AGPL-3.0; commit and push as work goes; create CI.
2. Charting only: the chart with sync and indicators, watchlist, option chain; no orders.
3. The latest openalgo-charts, as `/trading` uses it.
4. The OpenAlgo logo, as openalgo-mobile uses it.
5. openalgo-mobile's engineering practices apply.
6. Watchlists come from the web, through a small OpenAlgo server change (2.0.3.9).
7. Symbols are searched by voice with Google's voice input on the TV. Withdrawn on 2026-12-01 at the owner's request
   (ruling M2-R21): search is typed with the TV keyboard (section 5.6).
8. 2026-11-30, from the TV test ("tv opened directly settings instead of charts"): a signed-in TV opens straight to the
   chart (sections 5.1 and 5.3).
9. 2026-11-30: the multi-chart layout can be changed on the TV, and lasts until the app reopens (owner: "Until the app
   reopens"); the web layout comes back on the next open or Sync now (section 5.3). Superseded on 2026-12-01 (owner:
   "Keep on the TV"; rulings M2-R12, M2-R13): the TV keeps its changes, the layout among them, across app opens until
   Sync now (section 5.3.1; Web layout keeps them since task 11b: a layout pick changes only the arrangement).
10. 2026-11-30: built-in indicators (all 113 of openalgo-charts) and OpenScript studies are added and removed on the TV;
    custom JavaScript indicators stay off on devices (section 5.3).
11. 2026-12-01: the watchlist is tiles with a market depth panel that follows the focused tile (section 5.2).
12. 2026-12-01: "make the UI experience beautiful and even kids should be able to handle it easily" (section 5.0).
13. 2026-12-01: "Keep on the TV": the TV's chart changes, the layout among them, stay on the TV across app opens; when
    the web's setup is newer the chart says so with Sync now, which replaces them (section 5.3.1; rulings M2-R12,
    M2-R13).
14. 2026-12-01: one 0.1.0 release holds Milestones 2 and 3; the release is a later plan.
15. 2026-12-01 (ruling M3-R1, "Bottom row, left"): Watchlist and Option chain sit at the left end of the chart's
    bottom row, before the chart tools; the top bar keeps its 20 sp pills and stays chart controls (section 5.3).
16. 2026-12-02 (ruling M3-R4, "Accept, limit 420 MB"): the 4-pane cap stays, and the memory limit at 4 panes is 420 MB
    of app plus renderer PSS, from the Milestone 3 soak on the owner's TV (section 6.3).
17. 2026-12-02 (ruling M3-R5): the watchlist's tiles stay 3 columns ("Keep 3"); of the owner's own walk of the option chain
    and the watchlist: "No, it was easy" (sections 5.0 and 5.2).
18. 2026-12-03 (ruling M3-R6, "Release without e2e"): 0.1.0 is released without an e2e run. `CLAUDE.md`'s release
    process asks for `main`'s CI green with e2e, and the TV has no e2e job yet (section 11: the Maestro TV e2e comes
    later); for 0.1.0 the owner's-TV checks recorded in sections 5.0, 5.2, 5.4 and 6.3 stand in for it (section 12).

Ruling M3-R2 (a watchlist row or an option leg picked keeps the grid) is Claude's, not the owner's: it is recorded in
section 5.3, "Where a picked symbol opens", with the owner's complaint behind ruling M2-R22 that it follows.

Ruling M3-R3 (the Menu key gives the focus to the shown expiry's pill on the option chain, and to the shown list's tab
on the watchlist) is Claude's, not the owner's (Milestone 3 task 9b, from the owner's TV: 11 presses of Up from the
ATM leg to the expiries): it is recorded in sections 5.2 and 5.4.
