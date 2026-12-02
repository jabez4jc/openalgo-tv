# OpenAlgo TV

Your OpenAlgo charts on the big screen. OpenAlgo TV is a charting-only app for Android TV (Google TV, Android TV
boxes and Fire TV), driven by the TV remote.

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

1. On the TV, turn on USB debugging: Settings, System, About, press the Android TV OS build seven times; then
   Developer options, USB debugging.
2. Download the `android-tv-apk` artifact from a CI run.
3. Run `node scripts/install-tv.mjs <tv-ip> <apk>` (needs `adb`), and accept "Allow debugging?" on the TV.

## Requirements

- OpenAlgo 2.0.3.7 or later with device sign-in turned on under Admin, Device sign-in. Web watchlists on the TV need
  OpenAlgo 2.0.3.9 or later.
- An Android TV device on the same network as OpenAlgo, or OpenAlgo on an HTTPS domain.

## Related projects

- [OpenAlgo](https://github.com/marketcalls/openalgo): the trading platform this app connects to.
- [OpenAlgo Mobile](https://github.com/marketcalls/openalgo-mobile): the phone app, which shares its sign-in and chart code with this one.
- [openalgo-charts](https://github.com/marketcalls/openalgo-charts): the chart library.

## License

GNU Affero General Public License v3.0. See [LICENSE](LICENSE).
