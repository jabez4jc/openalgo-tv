// Import boundaries. Paths are matched as (?:^|/)src/... so the same rules run on the real src and
// on test/fixtures/boundaries/src (scripts/boundaries.test.mjs).
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const SRC = '(?:^|/)src/'
const RN = '(react-native|@react-native[^/]*|expo-[^/]+)'
// WebView content (TV design 6.1): what runs inside the grid page.
const DOM_CONTENT = `${SRC}dom/(chart|web)/`
// What native may import from a DOM folder: its 'use dom' entry, dom/chart/GridDom.tsx.
const DOM_ENTRY = `${SRC}dom/chart/[A-Z][A-Za-z]*Dom\\.tsx$`
// The chart library and the OpenScript runtime, resolved or not: only the chart page runs either
// (chart sync design 15).
const CHART_LIBRARIES =
  '(?:^|/)node_modules/(openalgo-charts|openalgo-script)/|^(openalgo-charts|openalgo-script)(/|$)'

// Packages a DOM page cannot run. By name: react-native*, @react-native*/*, expo-*, @expo/*.
// By need, whatever the name (e.g. expo itself): every package.json dependency whose own
// package.json needs react-native or expo, as a dependency or as a peer that is not optional.
// Universal packages (react, react-dom, zod, openalgo-charts) need neither.
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}
const needsNative = (pkg) =>
  ['react-native', 'expo'].some(
    (name) =>
      pkg.dependencies?.[name] ||
      (pkg.peerDependencies?.[name] && !pkg.peerDependenciesMeta?.[name]?.optional),
  )
const NATIVE_FAMILIES = [
  'react-native[^/]*',
  '@react-native[^/]*/[^/]+',
  'expo-[^/]+',
  '@expo/[^/]+',
]
const inFamily = new RegExp(`^(${NATIVE_FAMILIES.join('|')})$`)
const app = readJson(join(__dirname, 'package.json'))
const NATIVE_DEPS = Object.keys({ ...app.dependencies, ...app.devDependencies })
  .filter((name) => !inFamily.test(name))
  .filter((name) => needsNative(readJson(join(__dirname, 'node_modules', name, 'package.json'))))
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
const NATIVE_PACKAGES = `(?:^|/)node_modules/(${[...NATIVE_FAMILIES, ...NATIVE_DEPS].join('|')})/`
// expo/dom (and expo/dom/global, /internal, /entry) is the DOM page's own API.
const EXPO_DOM = '(?:^|/)node_modules/expo/(build/)?dom/'

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'core-no-features',
      severity: 'error',
      comment: 'core cannot depend on features, app or ui.',
      from: { path: `${SRC}core/` },
      to: { path: `${SRC}(features|app|ui)/` },
    },
    {
      name: 'market-no-features',
      severity: 'error',
      comment: 'The shared market logic cannot depend on features or app.',
      from: { path: `${SRC}market/` },
      to: { path: `${SRC}(features|app)/` },
    },
    {
      name: 'dom-content-no-secrets',
      severity: 'error',
      comment:
        'WebView content never sees a device token, the HTTP client, the server config, the ' +
        'socket, the gateway or chart sync (whose token reads and files are native).',
      from: { path: DOM_CONTENT },
      to: {
        path: [
          `${SRC}core/(credentials|http|auth|chartsync)/`,
          `${SRC}dom/gateway/`,
          `${SRC}core/(config|realtime)/`,
        ],
      },
    },
    {
      name: 'dom-content-no-secrets-reachable',
      severity: 'error',
      comment:
        'Nor through any chain of imports: WebView content never reaches a device token, the ' +
        'HTTP client, the server config, the socket, the services container, the gateway or ' +
        'chart sync.',
      from: { path: DOM_CONTENT },
      to: {
        reachable: true,
        path: [
          `${SRC}core/(credentials|http|services|auth|chartsync)/`,
          `${SRC}dom/gateway/`,
          `${SRC}core/(config|realtime)/`,
        ],
      },
    },
    {
      name: 'dom-content-allowlist',
      severity: 'error',
      comment:
        'WebView content imports only its own folder, dom/web, the bridge protocol and the tokens ' +
        '(packages are checked by dom-content-no-native-packages; the protocol and the tokens ' +
        'import nothing at run time, by their own rules).',
      from: { path: DOM_CONTENT },
      to: {
        path: SRC,
        pathNot: [
          `${SRC}dom/$1/`,
          `${SRC}dom/web/`,
          `${SRC}dom/bridge/protocol\\.ts$`,
          `${SRC}ui/tokens\\.ts$`,
          // a package's own src/ folder is not ours
          '(?:^|/)node_modules/',
        ],
      },
    },
    {
      name: 'dom-content-no-native-packages',
      severity: 'error',
      comment:
        'WebView content runs in a browser: no React Native or Expo package (react-native*, ' +
        '@react-native*/*, expo-*, @expo/*, or any dependency that needs react-native or expo). ' +
        'expo/dom is the exception.',
      from: { path: DOM_CONTENT },
      to: { path: NATIVE_PACKAGES, pathNot: EXPO_DOM },
    },
    {
      name: 'dom-protocol-no-runtime-imports',
      severity: 'error',
      comment:
        'Every DOM page loads the bridge protocol, and the DOM rules check only their own imports, ' +
        'so the protocol imports nothing at run time: no zod (that is dom/bridge/schemas.ts, native ' +
        'only), no package, no other module. An import type is erased, so it stays allowed.',
      from: { path: `${SRC}dom/bridge/protocol\\.ts$` },
      to: { dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'ui-tokens-no-runtime-imports',
      severity: 'error',
      comment:
        'The grid page loads the theme tokens too, so tokens.ts imports nothing at run time (an ' +
        'import type stays allowed).',
      from: { path: `${SRC}ui/tokens\\.ts$` },
      to: { dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'dom-entries-only',
      severity: 'error',
      comment: "Native code imports a DOM folder only through its 'use dom' entry (*Dom.tsx).",
      from: { pathNot: DOM_CONTENT },
      to: { path: DOM_CONTENT, pathNot: DOM_ENTRY },
    },
    {
      name: 'features-dom-bridge-only',
      severity: 'error',
      comment: 'features reach src/dom only through dom/bridge, dom/gateway and the DOM entries.',
      from: { path: `${SRC}features/` },
      to: { path: `${SRC}dom/`, pathNot: [`${SRC}dom/(bridge|gateway)/`, DOM_ENTRY] },
    },
    {
      name: 'dom-no-dynamic-import',
      severity: 'error',
      comment:
        'No import() in WebView content: an Expo DOM page cannot load a lazy chunk, so every ' +
        'chunk is imported eagerly.',
      from: { path: DOM_CONTENT },
      to: { dynamic: true },
    },
    {
      name: 'chart-libraries-in-dom-pages',
      severity: 'error',
      comment:
        'The native bundle never runs openalgo-charts or openalgo-script (chart sync design 15): ' +
        'outside the chart page an import of either is type-only, so native code can name their ' +
        'shapes and carries none of their code.',
      from: { path: SRC, pathNot: `${SRC}dom/chart/` },
      to: { path: CHART_LIBRARIES, dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'no-cross-feature',
      severity: 'error',
      comment: "A feature may import another feature's index.ts only, never its internals.",
      from: { path: `${SRC}features/([^/]+)/` },
      to: {
        path: `${SRC}features/[^/]+/`,
        pathNot: [`${SRC}features/$1/`, `${SRC}features/[^/]+/index\\.tsx?$`],
      },
    },
    {
      name: 'core-logic-pure',
      severity: 'error',
      comment:
        'Pure core logic imports no react-native or expo-*, except use* hooks and bindings.ts (and its web twin, bindings.web.ts).',
      from: {
        path: `${SRC}core/(config|log|http|capabilities|realtime|credentials|auth)/`,
        pathNot: ['/use[^/]*\\.tsx?$', '/bindings(\\.web)?\\.ts$'],
      },
      to: {
        path: `(?:^|/)node_modules/${RN}/|^${RN}(/|$)`,
      },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-circular',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
}
