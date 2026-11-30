# Chart sync fixtures

The example the three chart sync tracks share (docs/superpowers/specs/2026-11-29-chart-sync-app-design.md,
section 13): one `GET /chart-sync/api/state?v=1` reply and the two modules it lists, so the
projection (track A), the mock server (track A) and the chart page (track B) agree on one document.

- `state-reply.json`: the server design's example (openalgo `docs/prd/chart-sync.md` "The document",
  feat/chart-sync at 6a531eda9) widened to cover the projection rules: the setup pane `p0` with a
  built-in study (`rsi`), a built-in id a custom module replaced on the web (`ema`, from
  `my_ema.js`, which the server does not list), an OpenScript study, a custom indicator and one
  whose file the server skipped for a credential (`oi_feed`); a second pane `p1` whose drawings
  include a study-pane drawing, a screen-fixed one, an id clash and an exact duplicate; an encoded
  key (`NSE:M%26M`), an emptied entry (`NSE:SBIN`) and a group with a member that is gone.
- `modules/vwap_bands.js`, `modules/rsi_div.oscript`: the bytes the manifest's hashes name
  (`shasum -a 256`). `rsi_div.oscript` compiles with openalgo-script 0.9.0.

The settings, drawing tools and plot types are written to the library's documented shapes; a track
that finds one the library refuses fixes the fixture in its own commit and says so.

- The drawing tools are openalgo-charts 2.7.5's own ids, `trend-line`, `horizontal-line` and `text`
  (`dist/openalgo-charts.draw.mjs`). The first fixture said `trendline` and `horizontal`: the widget
  keeps such a drawing as data and never draws it, and its rail drops such a favourite. Fixed in the
  final review's fix wave; the chart page's test checks that every restored drawing's tool is one
  the widget has (`hasDrawingTool`).
- The manifest is the server's listing, with the custom indicator `vwap_bands.js` in `indicators`.
  OpenAlgo 2.0.3.7 sends a device none: its `device_manifest` moves each indicator to `skipped` as
  `{file, reason: "not_on_devices"}`, and the mock does the same on its device routes.

OpenAlgo TV adds `state-reply-grid8.json`, the shared example widened for the grid's projection (TV design 7): a 2x4
layout of `p0` to `p7` with uneven column weights, the panes listed out of reading order (the slots decide the order),
`activePaneId: "p6"`, two link groups (`a` on `p0`, `p1`, `p4`; `b` on `p6`, `p7`), a light theme and a comparison on
`p2`, and `workspace_context` a named workspace (`ws:5a1c3e7f9b2d4c6e`) whose entry for `p1`'s INFY differs from
`grid`'s, so a pane takes its on-screen context's drawings over `grid`'s and falls back to `grid` where the context has
none. Its manifest is what a device gets: no indicator, `vwap_bands.js` skipped as `not_on_devices`.

Group `a` links intervals, so its panes share one (15m), as the web's grid keeps them: the first `state-reply-grid8.json`
had `p0` at 5m beside `p1` and `p4` at 15m, a group the library's grid refuses whole ("linked intervals differ between
charts", `grid-links.ts` `checkLinks`). Fixed in milestone 2 task 4, whose contract test applies each fixture's projection
on a real grid; the grid page also turns such a group's channel off rather than lose the layout.
