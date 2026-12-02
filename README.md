# OpenAlgo TV

Your OpenAlgo charts on the big screen. OpenAlgo TV is a charting-only app for Android TV and Google TV, driven by the
TV remote.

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
chain. 0.1.0 will be the first release; until then CI builds an APK you can install (below). The design is in
[docs/superpowers/specs/2026-11-30-openalgo-tv-design.md](docs/superpowers/specs/2026-11-30-openalgo-tv-design.md).

## Install on your TV

A release APK, `openalgo-tv-<version>.apk`, comes from this repository's
[GitHub Releases](https://github.com/marketcalls/openalgo-tv/releases). It is signed with the OpenAlgo release key, the
key that signs OpenAlgo Mobile; its certificate's SHA-256 is in the release notes. All you need on a computer on the
same network as the TV is `adb` (Android's platform tools):

1. On the TV, turn on USB debugging: Settings, System, About, press the Android TV OS build seven times; then
   Developer options, USB debugging.
2. Download the APK from [Releases](https://github.com/marketcalls/openalgo-tv/releases). An APK from a CI run comes
   as the run's `android-tv-apk` artifact, a zip: unzip it to get the APK (`gh run download` unzips it for you).
3. Run `adb connect <tv-ip>:5555`, and accept "Allow debugging?" on the TV.
4. Run `adb install <apk>`.
5. Open OpenAlgo TV from the TV's home screen, enter your OpenAlgo server's address and sign in with a code; the
   release notes' Setup says what the server needs.

Optionally, with a clone of this repository, `node scripts/install-tv.mjs <tv-ip> <apk>` runs steps 3 and 4 for you.

A CI run in this repository signs its APK with the release key too (`openalgo-tv-<version>-<commit>.apk`), from commit
`1a28834` (2 Dec 2026) on. Every CI build before it, and a build from a fork's pull request, is signed with the debug
key and named `...-debugkey.apk`, and Android refuses to install an APK over one signed with another key. So a TV with
a `-debugkey.apk` installed uninstalls it before installing a release (on the TV: Settings, Apps, OpenAlgo TV,
Uninstall; or `adb uninstall in.openalgo.tv`), and then signs in again with a code; the chart changes made on the TV go
with it ([the 0.1.0 notes](docs/releases/v0.1.0.md), "Coming from a CI build"). How a release is cut is in
[design section 12](docs/superpowers/specs/2026-11-30-openalgo-tv-design.md#12-release).

## Requirements

- OpenAlgo 2.0.3.7 or later with device sign-in turned on under Admin, Device sign-in. Web watchlists on the TV need
  OpenAlgo 2.0.3.9 or later.
- An Android TV or Google TV device on Android TV 10 or later, with an ARM processor (32-bit or 64-bit) and Android
  System WebView 120 or later, as the release notes say; on the same network as OpenAlgo, or with OpenAlgo on an
  HTTPS domain.

## Related projects

- [OpenAlgo](https://github.com/marketcalls/openalgo): the trading platform this app connects to.
- [OpenAlgo Mobile](https://github.com/marketcalls/openalgo-mobile): the phone app, which shares its sign-in and chart code with this one.
- [openalgo-charts](https://github.com/marketcalls/openalgo-charts): the chart library.

## License

GNU Affero General Public License v3.0. See [LICENSE](LICENSE).
