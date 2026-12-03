// The release helpers (scripts/lib/release.mjs), the release-check CLI and the android-build
// action's signing: the build step's keystore handling and the verify step's certificate check.
// The TV signs with the phone's OpenAlgo release key (design section 12), so the apksigner
// outputs are openalgo-mobile's, captured from build-tools 36.1.0 and 37.0.0 on its v0.1.0
// release APK and on copies of it re-signed with two throwaway test certificates (CN=Test a,
// CN=Test b): 36 names a signer "Signer #1", 37 names it by its scheme ("V2 Signer:", "V3.0
// Signer:", "V2 Signer #2:"). The debug-key output and the badging are the TV's own, from CI's
// APK of 57d6a9f.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  badging,
  checkRelease,
  configBadgingLine,
  newestBuildTools,
  normalizeSha,
  PACKAGE,
  RELEASE_CERT_SHA256,
  releaseApkName,
  sha256File,
  sha256Line,
  signerSha,
} from './lib/release.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'release-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
let dirs = 0
const fresh = (name) => {
  const dir = join(scratch, `${name}-${++dirs}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

const RELEASE_HEX = 'fbe50d99daaf519ca4d6686098a670891d3ece512e1344122730f3b80e106355'
const TEST_A = '32097d78c20ddff713acabcd7c134471f2952c79068b351ed559a2231e1cc4b7'
const TEST_B = 'f5c2c39da829d600a4d20a2eff082133bb24340fecb8770e152a7608aaf856b9'
// the Expo template's debug keystore, which CI's debug-key builds carry
const DEBUG_HEX = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c'
const colons = (hex) => hex.toUpperCase().match(/../g).join(':')

// openalgo-mobile v0.1.0's APK, build-tools 36.1.0
const RELEASE_36 = `Signer #1 certificate DN: CN=OpenAlgo Mobile, O=OpenAlgo
Signer #1 certificate SHA-256 digest: ${RELEASE_HEX}
Signer #1 certificate SHA-1 digest: e94e4edce8f335c853b1e8d31c13229a189bd2d7
Signer #1 certificate MD5 digest: 1ac5ca47c0c14ef0f6b41f9277e4c2b6
`
// the same APK, build-tools 37.0.0
const RELEASE_37 = `V2 Signer: certificate DN: CN=OpenAlgo Mobile, O=OpenAlgo
V2 Signer: certificate SHA-256 digest: ${RELEASE_HEX}
V2 Signer: certificate SHA-1 digest: e94e4edce8f335c853b1e8d31c13229a189bd2d7
V2 Signer: certificate MD5 digest: 1ac5ca47c0c14ef0f6b41f9277e4c2b6
`
// re-signed with test certificate a (v1, v2 and v3), build-tools 37.0.0
const TEST_A_37 = `V3.0 Signer: certificate DN: CN=Test a
V3.0 Signer: certificate SHA-256 digest: ${TEST_A}
V3.0 Signer: certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
V3.0 Signer: certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
`
// re-signed with test certificates a and b, build-tools 36.1.0 and 37.0.0
const TWO_36 = `Signer #1 certificate DN: CN=Test a
Signer #1 certificate SHA-256 digest: ${TEST_A}
Signer #1 certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
Signer #1 certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
Signer #2 certificate DN: CN=Test b
Signer #2 certificate SHA-256 digest: ${TEST_B}
Signer #2 certificate SHA-1 digest: c51068ef1f857e55d8fd1208d689db2e2712ef4d
Signer #2 certificate MD5 digest: 5cd53d351c5ed263e202c5e79df1ec9e
`
const TWO_37 = `V2 Signer #1: certificate DN: CN=Test a
V2 Signer #1: certificate SHA-256 digest: ${TEST_A}
V2 Signer #1: certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
V2 Signer #1: certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
V2 Signer #2: certificate DN: CN=Test b
V2 Signer #2: certificate SHA-256 digest: ${TEST_B}
V2 Signer #2: certificate SHA-1 digest: c51068ef1f857e55d8fd1208d689db2e2712ef4d
V2 Signer #2: certificate MD5 digest: 5cd53d351c5ed263e202c5e79df1ec9e
`
// the TV's CI APK of 57d6a9f (debug key), build-tools 37.0.0
const DEBUG_37 = `V2 Signer: certificate DN: CN=Android Debug, OU=Android, O=Unknown, L=Unknown, ST=Unknown, C=US
V2 Signer: certificate SHA-256 digest: ${DEBUG_HEX}
V2 Signer: certificate SHA-1 digest: 5e8f16062ea3cd2c4a0d547876baa6f38cabf625
V2 Signer: certificate MD5 digest: 20f46148b72d8e5e5ca23d37a4f41490
`
// `aapt2 dump badging` on the TV's CI APK of 57d6a9f (its first lines), and the same with a
// later version, as 0.1.1 would be
const BADGING_010 = `package: name='in.openalgo.tv' versionCode='1' versionName='0.1.0' platformBuildVersionName='17' platformBuildVersionCode='37' compileSdkVersion='37' compileSdkVersionCodename='17'
minSdkVersion:'24'
targetSdkVersion:'36'
uses-permission: name='android.permission.INTERNET'
`
const BADGING_011 = BADGING_010.replace("versionCode='1'", "versionCode='2'").replace(
  "versionName='0.1.0'",
  "versionName='0.1.1'",
)

test("the release certificate is the phone's, and the package is the TV's", () => {
  assert.equal(RELEASE_CERT_SHA256, colons(RELEASE_HEX))
  assert.equal(
    RELEASE_CERT_SHA256,
    'FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55',
  )
  assert.equal(PACKAGE, 'in.openalgo.tv')
  // app.config.ts names the same package (design section 12)
  const config = readFileSync(join(root, 'app.config.ts'), 'utf8')
  assert.match(config, /\n {4}package: 'in\.openalgo\.tv',\n/)
})

test('the release asset is openalgo-tv-<version>.apk', () => {
  assert.equal(releaseApkName('0.1.0'), 'openalgo-tv-0.1.0.apk')
})

test('normalizeSha reads colon and bare forms in any case', () => {
  assert.equal(normalizeSha(RELEASE_HEX), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_HEX.toUpperCase()), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_CERT_SHA256), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_CERT_SHA256.toLowerCase()), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(` ${RELEASE_HEX}\n`), RELEASE_CERT_SHA256)
  for (const bad of ['', 'fb:e5', `${RELEASE_HEX}00`, RELEASE_HEX.replace('f', 'g'), undefined]) {
    assert.throws(() => normalizeSha(bad), /SHA-256/, String(bad))
  }
})

test('signerSha reads apksigner output and throws on two signers', () => {
  assert.equal(signerSha(RELEASE_36), RELEASE_CERT_SHA256)
  assert.equal(signerSha(RELEASE_37), RELEASE_CERT_SHA256)
  assert.equal(signerSha(TEST_A_37), colons(TEST_A))
  assert.equal(signerSha(DEBUG_37), colons(DEBUG_HEX))
  assert.throws(() => signerSha(TWO_36), /2 signers/)
  assert.throws(() => signerSha(TWO_37), /2 signers/)
  assert.throws(() => signerSha(''), /no signer/)
  assert.throws(() => signerSha('Verifies\nDOES NOT VERIFY\n'), /no signer/)
})

test('badging reads package, versionName and versionCode', () => {
  assert.deepEqual(badging(BADGING_010), {
    packageName: 'in.openalgo.tv',
    versionName: '0.1.0',
    versionCode: 1,
  })
  assert.deepEqual(badging(BADGING_011), {
    packageName: 'in.openalgo.tv',
    versionName: '0.1.1',
    versionCode: 2,
  })
  assert.throws(() => badging("minSdkVersion:'24'\n"), /package/)
})

test('sha256File is the lower-case hex of the bytes, and sha256Line is the .sha256 asset', async () => {
  const file = join(fresh('hash'), 'a.apk')
  const bytes = Buffer.from('not an apk, only bytes to hash\n')
  writeFileSync(file, bytes)
  const hex = createHash('sha256').update(bytes).digest('hex')
  assert.equal(await sha256File(file), hex)
  // the phone's asset form: 64 hex, two spaces, the file name, a newline
  const asset = sha256Line(hex, 'openalgo-tv-0.1.0.apk')
  assert.equal(asset, `${hex}  openalgo-tv-0.1.0.apk\n`)
  assert.equal(Buffer.byteLength(asset), 64 + 2 + 'openalgo-tv-0.1.0.apk'.length + 1)
})

test('newestBuildTools picks the highest version, numerically', () => {
  const sdk = fresh('sdk')
  for (const v of ['9.0.0', '36.0.0', '36.1.0', '37.0.0', '37.0.0-rc1']) {
    mkdirSync(join(sdk, 'build-tools', v), { recursive: true })
  }
  assert.equal(newestBuildTools(sdk), join(sdk, 'build-tools', '37.0.0'))
  assert.throws(() => newestBuildTools(fresh('empty-sdk')), /build-tools/)
  assert.throws(() => newestBuildTools(undefined), /ANDROID_HOME/)
})

test('checkRelease passes the release certificate, package, version and a higher code', () => {
  const r = checkRelease({
    certs: RELEASE_37,
    badging: BADGING_010,
    version: '0.1.0',
    minVersionCode: 0,
  })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(text, /ok +package in\.openalgo\.tv/)
  assert.match(text, /ok +versionName 0\.1\.0/)
  assert.match(text, /ok +versionCode 1 > 0/)
})

test('checkRelease fails, and names it, on each mismatch', () => {
  const base = { certs: RELEASE_36, badging: BADGING_011, version: '0.1.1', minVersionCode: 1 }
  for (const [change, line] of [
    [{ certs: TEST_A_37 }, /FAIL +certificate 32:09:7D.*expected FB:E5:0D/],
    [{ certs: DEBUG_37 }, /FAIL +certificate FA:C6:17.*expected FB:E5:0D/],
    [{ certs: TWO_37 }, /FAIL +certificate\b.*2 signers/],
    [{ certs: '' }, /FAIL +certificate\b.*no signer/],
    [{ badging: BADGING_011.replace(PACKAGE, 'in.openalgo.mobile') }, /FAIL +package/],
    [{ version: '0.1.2' }, /FAIL +versionName 0\.1\.1, expected 0\.1\.2/],
    [{ minVersionCode: 2 }, /FAIL +versionCode 2, expected more than 2/],
    [{ badging: 'nothing' }, /FAIL +badging/],
  ]) {
    const r = checkRelease({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(change))
    assert.match(r.lines.join('\n'), line)
  }
})

/** An Android SDK whose newest build-tools print the given apksigner and aapt2 outputs. */
function fakeSdk(certs, badge) {
  const sdk = fresh('fake-sdk')
  const tools = (v, c, b) => {
    const dir = join(sdk, 'build-tools', v)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'apksigner.out'), c)
    writeFileSync(join(dir, 'aapt2.out'), b)
    for (const name of ['apksigner', 'aapt2']) {
      writeFileSync(join(dir, name), `#!/bin/sh\ncat "$(dirname "$0")/${name}.out"\n`)
      chmodSync(join(dir, name), 0o755)
    }
  }
  // an older build-tools that would fail every check: the newest one must be the one used
  tools('36.0.0', TWO_36, BADGING_011.replace(PACKAGE, 'in.openalgo.mobile'))
  tools('37.0.0', certs, badge)
  return sdk
}

function releaseCheck(cwd, sdk, args) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'release-check.mjs'), ...args], {
    cwd,
    env: { ...process.env, ANDROID_HOME: sdk },
    encoding: 'utf8',
  })
}

test('release-check writes the APK and its .sha256 to dist-release when every check passes', () => {
  const cwd = fresh('cli-ok')
  const bytes = Buffer.from('a release apk\n')
  writeFileSync(join(cwd, 'openalgo-tv-0.1.0-abcdef0.apk'), bytes)
  const hex = createHash('sha256').update(bytes).digest('hex')
  const r = releaseCheck(cwd, fakeSdk(RELEASE_37, BADGING_010), [
    'openalgo-tv-0.1.0-abcdef0.apk',
    '--version',
    '0.1.0',
    '--min-version-code',
    '0',
  ])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(r.stdout, /ok +package in\.openalgo\.tv/)
  assert.match(r.stdout, /ok +versionCode 1 > 0/)
  assert.match(r.stdout, new RegExp(`SHA-256 ${hex}`))
  const apk = join(cwd, 'dist-release', 'openalgo-tv-0.1.0.apk')
  assert.deepEqual(readFileSync(apk), bytes)
  assert.equal(readFileSync(`${apk}.sha256`, 'utf8'), `${hex}  openalgo-tv-0.1.0.apk\n`)
})

test('release-check exits 1 and writes nothing on a mismatch', () => {
  for (const [certs, badge, args] of [
    // CI's debug-key APK is not a release APK
    [DEBUG_37, BADGING_010, ['--version', '0.1.0', '--min-version-code', '0']],
    [TEST_A_37, BADGING_010, ['--version', '0.1.0', '--min-version-code', '0']],
    [RELEASE_37, BADGING_010, ['--version', '0.1.1', '--min-version-code', '0']],
    [RELEASE_37, BADGING_011, ['--version', '0.1.1', '--min-version-code', '2']],
  ]) {
    const cwd = fresh('cli-fail')
    writeFileSync(join(cwd, 'app-release.apk'), 'bytes')
    const r = releaseCheck(cwd, fakeSdk(certs, badge), ['app-release.apk', ...args])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, /FAIL/)
    assert.equal(existsSync(join(cwd, 'dist-release')), false)
  }
})

test('release-check refuses missing or malformed arguments', () => {
  const cwd = fresh('cli-args')
  writeFileSync(join(cwd, 'app-release.apk'), 'bytes')
  const sdk = fakeSdk(RELEASE_37, BADGING_010)
  for (const args of [
    [],
    ['app-release.apk', '--version', '0.1.0'],
    ['app-release.apk', '--min-version-code', '0'],
    ['app-release.apk', '--version', '0.1.0', '--min-version-code', 'zero'],
    ['missing.apk', '--version', '0.1.0', '--min-version-code', '0'],
  ]) {
    const r = releaseCheck(cwd, sdk, args)
    assert.notEqual(r.status, 0, args.join(' '))
    assert.match(r.stderr, /usage|not found/, args.join(' '))
  }
})

// --- CI: the android-build action's signing steps ---

const ACTION = join(root, '.github', 'actions', 'android-build', 'action.yml')
const BUILD = 'Build release APK'
const VERIFY = 'Verify signature and rename APK'

/** A composite action step's text and its `run: |` script, dedented. */
function actionStep(yaml, name) {
  const start = yaml.indexOf(`    - name: ${name}\n`)
  assert.ok(start >= 0, `the action has a "${name}" step`)
  const rest = yaml.slice(start + 1)
  const end = rest.search(/\n {4}- name: /)
  const text = end < 0 ? rest : rest.slice(0, end + 1)
  const lines = text.split('\n')
  const at = lines.indexOf('      run: |')
  assert.ok(at >= 0, `"${name}" runs a script`)
  const body = []
  for (const line of lines.slice(at + 1)) {
    if (line !== '' && !line.startsWith('        ')) break
    body.push(line.slice(8))
  }
  return { text, run: body.join('\n') }
}

/** Runs a step's script as GitHub's `shell: bash` does. */
function bash(run, cwd, env) {
  return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run], {
    cwd,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  })
}

/** Runs the verify step in a workspace holding a built APK. */
function runVerify({ keystore, expect, certs }) {
  const ws = fresh('workspace')
  writeFileSync(join(ws, 'package.json'), JSON.stringify({ version: '0.1.0' }))
  cpSync(join(root, 'scripts', 'lib', 'release.mjs'), join(ws, 'scripts', 'lib', 'release.mjs'))
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'apk', 'release')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'app-release.apk'), 'apk bytes')
  const summary = join(ws, 'summary.md')
  writeFileSync(summary, '')
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), VERIFY)
  const r = bash(run, ws, {
    ANDROID_HOME: fakeSdk(certs, BADGING_010),
    KEYSTORE: keystore,
    EXPECT_CERT_SHA256: expect,
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_SHA: 'abcdef0123456789',
  })
  const dist = existsSync(join(ws, 'dist')) ? readdirSync(join(ws, 'dist')) : []
  return { ...r, summary: readFileSync(summary, 'utf8'), dist }
}

test('the android-build action takes the keystore inputs and expect-cert-sha256', () => {
  const yaml = readFileSync(ACTION, 'utf8')
  const inputs = yaml.slice(yaml.indexOf('\ninputs:\n'), yaml.indexOf('\nruns:\n'))
  for (const name of [
    'has-keystore',
    'keystore-base64',
    'keystore-password',
    'key-alias',
    'key-password',
    'expect-cert-sha256',
  ]) {
    assert.match(
      inputs,
      new RegExp(`\\n {2}${name}:\\n {4}description: .+\\n {4}required: false\\n`),
    )
  }
  assert.match(inputs, /\n {2}has-keystore:\n(?: {4}.+\n)* {4}default: "false"\n/)
  const { text } = actionStep(yaml, VERIFY)
  assert.match(text, /\n {8}KEYSTORE: \$\{\{ inputs\.has-keystore \}\}\n/)
  assert.match(text, /\n {8}EXPECT_CERT_SHA256: \$\{\{ inputs\.expect-cert-sha256 \}\}\n/)
})

test('the keystore and its passwords reach the build step only, and never GITHUB_ENV', () => {
  const yaml = readFileSync(ACTION, 'utf8')
  const code = yaml
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
  assert.doesNotMatch(code, /GITHUB_ENV|GITHUB_OUTPUT/)
  const steps = code.split(/\n(?= {4}- name: )/).slice(1)
  for (const step of steps) {
    const name = step.match(/^ {4}- name: (.+)\n/)[1]
    for (const input of ['keystore-base64', 'keystore-password', 'key-alias', 'key-password']) {
      assert.equal(
        step.includes(`inputs.${input}`),
        name === BUILD,
        `${name} ${name === BUILD ? 'reads' : 'must not read'} inputs.${input}`,
      )
    }
  }
})

/** Runs the build step with a gradlew that records what it was given. */
function runBuild({ hasKeystore, gradleExit = 0 }) {
  const ws = fresh('build')
  const android = join(ws, 'android')
  mkdirSync(android)
  const temp = fresh('runner-temp')
  const report = join(ws, 'gradle-saw.json')
  writeFileSync(
    join(android, 'gradlew'),
    `#!/bin/sh
node -e '
const fs = require("node:fs")
const p = process.env.OA_KEYSTORE_PATH
fs.writeFileSync(process.argv[1], JSON.stringify({
  args: process.argv.slice(2),
  path: p ?? null,
  bytes: p && fs.existsSync(p) ? fs.readFileSync(p).toString("base64") : null,
  storePassword: process.env.OA_KEYSTORE_PASSWORD ?? null,
  alias: process.env.OA_KEY_ALIAS ?? null,
  keyPassword: process.env.OA_KEY_PASSWORD ?? null,
  leftover: ["KEYSTORE_BASE64", "KEYSTORE_PASSWORD", "KEY_PASSWORD"].filter((k) => k in process.env),
}))' "${report}" "$@"
exit ${gradleExit}
`,
  )
  chmodSync(join(android, 'gradlew'), 0o755)
  // made at run time: no keystore or password is in this file
  const keystore = randomBytes(48)
  const secrets = {
    KEYSTORE_BASE64: keystore.toString('base64'),
    KEYSTORE_PASSWORD: randomBytes(12).toString('hex'),
    KEY_ALIAS: 'alias-for-the-test',
    KEY_PASSWORD: randomBytes(12).toString('hex'),
  }
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), BUILD)
  const r = bash(run, android, {
    HAS_KEYSTORE: hasKeystore,
    ...secrets,
    ABIS: 'armeabi-v7a,arm64-v8a',
    RUNNER_TEMP: temp,
  })
  const saw = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null
  return { ...r, saw, secrets, keystore, temp }
}

test('with the keystore, gradle gets it as OA_ variables and the file is gone after the step', () => {
  const r = runBuild({ hasKeystore: 'true' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(r.saw, 'gradle ran')
  assert.deepEqual(r.saw.args, [
    'assembleRelease',
    '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a',
    '--no-daemon',
  ])
  assert.ok(r.saw.path.startsWith(r.temp), 'the keystore is written under RUNNER_TEMP')
  assert.equal(r.saw.bytes, r.keystore.toString('base64'), 'the decoded keystore')
  assert.equal(r.saw.storePassword, r.secrets.KEYSTORE_PASSWORD)
  assert.equal(r.saw.alias, r.secrets.KEY_ALIAS)
  assert.equal(r.saw.keyPassword, r.secrets.KEY_PASSWORD)
  assert.deepEqual(r.saw.leftover, [], 'the inputs are unset before gradle runs')
  assert.deepEqual(readdirSync(r.temp), [], 'the keystore is deleted')
  for (const value of Object.values(r.secrets)) {
    assert.ok(!(r.stdout + r.stderr).includes(value), 'the step prints no secret')
  }
})

test('the keystore is deleted when gradle fails too', () => {
  const r = runBuild({ hasKeystore: 'true', gradleExit: 1 })
  assert.notEqual(r.status, 0)
  assert.ok(r.saw?.bytes, 'gradle had the keystore')
  assert.deepEqual(readdirSync(r.temp), [])
})

test('without the keystore (a fork pull request) gradle keeps the debug key', () => {
  const r = runBuild({ hasKeystore: 'false' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(r.saw.path, null)
  assert.equal(r.saw.storePassword, null)
  assert.deepEqual(r.saw.leftover, [])
  assert.deepEqual(readdirSync(r.temp), [])
})

test('with the release keystore, the release certificate passes and the summary says so', () => {
  for (const [certs, expect] of [
    [RELEASE_37, RELEASE_CERT_SHA256],
    [RELEASE_36, RELEASE_HEX.toUpperCase()],
  ]) {
    const r = runVerify({ keystore: 'true', expect, certs })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.deepEqual(r.dist, ['openalgo-tv-0.1.0-abcdef0.apk'])
    assert.match(r.summary, /### Android TV APK \(release key\)/)
    assert.match(r.summary, /Signed with the OpenAlgo release key/)
    assert.match(r.summary, new RegExp(`Certificate SHA-256: \`${RELEASE_CERT_SHA256}\``))
    assert.match(r.summary, /Certificate check: matches `expect-cert-sha256`/)
  }
})

test('with the release keystore, another certificate, two signers or no expected one fails', () => {
  for (const [certs, expect, why] of [
    [TEST_A_37, RELEASE_CERT_SHA256, /expected FB:E5:0D/],
    [DEBUG_37, RELEASE_CERT_SHA256, /expected FB:E5:0D/],
    [TWO_37, RELEASE_CERT_SHA256, /2 signers/],
    [TWO_36, RELEASE_CERT_SHA256, /2 signers/],
    [RELEASE_37, '', /expect-cert-sha256 is not set/],
  ]) {
    const r = runVerify({ keystore: 'true', expect, certs })
    assert.notEqual(r.status, 0, `${why}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, why)
    assert.deepEqual(r.dist, [], 'no APK is renamed into dist/')
  }
})

test('without the keystore the APK keeps -debugkey and the summary names the debug key', () => {
  for (const certs of [DEBUG_37, DEBUG_37.replaceAll('V2 Signer:', 'Signer #1')]) {
    const r = runVerify({ keystore: 'false', expect: RELEASE_CERT_SHA256, certs })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.deepEqual(r.dist, ['openalgo-tv-0.1.0-abcdef0-debugkey.apk'])
    assert.match(r.summary, /### Android TV APK \(debug key\)/)
    assert.match(r.summary, /signed with the debug key/)
    assert.match(r.summary, new RegExp(`Certificate SHA-256: \`${colons(DEBUG_HEX)}\``))
    assert.doesNotMatch(r.summary, /Certificate check/)
  }
})

/** A workflow's job, from its key to the next job's. */
function job(yaml, name) {
  const start = yaml.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the workflow has a ${name} job`)
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

test("CI's android-tv job passes the release secrets and expects RELEASE_CERT_SHA256", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const tv = job(ci, 'android-tv')
  const m = tv.match(/\n {10}expect-cert-sha256: "([^"]*)"\n/)
  assert.ok(m, 'the android-tv job passes expect-cert-sha256')
  assert.equal(m[1], RELEASE_CERT_SHA256)
  // a composite action cannot read secrets, and a fork's pull request gets none
  assert.match(tv, /\n {10}HAS_KEYSTORE: \$\{\{ secrets\.ANDROID_KEYSTORE_BASE64 != '' \}\}\n/)
  assert.match(tv, /\n {10}has-keystore: \$\{\{ env\.HAS_KEYSTORE \}\}\n/)
  for (const [input, secret] of [
    ['keystore-base64', 'ANDROID_KEYSTORE_BASE64'],
    ['keystore-password', 'ANDROID_KEYSTORE_PASSWORD'],
    ['key-alias', 'ANDROID_KEY_ALIAS'],
    ['key-password', 'ANDROID_KEY_PASSWORD'],
  ]) {
    assert.match(tv, new RegExp(`\\n {10}${input}: \\$\\{\\{ secrets\\.${secret} \\}\\}\\n`))
  }
  assert.match(tv, /\n {10}artifact: android-tv-apk\n/)
  // the secrets are passed to the action only
  assert.equal(ci.match(/secrets\./g).length, 5)
})

// --- CI: the android-build action's APK check (0.1.1's first CI run) ---
// The check wanted a fixed "versionCode='1' versionName='0.1.0'", so the APK 0.1.1 built (version
// code 2) failed it. It now wants what the app's config builds, as `expo config` resolves it.

const DECLARES = 'Check what the APK declares'
/** `npx expo config --json --type public`, as much of it as the check reads. */
const expoConfig = (version, versionCode) =>
  JSON.stringify({
    name: 'OpenAlgo TV',
    version,
    android: { package: PACKAGE, versionCode, allowBackup: false },
  })

test("configBadgingLine is the start of badging's package line for the APK the app's config builds", () => {
  const line = configBadgingLine(JSON.parse(expoConfig('0.1.1', 2)))
  assert.equal(line, "package: name='in.openalgo.tv' versionCode='2' versionName='0.1.1'")
  assert.ok(BADGING_011.includes(line))
  assert.ok(!BADGING_010.includes(line))
  for (const bad of [
    {},
    { version: '0.1.1', android: { package: PACKAGE } },
    { version: '0.1.1', android: { package: PACKAGE, versionCode: '2' } },
    { android: { package: PACKAGE, versionCode: 2 } },
    { version: '0.1.1', android: { versionCode: 2 } },
  ]) {
    assert.throws(() => configBadgingLine(bad), /config/, JSON.stringify(bad))
  }
})

/** Runs the APK check step on an APK whose badging is `badge`, with `config` the app's config. */
function runDeclares({ badge, config }) {
  const ws = fresh('declares')
  cpSync(join(root, 'scripts', 'lib', 'release.mjs'), join(ws, 'scripts', 'lib', 'release.mjs'))
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'apk', 'release')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'app-release.apk'), 'apk bytes')
  // aapt2 badging and xmltree, unzip's listing and expo's config, as a TV APK has them
  const sdk = fresh('declares-sdk')
  const tools = join(sdk, 'build-tools', '37.0.0')
  mkdirSync(tools, { recursive: true })
  writeFileSync(
    join(tools, 'badging.out'),
    `${badge}leanback-launchable-activity: name='in.openalgo.tv.MainActivity'\\napplication: label='OpenAlgo TV' banner='res/banner.png'\\n`.replaceAll(
      '\\n',
      '\n',
    ),
  )
  writeFileSync(
    join(tools, 'manifest.out'),
    [
      'E: uses-feature (line=10)',
      '  A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.software.leanback" (Raw: "android.software.leanback")',
      '  A: http://schemas.android.com/apk/res/android:required(0x0101028e)=true',
      'E: uses-feature (line=11)',
      '  A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.hardware.touchscreen" (Raw: "android.hardware.touchscreen")',
      '  A: http://schemas.android.com/apk/res/android:required(0x0101028e)=false',
      '',
    ].join('\n'),
  )
  writeFileSync(
    join(tools, 'aapt2'),
    '#!/bin/sh\nif [ "$2" = badging ]; then cat "$(dirname "$0")/badging.out"; else cat "$(dirname "$0")/manifest.out"; fi\n',
  )
  chmodSync(join(tools, 'aapt2'), 0o755)
  const bin = fresh('declares-bin')
  writeFileSync(
    join(bin, 'unzip'),
    `#!/bin/sh\nprintf '%s\\n' ${[
      'lib/armeabi-v7a/libhermesvm.so',
      'lib/arm64-v8a/libhermesvm.so',
      'assets/www.bundle/675eba3f.html',
      'assets/www.bundle/chart-runtime/openscript-0.9.0.js',
    ]
      .map((f) => `'  100  2026-12-03 00:00   ${f}'`)
      .join(' ')}\n`,
  )
  writeFileSync(
    join(bin, 'npx'),
    `#!/bin/sh\n[ "$*" = "expo config --json --type public" ] || exit 3\ncat <<'JSON'\n${config}\nJSON\n`,
  )
  for (const name of ['unzip', 'npx']) chmodSync(join(bin, name), 0o755)
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), DECLARES)
  return bash(run, ws, {
    PATH: `${bin}:${process.env.PATH}`,
    ANDROID_HOME: sdk,
    RUNNER_TEMP: fresh('declares-temp'),
  })
}

test("CI's APK check wants the package, version and version code the app's config gives, never a fixed one", () => {
  const ok = runDeclares({ badge: BADGING_011, config: expoConfig('0.1.1', 2) })
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.doesNotMatch(ok.stdout, /::error::/)
  // 0.1.0's APK under 0.1.1's config, and 0.1.1's under 0.1.0's: each fails, naming the check
  for (const [badge, config] of [
    [BADGING_010, expoConfig('0.1.1', 2)],
    [BADGING_011, expoConfig('0.1.0', 1)],
  ]) {
    const r = runDeclares({ badge, config })
    assert.notEqual(r.status, 0)
    assert.match(r.stdout, /::error::APK check failed: package, version name and version code/)
  }
  // a config expo cannot give stops the check
  const broken = runDeclares({ badge: BADGING_011, config: '{}' })
  assert.notEqual(broken.status, 0)
  // the action names no version of its own
  assert.doesNotMatch(readFileSync(ACTION, 'utf8'), /versionCode='\d|versionName='\d/)
})
