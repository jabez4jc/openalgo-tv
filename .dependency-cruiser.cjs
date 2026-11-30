// Import boundaries. Paths are matched as (?:^|/)src/... so the same rules run on the real src and
// on test fixtures.
const SRC = '(?:^|/)src/'
const RN = '(react-native|@react-native[^/]*|expo-[^/]+)'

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
        'Pure core logic imports no react-native or expo-*, except use* hooks and bindings.ts.',
      from: {
        path: `${SRC}core/(config|log|http|capabilities|realtime|credentials|auth)/`,
        pathNot: ['/use[^/]*\\.tsx?$', '/bindings\\.ts$'],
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
