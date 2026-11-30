import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const run = (args) =>
  spawnSync('npx', ['depcruise', ...args, '--config', '.dependency-cruiser.cjs'], {
    encoding: 'utf8',
  })

const runFixtures = (outputType) =>
  run([
    'test/fixtures/boundaries/src',
    '--ts-config',
    'test/fixtures/boundaries/tsconfig.json',
    '--output-type',
    outputType,
  ])

let fixtureViolations
const violations = () => {
  fixtureViolations ??= JSON.parse(runFixtures('json').stdout).summary.violations
  return fixtureViolations
}
// The distinct rules a fixture file breaks, sorted.
const rulesFrom = (file) =>
  [
    ...new Set(
      violations()
        .filter((v) => v.from.endsWith(file))
        .map((v) => v.rule.name),
    ),
  ].sort()
// What a fixture file's breaches of one rule point at (resolved paths).
const targets = (rule, file) =>
  violations()
    .filter((v) => v.rule.name === rule && v.from.endsWith(file))
    .map((v) => v.to)

const ERROR_RULES = [
  'no-cross-feature',
  'core-no-features',
  'market-no-features',
  'dom-content-allowlist',
  'dom-content-no-native-packages',
  'dom-content-no-secrets',
  'dom-content-no-secrets-reachable',
  'dom-entries-only',
  'features-dom-bridge-only',
  'dom-no-dynamic-import',
  'dom-protocol-no-runtime-imports',
  'ui-tokens-no-runtime-imports',
  'core-logic-pure',
  'chart-libraries-in-dom-pages',
  'no-unresolvable',
]

test('the fixtures violate every error rule', () => {
  const r = runFixtures('err')
  const out = r.stdout + r.stderr
  assert.notEqual(r.status, 0)
  for (const rule of ERROR_RULES) assert.match(out, new RegExp(rule), `missing ${rule}`)
})

test('an aliased import is caught by dom-content-no-secrets', () => {
  const hit = violations().filter(
    (v) => v.rule.name === 'dom-content-no-secrets' && v.from.endsWith('dom/chart/alias.ts'),
  )
  assert.equal(hit.length, 1)
})

test('WebView content cannot reach a token through another module', () => {
  const from = (rule, file) =>
    violations().filter((v) => v.rule.name === rule && v.from.endsWith(file))
  // dom/chart -> core/services -> core/credentials: no direct import, so only the chain rule
  const hits = from('dom-content-no-secrets-reachable', 'dom/chart/indirect.ts')
  assert.ok(hits.some((v) => v.to.endsWith('core/credentials/keyStore.ts')))
  assert.equal(from('dom-content-no-secrets', 'dom/chart/indirect.ts').length, 0)
  // core/realtime (the socket) and core/config (the server) are off limits too, dom/web included
  assert.deepEqual(rulesFrom('dom/web/pure.ts'), [
    'dom-content-allowlist',
    'dom-content-no-secrets',
    'dom-content-no-secrets-reachable',
  ])
  assert.deepEqual(rulesFrom('dom/web/leak.ts'), [
    'dom-content-allowlist',
    'dom-content-no-secrets',
    'dom-content-no-secrets-reachable',
  ])
  // and the gateway, which holds the token's routes, is native's
  assert.deepEqual(rulesFrom('dom/chart/uses-gateway.ts'), [
    'dom-content-allowlist',
    'dom-content-no-secrets',
    'dom-content-no-secrets-reachable',
  ])
  // content that leads to none of them stays allowed
  assert.deepEqual(
    rulesFrom('dom/chart/ok.ts'),
    [],
    JSON.stringify(violations().map((v) => [v.rule.name, v.from, v.to])),
  )
})

test('device sign-in (core/auth) is off limits to WebView content, and pure but for its bindings', () => {
  assert.deepEqual(rulesFrom('dom/chart/uses-auth.ts'), [
    'dom-content-allowlist',
    'dom-content-no-secrets',
    'dom-content-no-secrets-reachable',
  ])
  assert.ok(
    targets('dom-content-no-secrets', 'dom/chart/uses-auth.ts').some((to) =>
      to.endsWith('core/auth/contract.ts'),
    ),
  )
  assert.deepEqual(rulesFrom('core/auth/native.ts'), ['core-logic-pure'])
  assert.deepEqual(rulesFrom('core/auth/bindings.ts'), [])
})

test('chart sync (core/chartsync) is off limits to WebView content, directly or not', () => {
  assert.deepEqual(rulesFrom('dom/chart/uses-chartsync.ts'), [
    'dom-content-allowlist',
    'dom-content-no-secrets',
    'dom-content-no-secrets-reachable',
  ])
  assert.ok(
    targets('dom-content-no-secrets-reachable', 'dom/web/reaches-chartsync.ts').some((to) =>
      to.endsWith('core/chartsync/contract.ts'),
    ),
  )
  assert.equal(targets('dom-content-no-secrets', 'dom/web/reaches-chartsync.ts').length, 0)
})

test('only the chart page runs openalgo-charts or openalgo-script; types go anywhere', () => {
  assert.deepEqual(rulesFrom('market/uses-charts-runtime.ts'), ['chart-libraries-in-dom-pages'])
  assert.ok(
    targets('chart-libraries-in-dom-pages', 'market/uses-charts-runtime.ts').every((to) =>
      to.includes('node_modules/openalgo-charts/'),
    ),
  )
  assert.ok(
    rulesFrom('core/chartsync/uses-script-runtime.ts').includes('chart-libraries-in-dom-pages'),
  )
  assert.deepEqual(rulesFrom('core/chartsync/uses-charts-types.ts'), [])
  assert.deepEqual(rulesFrom('dom/chart/uses-charts.ts'), [])
})

test('DOM content imports only its own folder, dom/web, the protocol and the tokens', () => {
  assert.deepEqual(rulesFrom('dom/chart/ok.ts'), [])
  assert.deepEqual(rulesFrom('dom/chart/GridDom.tsx'), [])
  assert.deepEqual(rulesFrom('dom/web/env.ts'), [])
  assert.deepEqual(rulesFrom('dom/chart/uses-market.ts'), ['dom-content-allowlist'])
  assert.deepEqual(rulesFrom('dom/web/bad-native.ts'), ['dom-content-no-native-packages'])
})

test('DOM content refuses React Native and Expo packages whatever their name, expo/dom aside', () => {
  const refused = {
    'dom/web/bad-native.ts': 'node_modules/react-native/',
    'dom/web/uses-rn-library.ts': 'node_modules/react-native-safe-area-context/',
    'dom/chart/uses-expo-scoped.ts': 'node_modules/@expo/metro-runtime/',
    // named for neither: refused because its package.json needs react-native
    'dom/chart/uses-expo-root.ts': 'node_modules/expo/',
  }
  for (const [file, pkg] of Object.entries(refused)) {
    assert.deepEqual(rulesFrom(file), ['dom-content-no-native-packages'], file)
    const to = targets('dom-content-no-native-packages', file)
    assert.equal(to.length, 1, `${file}: ${to}`)
    assert.ok(to[0].includes(pkg), `${file} -> ${to[0]}`)
  }
  // the DOM page's own API stays allowed: ok.ts imports expo/dom and expo/dom/global
  assert.deepEqual(rulesFrom('dom/chart/ok.ts'), [])
})

test('the protocol and the tokens import nothing at run time, so they carry nothing into a page', () => {
  // ok.ts imports both and stays clean: the DOM rules check only a page file's own imports
  assert.deepEqual(rulesFrom('dom/chart/ok.ts'), [])
  assert.deepEqual(rulesFrom('dom/bridge/protocol.ts'), ['dom-protocol-no-runtime-imports'])
  const fromProtocol = targets('dom-protocol-no-runtime-imports', 'dom/bridge/protocol.ts')
  assert.equal(fromProtocol.length, 2, String(fromProtocol))
  assert.ok(fromProtocol.some((to) => to.includes('node_modules/zod/')))
  assert.ok(fromProtocol.some((to) => to.endsWith('src/market/x.ts')))
  // its import type of expo/dom is erased by the compiler, so it is not refused
  assert.ok(!fromProtocol.some((to) => to.includes('node_modules/expo/')))
  assert.deepEqual(rulesFrom('ui/tokens.ts'), ['ui-tokens-no-runtime-imports'])
  const fromTokens = targets('ui-tokens-no-runtime-imports', 'ui/tokens.ts')
  assert.equal(fromTokens.length, 1, String(fromTokens))
  assert.ok(fromTokens[0].includes('node_modules/react-native/'))
})

test('a dynamic import in DOM content fails', () => {
  assert.deepEqual(rulesFrom('dom/chart/lazy.ts'), ['dom-no-dynamic-import'])
})

test('native code imports only the DOM entry', () => {
  assert.deepEqual(rulesFrom('market/uses-dom-glue.ts'), ['dom-entries-only'])
  assert.deepEqual(rulesFrom('features/b/uses-entry.ts'), [])
})

test('a feature may render a DOM entry and use the gateway, nothing else under dom/', () => {
  assert.deepEqual(rulesFrom('features/b/uses-entry.ts'), [])
  assert.deepEqual(rulesFrom('features/a/dom.ts'), [])
  assert.deepEqual(rulesFrom('features/a/uses-dom-internal.ts'), [
    'dom-entries-only',
    'features-dom-bridge-only',
  ])
})

test('core and market depend on no feature; a feature reaches no other', () => {
  assert.deepEqual(rulesFrom('core/uses-feature.ts'), ['core-no-features'])
  assert.deepEqual(rulesFrom('market/uses-feature.ts'), ['market-no-features'])
  assert.deepEqual(rulesFrom('features/a/x.ts'), ['no-cross-feature'])
  assert.deepEqual(rulesFrom('core/bad.ts'), ['no-unresolvable'])
})

test('the real src passes', () => {
  const r = run(['src'])
  assert.equal(r.status, 0, r.stdout + r.stderr)
})
