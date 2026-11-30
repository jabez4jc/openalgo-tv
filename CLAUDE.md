# OpenAlgo TV: how we work

OpenAlgo TV is a charting-only Android TV app for OpenAlgo. The design is
`docs/superpowers/specs/2026-11-30-openalgo-tv-design.md`; read it before changing behaviour. These rules are
openalgo-mobile's engineering practices, adapted for the TV.

## Product rules

- **Charting only.** The app never places, modifies or cancels an order, and shows no control that could. It requests
  the device scopes `read:market read:charts` only: never `read:account`, never `write:orders`.
- **One-way sync.** Chart setup and watchlists come from OpenAlgo web. Nothing the TV does is written to the server.
  Changes made on the TV last until the app is opened again.
- **The remote is the only input.** Every screen works with the D-pad, Select and Back alone; focus is always visible;
  no screen traps focus. Lay out for 960x540 dp inside the TV safe area (48 dp sides, 27 dp top and bottom).
- **OpenAlgo Desktop** (1.0.x) has no device sign-in yet: detect it by the discovery `product` field or a 1.x version,
  and show the "not yet" screen.
- **BUY is green, SELL is red** wherever a direction is shown (as on the OpenAlgo web and the phone).

## Security rules (never break these)

- The device token and refresh token live only in the Android Keystore through expo-secure-store. They never reach the
  WebView, a bridge message, a log, a crash report, a test snapshot or a backup (`allowBackup` stays false).
- The chart's WebView loads only the bundled page, blocks navigation and keeps its CSP. The page holds no token, no
  server address and no socket.
- Never commit `.env` files, keys, keystores or tokens. Tests build any token-shaped value at run time.
- Run `gitleaks git --redact` before every push, and chain the push after it with `&&` so a finding stops the push.
- Never read or touch the signing folder `/Users/openalgo/openmobile/openalgo-mobile-signing`, and never touch the
  owner's running OpenAlgo server at `/Users/openalgo/openmobile/openalgo` or its ports 5000 and 8765 unless the owner
  asks. Read OpenAlgo's source from a separate clone.

## Code shared with openalgo-mobile

Sign-in, chart sync, live data, Desktop detection and the chart page are copied from openalgo-mobile. Record every
copied file in `docs/shared-from-mobile.md` with its mobile path and commit. When a shared file changes here, say in
the commit whether the phone needs the same change, and the reverse.

## How to change code

- **Test first.** Write the failing test, watch it fail, then write the code. Bug fixes start with a test that
  reproduces the bug.
- **Root cause first.** On a failure, read the logs and the debug artifacts before changing anything. Fix the cause,
  not the symptom.
- **Before every push, run what CI runs** and check each exit code (do not pipe a check into `tail`, which hides its
  exit code):
  `npm run lint && npm run typecheck && npm test && npm run test:scripts && npm run boundaries`
- **e2e flows must hold at any hour and any landing.** Market hours change what the server returns (NFO closes at
  15:30 IST while MCX runs to 23:30); a remote key press or a scroll can land a little further than expected. Assert on
  what is true in every case, and look for the same pattern in the other flows before re-running CI.
- **Bundle budgets.** A change that grows a bundle past its budget needs a rebaseline commit that says why.
- **Import boundaries.** `src/core` imports no UI; the chart page imports nothing that can reach a token.
- **Commits.** Conventional prefixes (`feat`, `fix`, `test`, `docs`, `chore`, `ci`, `style`), a subject that says
  what is now true, and a body that says why. No emojis anywhere in this repository: code, docs, commits, PRs and
  release notes.
- **Branches.** Work on a branch and open a pull request into `main`; merge with a merge commit once its CI is green.
  Merging, tagging and releasing need the owner's OK.
- **Load.** The owner's Mac runs at most two heavy jobs at once (test suites, exports, builds, background agents).

## Release process (no shortcuts)

1. A release-candidate CI run on the branch, every job green.
2. A pull request into `main` with its own CI green; merge with a merge commit.
3. `main`'s push CI all green, e2e included.
4. Download the APK from that run; run the release check (certificate, package `in.openalgo.tv`, version, version code).
5. Tag `vX.Y.Z` on the merge commit, publish the GitHub release with the APK and its `.sha256`, and verify the
   published asset's digest.

## Where things are

- Design and plans: `docs/superpowers/specs/`, `docs/superpowers/plans/`.
- Release notes: `docs/releases/`.
- The phone app this shares code with: `/Users/openalgo/openmobile/openalgo-mobile` (`marketcalls/openalgo-mobile`).
- The chart library: `openalgo-charts` on npm (`marketcalls/openalgo-charts`, Apache-2.0).
