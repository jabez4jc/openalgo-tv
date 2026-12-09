# OpenAlgo TV

Your OpenAlgo charts on the big screen. OpenAlgo TV is a charting-only app for Android TV and Google TV, driven by the
TV remote. A build for Samsung TVs and Smart Monitors is in testing: see
[Samsung TVs and Smart Monitors](#samsung-tvs-and-smart-monitors-in-testing).

- **Sign in with a code.** The TV shows a code and a QR code; you approve it on OpenAlgo web. No API key is typed or
  stored on the TV.
- **Your web chart setup.** The layout, indicators, OpenScript studies, chart settings and drawings you set up on
  OpenAlgo web `/trading`, with live prices, on openalgo-charts.
- **Your web watchlists** and the **option chain**, with live prices and Greeks.
- **Symbol search.** Type a symbol with the TV keyboard and open its chart in any pane.
- **Charting only.** The app cannot place, modify or cancel orders. It asks your OpenAlgo server for market data and
  your chart setup only.

## Status

Milestones 1 to 3 are built: sign-in with a code; the chart with your OpenAlgo web layout up to 4 panes, its
indicators and one-way sync from the web; your web watchlists as live tiles with a market depth panel; and the option
chain. 0.1.0 was the first release; 0.1.1 brought two fixes found on the owner's TV (new charts follow Grid lines, and
Down from the top bar returns to the active chart) and candles built and repaired as OpenAlgo web's `/trading` chart
does, so a dropped feed or a TV asleep leaves no gap. 0.1.2 is the latest: 0.1.1's app, now also on Google Play, with
nothing changed on the TV or the server. It installs over 0.1.0 and 0.1.1 with no new sign-in
([GitHub Releases](https://github.com/marketcalls/openalgo-tv/releases);
[the 0.1.2 notes](docs/releases/v0.1.2.md)). The design is in
[docs/superpowers/specs/2026-11-30-openalgo-tv-design.md](docs/superpowers/specs/2026-11-30-openalgo-tv-design.md).

Since 0.1.2, not yet in a release:

- **Samsung TVs and Smart Monitors**, in testing (below).
- **An expired future shows its underlying.** A chart of an NFO or BFO future after 15:30 IST on its expiry day
  shows its index instead (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX or SENSEX50), or for
  an NFO stock future the stock on NSE. This holds for a chart from OpenAlgo web and for one changed on the TV.
  The future's drawings are not shown on the index.
- **The option chain loads the strikes its screen holds:** 3 either side of the ATM on the TV (it loaded 10), and 9
  at the Samsung build's Monitor screen size.
- **The server address field starts empty** on the first screen (it was pre-filled `http://192.168.`). A bare
  address is completed as before: https for a public name, http and port 5000 on the home network.

## Requirements

- OpenAlgo 2.0.3.7 or later with device sign-in turned on under Admin, Device sign-in. Web watchlists on the TV need
  OpenAlgo 2.0.3.9 or later.
- An Android TV or Google TV device on Android TV 10 or later, with an ARM processor (32-bit or 64-bit) and Android
  System WebView 120 or later, as [the 0.1.0 notes' Setup](docs/releases/v0.1.0.md#setup) says; on the same network
  as OpenAlgo, or with OpenAlgo on an HTTPS domain. The app does not check the WebView's version, so check it
  yourself: on the TV, Settings, Apps, Android System WebView shows it (it is a system app: on some TVs it is under See
  all apps, then Show system apps), and the Play Store updates it.
- For the Samsung build: a Samsung TV or Smart Monitor from 2022 or later (Tizen 6.5 or later, whose web engine is
  Chromium 85 or later; 2021 models run Tizen 6.0 with Chromium 76, which cannot run the chart), a Samsung account,
  and a computer on the same network to install it with Apps2Samsung. It has been tested on one device so far, a
  Samsung Smart Monitor M7 43" (LS43BM700U, 2022).

## Install on your TV

From 0.1.2, OpenAlgo TV is also on Google Play: once Google Play lists it, the Play Store on the TV installs it and
keeps it up to date, with no computer (on Google TV, search from the **Apps** tab). The steps below install the APK.

The release APK, `openalgo-tv-0.1.2.apk`, is on this repository's
[GitHub Releases](https://github.com/marketcalls/openalgo-tv/releases) page. It is signed with the OpenAlgo release
key, the key that signs OpenAlgo Mobile; its certificate's SHA-256 is in the release notes. The Play install is signed
with the same key, so the APK and the Play install update each other. You install the APK from a computer on the same
network as the TV, with `adb` alone:

1. **Get adb** on the computer: download Android SDK Platform-Tools
   (https://developer.android.com/tools/releases/platform-tools), unzip it, and put its `platform-tools` folder on
   your PATH, so that `adb` runs in any folder. Download the APK to the computer too.
2. **Find the TV's IP address:** on the TV, Settings, Network & Internet (Network on older TVs), then the network the
   TV is on: it shows the IP address, such as `192.168.1.20`.
3. **Turn on USB debugging** on the TV, once, by the menu its Settings shows:
   - **Settings has Device Preferences:** Settings, Device Preferences, About: press **Build** seven times. Then
     Settings, Device Preferences, **Developer options**: turn on **USB debugging**.
   - **Settings has System:** Settings, System, About: press **Android TV OS build** seven times. Then Settings,
     System, **Developer options**: turn on **USB debugging**.

   Some TVs also need **Network debugging** turned on in Developer options.
4. On the computer, run `adb connect <tv-ip>:5555`, with the TV's IP address from step 2, and accept
   "Allow debugging?" on the TV. Until it is accepted, the first connect may print `failed to authenticate`: accept
   it, then run `adb connect <tv-ip>:5555` again.
5. In the folder that holds the APK, run `adb -s <tv-ip>:5555 install openalgo-tv-0.1.2.apk` (`-s` sends it to the
   TV when a phone is plugged in too). It ends with `Success`. If it fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`,
   the TV has a build signed with another key: see "Coming from a CI build", below.
6. Open OpenAlgo TV from the TV's home screen and enter your OpenAlgo server's address: on your home network, your
   PC's address, `http://<your-PC's-IP>:5000` (with OpenAlgo listening on the network: `FLASK_HOST_IP` and
   `WEBSOCKET_HOST` set to `0.0.0.0`, the notes' server step 4), or from the internet, your server's https domain.
   Never `127.0.0.1` or `localhost`: on the TV, that is the TV itself. Then sign in with a code;
   [the 0.1.0 notes' Setup](docs/releases/v0.1.0.md#setup) says what the server needs.

With a clone of this repository and Node.js, `node scripts/install-tv.mjs <tv-ip> openalgo-tv-0.1.2.apk` runs steps 4
and 5 for you. On a TV with 0.1.1 or 0.1.0, [the 0.1.2 notes](docs/releases/v0.1.2.md#installing-over-011-or-010)
install it over the earlier release: the TV stays signed in.

**Coming from a CI build.** A CI run's APK is its `android-tv-apk` artifact, a zip: unzip it to get the APK
(`gh run download` unzips it for you). CI signs it with the release key (`openalgo-tv-<version>-<commit>.apk`) once
the commit has release signing; a CI build from a branch without release signing, and a build from a fork's pull
request, is signed with the debug key and named `...-debugkey.apk`. Android refuses to install an APK over one
signed with another key: the adb install fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, and an install on the TV
itself says "App not installed". So if the APK on a TV ends in `-debugkey.apk`, or the install fails that way, follow
"Coming from a CI build" in [the 0.1.0 notes](docs/releases/v0.1.0.md#coming-from-a-ci-build): put any chart change
to keep on OpenAlgo web first, uninstall the CI build, install the release, sign in with a new code (typing the
server's address again), and sign out the old device on OpenAlgo web's Connected devices. How a release is cut is in
[design section 12](docs/superpowers/specs/2026-11-30-openalgo-tv-design.md#12-release).

## Samsung TVs and Smart Monitors (in testing)

The `feat/tizen` branch builds OpenAlgo TV for Samsung's Tizen as a web app package, `OpenAlgoTV.wgt`: the same
screens, sign-in with a code, chart sync, watchlists and option chain, driven by the remote. It is not in a release
yet, and how it will be distributed is the owner's decision (design D5). The design is
[docs/superpowers/specs/2026-12-09-tizen-design.md](docs/superpowers/specs/2026-12-09-tizen-design.md).

**Get the package.** A CI run on the branch uploads it as the `openalgo-tv-tizen` artifact, a zip holding
`OpenAlgoTV.wgt` and its `.sha256`. Or build it from a clone with Node.js: `npm ci`, then
`npm run export && npm run export:web && npm run tizen`, which writes `dist-tizen/OpenAlgoTV.wgt` and its `.sha256`.
The package is unsigned: Apps2Samsung signs it for your TV.

**Install it:**

1. **Turn on Developer Mode** on the TV, once: open **Apps**, enter `1 2 3 4 5` with the remote, turn
   **Developer mode** on, enter the IP address of the computer that will run Apps2Samsung, and restart the TV.
   Samsung's steps are on its [TV device page](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html).
2. **Get [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung)** on the computer. It signs the package with a
   certificate made from your own Samsung account for your TV.
3. In Apps2Samsung, choose your TV, then **Custom WGT / TPK**, pick `OpenAlgoTV.wgt`, and install it.
4. Open OpenAlgo TV from the TV's apps, enter your OpenAlgo server's address and sign in with a code, as in step 6 of
   [Install on your TV](#install-on-your-tv).

**What is different on Samsung:**

- **Screen size.** Settings has a Screen size row: **TV** (the default, for a room) shows the same layout as Android
  TV; **Monitor** (for a desk, seen up close) lays the charts and the option chain out at 1920 x 1080, and the option
  chain shows 20 rows, each strike's Greeks and prices side by side. The watchlist keeps its TV layout, scaled to
  fill. OK switches the size, and the app restarts. The choice stays on the TV and is not sent to OpenAlgo.
- **The option chain uses the screen's width** at TV size: it keeps only a small margin at the sides, and its
  columns are wider.
- **The device token** is kept in Tizen's Key Manager, the platform's secure store.
- **Back** on the first screen closes the app, and the screensaver stays off while a chart, a watchlist or the
  option chain is on screen.

## Related projects

- [OpenAlgo](https://github.com/marketcalls/openalgo): the trading platform this app connects to.
- [OpenAlgo Mobile](https://github.com/marketcalls/openalgo-mobile): the phone app, which shares its sign-in and chart code with this one.
- [openalgo-charts](https://github.com/marketcalls/openalgo-charts): the chart library.

## License

GNU Affero General Public License v3.0. See [LICENSE](LICENSE).
