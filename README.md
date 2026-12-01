# OpenAlgo TV

Your OpenAlgo charts on the big screen. OpenAlgo TV is a charting-only app for Android TV (Google TV, Android TV
boxes and Fire TV), driven by the TV remote.

- **Sign in with a code.** The TV shows a code and a QR code; you approve it on OpenAlgo web. No API key is typed or
  stored on the TV.
- **Your web chart setup.** The layout, indicators, OpenScript studies, chart settings and drawings you set up on
  OpenAlgo web `/trading`, with live prices, on openalgo-charts.
- **Your web watchlists** and the **option chain**, with live prices and Greeks.
- **Search by voice.** Say a symbol or a company name with Google's voice input on the TV.
- **Charting only.** The app cannot place, modify or cancel orders. It asks your OpenAlgo server for market data and
  your chart setup only.

## Status

Milestone 1, sign-in, is built: the TV takes your OpenAlgo address, signs in with a code, shows which server it is
signed in to and signs out from Settings. Milestone 2, the chart, is under way: once signed in the TV opens to a live
chart of your OpenAlgo web layout's first pane, with its studies, settings and drawings; the remote controls, layouts
and more panes come next. Then watchlists, the option chain and voice search (milestone 3). There is no release yet; CI builds an APK you can install (below). The design is in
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
