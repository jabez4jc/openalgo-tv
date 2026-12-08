// The release helpers (scripts/lib/release.mjs), the release-check CLI and the android-build
// action's signing: the build step's keystore handling and the verify step's certificate check.
// The TV signs with the phone's OpenAlgo release key (design section 12), so the apksigner
// outputs are openalgo-mobile's, captured from build-tools 36.1.0 and 37.0.0 on its v0.1.0
// release APK and on copies of it re-signed with two throwaway test certificates (CN=Test a,
// CN=Test b): 36 names a signer "Signer #1", 37 names it by its scheme ("V2 Signer:", "V3.0
// Signer:", "V2 Signer #2:"). The debug-key output and the badging are the TV's own, from CI's
// APK of 57d6a9f. The Google Play App Bundle's (0.1.2) are the phone's (openalgo-mobile 8d9d58e):
// keytool and jarsigner from JDK 17.0.18 and bundletool 1.18.3 on a bundle bundletool built and
// jarsigner signed, as AGP signs one, with two more throwaway certificates. The TV's manifest is
// bundletool's dump of the AAB CI built for 0.1.2.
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
import { crc32 } from 'node:zlib'
import {
  badging,
  bundleLibAlignment,
  bundleManifest,
  check16k,
  checkBundle,
  checkRelease,
  configBadgingLine,
  configVersion,
  elf16kProblem,
  elfSegments,
  jarSignerSha,
  jarVerified,
  newestBuildTools,
  normalizeSha,
  PACKAGE,
  PLAY_MIN_TARGET_SDK,
  RELEASE_CERT_SHA256,
  releaseApkName,
  sha256File,
  sha256Line,
  signerSha,
  tvManifest,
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
const BUILD = 'Build release APK and AAB'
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
function runBuild({ hasKeystore, gradleExit = 0, aab }) {
  const ws = fresh('build')
  const android = join(ws, 'android')
  mkdirSync(android)
  const temp = fresh('runner-temp')
  const report = join(ws, 'gradle-saw.json')
  const runs = join(ws, 'gradle-runs.log')
  writeFileSync(
    join(android, 'gradlew'),
    `#!/bin/sh
echo "$*" >> "${runs}"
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
    ...(aab === undefined ? {} : { AAB: aab }),
  })
  const saw = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null
  const gradleRuns = existsSync(runs) ? readFileSync(runs, 'utf8').split('\n').filter(Boolean) : []
  return { ...r, saw, secrets, keystore, temp, gradleRuns }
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

test('configVersion is the package, version name and version code the app config builds', () => {
  assert.deepEqual(configVersion(JSON.parse(expoConfig('0.1.2', 3))), {
    packageName: PACKAGE,
    versionName: '0.1.2',
    versionCode: 3,
  })
  assert.throws(() => configVersion({ version: '0.1.2', android: { package: PACKAGE } }), /config/)
})

// --- CI: the android-build action's build step, with and without the App Bundle ---

test('with aab "true" one Gradle run builds the APK and then the AAB, with the same key and ABIs', () => {
  const r = runBuild({ hasKeystore: 'true', aab: 'true' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(r.saw.args, [
    'assembleRelease',
    'bundleRelease',
    '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a',
    '--no-daemon',
  ])
  assert.equal(r.gradleRuns.length, 1, 'one Gradle run: the TV has no Play-only config')
  assert.equal(r.saw.bytes, r.keystore.toString('base64'), 'the AAB is signed with the keystore')
  assert.deepEqual(r.saw.leftover, [])
  assert.deepEqual(readdirSync(r.temp), [], 'the keystore is deleted')
  // without aab, or with anything but "true", the APK alone
  for (const aab of [undefined, 'false', '']) {
    const apk = runBuild({ hasKeystore: 'false', aab })
    assert.equal(apk.status, 0, apk.stdout + apk.stderr)
    assert.deepEqual(apk.saw.args, [
      'assembleRelease',
      '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a',
      '--no-daemon',
    ])
  }
})

// --- The Google Play App Bundle (0.1.2) ---

/** A zip of stored entries, as an AAB or a bundletool .apks set is read here. */
function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, data] of Object.entries(entries)) {
    const n = Buffer.from(name)
    const d = Buffer.from(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(33, 12) // 1 Jan 1980
    local.writeUInt32LE(crc32(d), 14)
    local.writeUInt32LE(d.length, 18)
    local.writeUInt32LE(d.length, 22)
    local.writeUInt16LE(n.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(33, 14)
    central.writeUInt32LE(crc32(d), 16)
    central.writeUInt32LE(d.length, 20)
    central.writeUInt32LE(d.length, 24)
    central.writeUInt16LE(n.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, n, d)
    centrals.push(central, n)
    offset += 30 + n.length + d.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

// keytool -printcert -jarfile, on the bundle signed by test certificate a, then by b over it
const AAB_A = '8db735150c744c710b3050d7457c6c95d872d51ff4b1040d62aeb13deb93bd7b'
const AAB_B = '2cd027d2833b0f4c6cf2ad7d37a1eac7889e9e12fede1010dc15e2f1f1007411'
const certBlock = (n, cn, sha1, sha256) => `Signer #${n}:

Certificate #1:
Owner: ${cn}
Issuer: ${cn}
Serial number: 32b5bdfc5c2c837b
Valid from: Thu Dec 03 14:01:40 IST 2026 until: Mon Apr 20 14:01:40 IST 2054
Certificate fingerprints:
\t SHA1: ${sha1}
\t SHA256: ${sha256}
Signature algorithm name: SHA256withRSA
Subject Public Key Algorithm: 2048-bit RSA key
Version: 3

Extensions: 

#1: ObjectId: 2.5.29.14 Criticality=false
SubjectKeyIdentifier [
KeyIdentifier [
0000: 20 03 A7 C4 43 9D FF D3   C0 12 F3 6E 04 B2 71 7D   ...C......n..q.
0010: D3 06 27 D6                                        ..'.
]
]

`
const KEYTOOL_A = certBlock(
  1,
  'CN=Test a',
  '68:92:0B:03:8D:75:8E:F6:30:99:19:25:F6:16:EE:23:26:47:28:08',
  colons(AAB_A),
)
const KEYTOOL_AB = `${certBlock(1, 'CN=Test b', '94:55:F4:DB:89:A9:B6:46:30:A1:81:BE:E0:C5:E1:2A:A2:D0:A8:74', colons(AAB_B))}\n${certBlock(2, 'CN=Test a', '68:92:0B:03:8D:75:8E:F6:30:99:19:25:F6:16:EE:23:26:47:28:08', colons(AAB_A))}`
// the same output for a bundle signed with the release key
const KEYTOOL_RELEASE = certBlock(
  1,
  'CN=OpenAlgo Mobile, O=OpenAlgo',
  'E9:4E:4E:DC:E8:F3:35:C8:53:B1:E8:D3:1C:13:22:9A:18:9B:D2:D7',
  RELEASE_CERT_SHA256,
)
const KEYTOOL_UNSIGNED = 'Not a signed jar file\n'
// keytool exits 0 here too
const KEYTOOL_TAMPERED =
  'keytool error: java.lang.SecurityException: SHA-256 digest error for base/assets/app.config\n'

// jarsigner -verify: signed, unsigned, an entry added after signing, an entry changed (exit 1)
const JARSIGNER_OK = `
jar verified.

Warning: 
This jar contains entries whose certificate chain is invalid. Reason: PKIX path building failed: sun.security.provider.certpath.SunCertPathBuilderException: unable to find valid certification path to requested target
This jar contains entries whose signer certificate is self-signed.
This jar contains signatures that do not include a timestamp. Without a timestamp, users may not be able to validate this jar after any of the signer certificates expire (as early as 2054-04-20).

Re-run with the -verbose and -certs options for more details.
`
const JARSIGNER_UNSIGNED = '\nno manifest.\n\njar is unsigned.\n'
const JARSIGNER_ADDED = JARSIGNER_OK.replace(
  'Warning: \n',
  'Warning: \nThis jar contains unsigned entries which have not been integrity-checked. \n',
)
const JARSIGNER_TAMPERED =
  'jarsigner: java.lang.SecurityException: SHA-256 digest error for base/assets/app.config\n'

// bundletool 1.18.3's dump manifest --bundle=... (the base module's) of CI's AAB for 0.1.2, version
// code 3 (run 47989968212, PR #5 at 22bdfe4), as it prints it
const MANIFEST_012 = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" android:compileSdkVersion="37" android:compileSdkVersionCodename="17" android:versionCode="3" android:versionName="0.1.2" package="in.openalgo.tv" platformBuildVersionCode="37" platformBuildVersionName="17">
      
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>
      
  <uses-permission android:name="android.permission.INTERNET"/>
      
  <uses-permission android:name="android.permission.VIBRATE"/>
      
  <uses-feature android:name="android.hardware.touchscreen" android:required="false"/>
      
  <uses-feature android:name="android.hardware.faketouch" android:required="false"/>
      
  <uses-feature android:name="android.software.leanback" android:required="true"/>
      
  <queries>
            
    <intent>
                  
      <action android:name="android.intent.action.VIEW"/>
                  
      <category android:name="android.intent.category.BROWSABLE"/>
                  
      <data android:scheme="https"/>
              
    </intent>
            
        
    <intent>
                  
      <action android:name="android.intent.action.OPEN_DOCUMENT_TREE"/>
              
    </intent>
            
    <intent>
                  
            
      <action android:name="android.intent.action.VIEW"/>
                  
      <data android:mimeType="*/*"/>
              
    </intent>
            
    <intent>
                  
            
      <action android:name="android.support.customtabs.action.CustomTabsService"/>
              
    </intent>
        
  </queries>
      
  <uses-permission android:name="android.permission.USE_BIOMETRIC"/>
   
    
  <uses-permission android:name="android.permission.USE_FINGERPRINT"/>
      
  <permission android:name="in.openalgo.tv.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" android:protectionLevel="0x00000002"/>
      
  <uses-permission android:name="in.openalgo.tv.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"/>
      
  <uses-permission android:name="com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE"/>
      
  <application android:allowBackup="false" android:appComponentFactory="androidx.core.app.CoreComponentFactory" android:banner="@drawable/tv_banner" android:enableOnBackInvokedCallback="false" android:extractNativeLibs="false" android:gwpAsanMode="0" android:icon="@mipmap/ic_launcher" android:label="@string/app_name" android:name="in.openalgo.tv.MainApplication" android:roundIcon="@mipmap/ic_launcher_round" android:supportsRtl="true" android:theme="@style/AppTheme" android:usesCleartextTraffic="true">
            
    <meta-data android:name="expo.modules.updates.ENABLED" android:value="false"/>
            
    <meta-data android:name="expo.modules.updates.ENABLE_BSDIFF_PATCH_SUPPORT" android:value="true"/>
            
    <meta-data android:name="expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH" android:value="ALWAYS"/>
            
    <meta-data android:name="expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS" android:value="0"/>
            
    <activity android:configChanges="0x80000fb0" android:exported="true" android:launchMode="2" android:name="in.openalgo.tv.MainActivity" android:theme="@style/Theme.App.SplashScreen" android:windowSoftInputMode="0x00000010">
                  
      <intent-filter>
                        
        <action android:name="android.intent.action.MAIN"/>
                        
        <category android:name="android.intent.category.LAUNCHER"/>
                        
        <category android:name="android.intent.category.LEANBACK_LAUNCHER"/>
                    
      </intent-filter>
                  
      <intent-filter>
                        
        <action android:name="android.intent.action.VIEW"/>
                        
        <category android:name="android.intent.category.DEFAULT"/>
                        
        <category android:name="android.intent.category.BROWSABLE"/>
                        
        <data android:scheme="openalgo-tv"/>
                    
      </intent-filter>
              
    </activity>
            
    <meta-data android:name="org.unimodules.core.AppLoader#react-native-headless" android:value="expo.modules.adapters.react.apploader.RNHeadlessAppLoader"/>
            
    <meta-data android:name="com.facebook.soloader.enabled" android:value="true"/>
            
    <provider android:authorities="in.openalgo.tv.FileSystemFileProvider" android:exported="false" android:grantUriPermissions="true" android:name="expo.modules.filesystem.FileSystemFileProvider">
                  
      <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_system_provider_paths"/>
              
    </provider>
            
    <activity android:exported="false" android:launchMode="1" android:name="expo.modules.webbrowser.BrowserProxyActivity" android:taskAffinity=".webContainer" android:theme="@android:style/Theme.Translucent.NoTitleBar"/>
            
    <uses-library android:name="androidx.window.extensions" android:required="false"/>
            
    <uses-library android:name="androidx.window.sidecar" android:required="false"/>
            
    <provider android:authorities="in.openalgo.tv.androidx-startup" android:exported="false" android:name="androidx.startup.InitializationProvider">
                  
      <meta-data android:name="androidx.emoji2.text.EmojiCompatInitializer" android:value="androidx.startup"/>
                  
      <meta-data android:name="androidx.lifecycle.ProcessLifecycleInitializer" android:value="androidx.startup"/>
                  
      <meta-data android:name="androidx.profileinstaller.ProfileInstallerInitializer" android:value="androidx.startup"/>
              
    </provider>
            
    <receiver android:directBootAware="false" android:enabled="true" android:exported="true" android:name="androidx.profileinstaller.ProfileInstallReceiver" android:permission="android.permission.DUMP">
                  
      <intent-filter>
                        
        <action android:name="androidx.profileinstaller.action.INSTALL_PROFILE"/>
                    
      </intent-filter>
                  
      <intent-filter>
                        
        <action android:name="androidx.profileinstaller.action.SKIP_FILE"/>
                    
      </intent-filter>
                  
      <intent-filter>
                        
        <action android:name="androidx.profileinstaller.action.SAVE_PROFILE"/>
                    
      </intent-filter>
                  
      <intent-filter>
                        
        <action android:name="androidx.profileinstaller.action.BENCHMARK_OPERATION"/>
                    
      </intent-filter>
              
    </receiver>
        
  </application>
  
</manifest>
`
// bundletool dump config --bundle=..., with 16 KB, 4 KB and no native library alignment
const CONFIG_16K = `{
  "bundletool": {
    "version": "1.18.3"
  },
  "optimizations": {
    "uncompressNativeLibraries": {
      "enabled": true,
      "alignment": "PAGE_ALIGNMENT_16K"
    }
  }
}
`
const CONFIG_4K = CONFIG_16K.replace('PAGE_ALIGNMENT_16K', 'PAGE_ALIGNMENT_4K')
const CONFIG_NONE = `{
  "bundletool": {
    "version": "1.18.3"
  }
}
`

const PT_LOAD = 1
const PT_GNU_RELRO = 0x6474e552
/** An ELF shared library's header and program headers, each [type, vaddr, memsz, align]. */
function elf(bits, phdrs) {
  const eh = bits === 64 ? 64 : 52
  const ph = bits === 64 ? 56 : 32
  const b = Buffer.alloc(eh + ph * phdrs.length)
  b.write('\x7fELF', 0, 'latin1')
  b[4] = bits === 64 ? 2 : 1
  b[5] = 1 // little-endian
  b[6] = 1
  b.writeUInt16LE(3, 16) // ET_DYN
  if (bits === 64) {
    b.writeBigUInt64LE(BigInt(eh), 0x20)
    b.writeUInt16LE(ph, 0x36)
    b.writeUInt16LE(phdrs.length, 0x38)
  } else {
    b.writeUInt32LE(eh, 0x1c)
    b.writeUInt16LE(ph, 0x2a)
    b.writeUInt16LE(phdrs.length, 0x2c)
  }
  phdrs.forEach(([type, vaddr, memsz, align], i) => {
    const o = eh + i * ph
    b.writeUInt32LE(type, o)
    if (bits === 64) {
      b.writeBigUInt64LE(BigInt(vaddr), o + 0x10)
      b.writeBigUInt64LE(BigInt(memsz), o + 0x28)
      b.writeBigUInt64LE(BigInt(align), o + 0x30)
    } else {
      b.writeUInt32LE(vaddr, o + 8)
      b.writeUInt32LE(memsz, o + 0x14)
      b.writeUInt32LE(align, o + 0x1c)
    }
  })
  return b
}
// llvm-readelf -Wl on NDK r27.1's libc++_shared.so: arm64-v8a at 16 KB, armeabi-v7a at 4 KB
const LIBCXX_ARM64 = elf(64, [
  [PT_LOAD, 0x0, 0x09aca8, 0x4000],
  [PT_LOAD, 0x09ecb0, 0x096640, 0x4000],
  [PT_LOAD, 0x1392f0, 0x009d10, 0x4000],
  [PT_LOAD, 0x146e40, 0x007d10, 0x4000],
  [PT_GNU_RELRO, 0x1392f0, 0x009d10, 0x1],
])
const LIBCXX_ARMV7 = elf(32, [
  [PT_LOAD, 0x0, 0x6961d, 0x1000],
  [PT_LOAD, 0x6a620, 0x664c0, 0x1000],
  [PT_LOAD, 0xd1ae0, 0x05520, 0x1000],
  [PT_LOAD, 0xd7988, 0x05931, 0x1000],
  [PT_GNU_RELRO, 0xd1ae0, 0x05520, 0x1],
])
// Google's RELRO examples (developer.android.com/guide/practices/page-sizes): 1 is not
// compliant, 2 ends on a 16 KB page, 3 has no RELRO, 4 fills its LOAD segment
const RELRO_EX1 = elf(64, [
  [PT_LOAD, 0x0, 0x0cfaf0, 0x4000],
  [PT_LOAD, 0xdfaf0, 0x04510, 0x4000],
  [PT_GNU_RELRO, 0xdfaf0, 0x01510, 0x1],
])
const RELRO_EX2 = elf(64, [
  [PT_LOAD, 0x0, 0x0cfaf0, 0x4000],
  [PT_LOAD, 0xdfaf0, 0x03510, 0x4000],
  [PT_GNU_RELRO, 0xdfaf0, 0x00510, 0x1],
])
const RELRO_EX3 = elf(64, [
  [PT_LOAD, 0x0, 0x000680, 0x4000],
  [PT_LOAD, 0x4680, 0x0001d8, 0x4000],
])
const RELRO_EX4 = elf(64, [
  [PT_LOAD, 0x0, 0x000680, 0x4000],
  [PT_LOAD, 0x4680, 0x000980, 0x4000],
  [PT_GNU_RELRO, 0x4680, 0x000980, 0x1],
])
const LOAD_4K = elf(64, [
  [PT_LOAD, 0x0, 0x1000, 0x1000],
  [PT_LOAD, 0x2000, 0x0500, 0x1000],
])

test("Play's target SDK floor, and the TV builds at it", () => {
  // developer.android.com/google/play/requirements/target-sdk: from 31 Aug 2026 new apps and
  // updates target Android 16 (API level 36) or higher
  assert.equal(PLAY_MIN_TARGET_SDK, 36)
  // app.config.ts sets no SDK level, so the TV targets react-native-tvos's (CI's AAB check reads
  // the built bundle's)
  const config = readFileSync(join(root, 'app.config.ts'), 'utf8')
  assert.doesNotMatch(config, /targetSdk|compileSdk/)
  const versions = readFileSync(
    join(root, 'node_modules', 'react-native', 'gradle', 'libs.versions.toml'),
    'utf8',
  )
  const target = Number(versions.match(/^targetSdk = "(\d+)"$/m)?.[1])
  assert.ok(target >= PLAY_MIN_TARGET_SDK, `react-native-tvos targets ${target}`)
})

test('jarSignerSha reads the one signer from keytool and throws on none or two', () => {
  assert.equal(jarSignerSha(KEYTOOL_A), colons(AAB_A))
  assert.equal(jarSignerSha(KEYTOOL_RELEASE), RELEASE_CERT_SHA256)
  assert.throws(() => jarSignerSha(KEYTOOL_AB), /2 signers/)
  assert.throws(() => jarSignerSha(KEYTOOL_UNSIGNED), /no signer/)
  assert.throws(() => jarSignerSha(KEYTOOL_TAMPERED), /digest error/)
  assert.throws(() => jarSignerSha(''), /no signer/)
})

test('jarVerified passes a verified jar only: unsigned, partly signed or changed fail', () => {
  assert.equal(jarVerified(JARSIGNER_OK), true)
  assert.throws(() => jarVerified(JARSIGNER_UNSIGNED), /not verified/)
  assert.throws(() => jarVerified(JARSIGNER_ADDED), /unsigned entries/)
  assert.throws(() => jarVerified(JARSIGNER_TAMPERED), /digest error/)
  assert.throws(() => jarVerified(''), /not verified/)
})

test('bundleManifest reads package, versions and SDKs from bundletool dump manifest', () => {
  assert.deepEqual(bundleManifest(MANIFEST_012), {
    packageName: 'in.openalgo.tv',
    versionName: '0.1.2',
    versionCode: 3,
    minSdk: 24,
    targetSdk: 36,
  })
  assert.throws(() => bundleManifest(''), /manifest/)
  assert.throws(
    () => bundleManifest(MANIFEST_012.replace(/ android:versionCode="3"/, '')),
    /versionCode/,
  )
  assert.throws(
    () => bundleManifest(MANIFEST_012.replace(/ android:targetSdkVersion="36"/, '')),
    /targetSdk/,
  )
})

// What Play's review of a TV app reads in the manifest, changed one at a time
const LEANBACK_LINE =
  '  <uses-feature android:name="android.software.leanback" android:required="true"/>\n'
const TOUCH_LINE =
  '  <uses-feature android:name="android.hardware.touchscreen" android:required="false"/>\n'
const LEANBACK_LAUNCHER_LINE =
  '        <category android:name="android.intent.category.LEANBACK_LAUNCHER"/>\n'
const BANNER = ' android:banner="@drawable/tv_banner"'
const TV = {
  leanbackOff: MANIFEST_012.replace(LEANBACK_LINE, LEANBACK_LINE.replace('"true"', '"false"')),
  leanbackGone: MANIFEST_012.replace(LEANBACK_LINE, ''),
  // android:required left out is true, Android's default
  leanbackDefault: MANIFEST_012.replace(
    LEANBACK_LINE,
    LEANBACK_LINE.replace(' android:required="true"', ''),
  ),
  touchRequired: MANIFEST_012.replace(TOUCH_LINE, TOUCH_LINE.replace('"false"', '"true"')),
  touchGone: MANIFEST_012.replace(TOUCH_LINE, ''),
  noLeanbackLauncher: MANIFEST_012.replace(LEANBACK_LAUNCHER_LINE, ''),
  // LEANBACK_LAUNCHER in a filter that is not the launch one (no MAIN), or on a service
  launcherNotMain: MANIFEST_012.replace(
    '        <action android:name="android.intent.action.MAIN"/>\n',
    '        <action android:name="android.intent.action.VIEW"/>\n',
  ),
  launcherOnService: MANIFEST_012.replace(LEANBACK_LAUNCHER_LINE, '').replace(
    '  </application>',
    `    <service android:name="in.openalgo.tv.Other">\n      <intent-filter>\n        <action android:name="android.intent.action.MAIN"/>\n${LEANBACK_LAUNCHER_LINE}      </intent-filter>\n    </service>\n  </application>`,
  ),
  noBanner: MANIFEST_012.replace(BANNER, ''),
  bannerOnActivity: MANIFEST_012.replace(BANNER, '').replace(
    ' android:name="in.openalgo.tv.MainActivity"',
    `${BANNER} android:name="in.openalgo.tv.MainActivity"`,
  ),
  alias: MANIFEST_012.replace(LEANBACK_LAUNCHER_LINE, '').replace(
    '  </application>',
    `    <activity-alias android:name="in.openalgo.tv.TvLauncher" android:targetActivity="in.openalgo.tv.MainActivity">\n      <intent-filter>\n        <action android:name="android.intent.action.MAIN"/>\n${LEANBACK_LAUNCHER_LINE}      </intent-filter>\n    </activity-alias>\n  </application>`,
  ),
}

test("tvManifest reads what Play's TV review reads: the features, the TV launcher and its banner", () => {
  // each variant is the capture with its one change made
  for (const [name, manifest] of Object.entries(TV)) assert.notEqual(manifest, MANIFEST_012, name)
  assert.deepEqual(tvManifest(MANIFEST_012), {
    leanback: true,
    touchscreen: false,
    launcher: 'in.openalgo.tv.MainActivity',
    banner: { value: '@drawable/tv_banner', on: 'the application' },
  })
  assert.equal(tvManifest(TV.leanbackOff).leanback, false)
  assert.equal(tvManifest(TV.leanbackGone).leanback, null)
  assert.equal(tvManifest(TV.leanbackDefault).leanback, true)
  assert.equal(tvManifest(TV.touchRequired).touchscreen, true)
  assert.equal(tvManifest(TV.touchGone).touchscreen, null)
  assert.equal(tvManifest(TV.noLeanbackLauncher).launcher, null)
  assert.equal(tvManifest(TV.launcherNotMain).launcher, null)
  assert.equal(tvManifest(TV.launcherOnService).launcher, null)
  assert.equal(tvManifest(TV.alias).launcher, 'in.openalgo.tv.TvLauncher')
  assert.equal(tvManifest(TV.noBanner).banner, null)
  assert.deepEqual(tvManifest(TV.bannerOnActivity).banner, {
    value: '@drawable/tv_banner',
    on: 'in.openalgo.tv.MainActivity',
  })
  assert.deepEqual(tvManifest(''), {
    leanback: null,
    touchscreen: null,
    launcher: null,
    banner: null,
  })
})

test('bundleLibAlignment reads the uncompressed native library alignment', () => {
  assert.deepEqual(bundleLibAlignment(CONFIG_16K), {
    uncompressed: true,
    alignment: 'PAGE_ALIGNMENT_16K',
  })
  assert.deepEqual(bundleLibAlignment(CONFIG_4K), {
    uncompressed: true,
    alignment: 'PAGE_ALIGNMENT_4K',
  })
  assert.deepEqual(bundleLibAlignment(CONFIG_NONE), { uncompressed: false, alignment: null })
  assert.throws(() => bundleLibAlignment('[BT:1.18.3] Error: not a bundle'), /bundle config/)
})

test('elfSegments reads LOAD and GNU_RELRO from 64- and 32-bit libraries', () => {
  assert.deepEqual(elfSegments(LIBCXX_ARM64), {
    bits: 64,
    loads: [
      { vaddr: 0x0, memsz: 0x09aca8, align: 0x4000 },
      { vaddr: 0x09ecb0, memsz: 0x096640, align: 0x4000 },
      { vaddr: 0x1392f0, memsz: 0x009d10, align: 0x4000 },
      { vaddr: 0x146e40, memsz: 0x007d10, align: 0x4000 },
    ],
    relros: [{ vaddr: 0x1392f0, memsz: 0x009d10 }],
  })
  const v7 = elfSegments(LIBCXX_ARMV7)
  assert.equal(v7.bits, 32)
  assert.deepEqual(
    v7.loads.map((l) => l.align),
    [0x1000, 0x1000, 0x1000, 0x1000],
  )
  assert.throws(() => elfSegments(Buffer.from('not an elf file at all, only bytes')), /not an ELF/)
  const big = Buffer.from(LIBCXX_ARM64)
  big[5] = 2
  assert.throws(() => elfSegments(big), /little-endian/)
  assert.throws(() => elfSegments(LIBCXX_ARM64.subarray(0, 100)), /truncated/)
})

test("elf16kProblem: Google's LOAD and RELRO rules", () => {
  for (const ok of [LIBCXX_ARM64, RELRO_EX2, RELRO_EX3, RELRO_EX4]) {
    assert.equal(elf16kProblem(elfSegments(ok)), null)
  }
  assert.match(elf16kProblem(elfSegments(LOAD_4K)), /LOAD segment aligned to 0x1000, below 0x4000/)
  assert.match(elf16kProblem(elfSegments(LIBCXX_ARMV7)), /0x1000/)
  assert.match(
    elf16kProblem(elfSegments(RELRO_EX1)),
    /GNU_RELRO ends at 0xe1000, inside a 16 KB page that writable data in its LOAD segment shares/,
  )
  assert.match(elf16kProblem(elfSegments(elf(64, []))), /no LOAD segment/)
})

const LIBS = [
  { path: 'base/lib/arm64-v8a/libc++_shared.so', bytes: LIBCXX_ARM64 },
  { path: 'base/lib/arm64-v8a/libhermes.so', bytes: RELRO_EX4 },
  { path: 'base/lib/armeabi-v7a/libc++_shared.so', bytes: LIBCXX_ARMV7 },
  { path: 'base/lib/armeabi-v7a/libhermes.so', bytes: LIBCXX_ARMV7 },
]
const SPLITS_OK = [
  { apk: 'splits/base-arm64_v8a.apk', ok: true, output: 'Verification successful\n' },
  { apk: 'splits/base-armeabi_v7a.apk', ok: true, output: 'Verification successful\n' },
  { apk: 'splits/base-master.apk', ok: true, output: 'Verification successful\n' },
]
// the action's default, the order the TV's ABIs are built in
const TV_ABIS = ['armeabi-v7a', 'arm64-v8a']

test('check16k passes 16 KB libraries on arm64-v8a, the 16 KB bundle config and aligned splits', () => {
  const r = check16k({ abis: TV_ABIS, libs: LIBS, config: CONFIG_16K, zipalign: SPLITS_OK })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, /ok +ABIs arm64-v8a, armeabi-v7a/)
  assert.match(text, /ok +16 KB ELF alignment: arm64-v8a, 2 libraries/)
  // the owner's TV is 32-bit ARM: its libraries are listed, not held to the 16 KB rule
  assert.match(
    text,
    /ok +armeabi-v7a: 2 libraries, not checked \(Play's 16 KB rule is for 64-bit devices\)/,
  )
  assert.match(text, /ok +zip alignment PAGE_ALIGNMENT_16K \(uncompressed native libraries\)/)
  assert.match(text, /ok +zipalign -c -P 16: 3 APKs bundletool built from the bundle/)
})

test('check16k fails, and names it, on each 16 KB problem', () => {
  const base = { abis: TV_ABIS, libs: LIBS, config: CONFIG_16K, zipalign: SPLITS_OK }
  const bad = { path: 'base/lib/arm64-v8a/libold.so', bytes: LOAD_4K }
  for (const [change, line] of [
    [
      { libs: [...LIBS, bad] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libold\.so: LOAD segment aligned to 0x1000/,
    ],
    [
      { libs: [...LIBS, { path: 'base/lib/arm64-v8a/librelro.so', bytes: RELRO_EX1 }] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/librelro\.so: GNU_RELRO ends at 0xe1000/,
    ],
    [
      { libs: [...LIBS, { path: 'base/lib/arm64-v8a/libjunk.so', bytes: Buffer.from('junk') }] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libjunk\.so: not an ELF/,
    ],
    [
      { abis: [...TV_ABIS, 'x86_64'] },
      /FAIL +ABIs arm64-v8a, armeabi-v7a, expected arm64-v8a, armeabi-v7a, x86_64/,
    ],
    // no 32-bit libraries: the owner's TV could not run it
    [{ libs: LIBS.slice(0, 2) }, /FAIL +ABIs arm64-v8a, expected arm64-v8a, armeabi-v7a/],
    [
      { abis: ['armeabi-v7a'], libs: LIBS.slice(2) },
      /FAIL +16 KB ELF alignment: no 64-bit libraries/,
    ],
    [{ config: CONFIG_4K }, /FAIL +zip alignment PAGE_ALIGNMENT_4K, expected PAGE_ALIGNMENT_16K/],
    [{ config: 'not json' }, /FAIL +zip alignment: .*bundle config/],
    [
      {
        zipalign: [
          ...SPLITS_OK,
          {
            apk: 'splits/base-xxhdpi.apk',
            ok: false,
            output: '    4096 lib/arm64-v8a/libc++_shared.so (BAD - 4096)\nVerification FAILED\n',
          },
        ],
      },
      /FAIL +zipalign -c -P 16: splits\/base-xxhdpi\.apk: lib\/arm64-v8a\/libc\+\+_shared\.so \(BAD - 4096\)/,
    ],
    [{ zipalign: [] }, /FAIL +zipalign -c -P 16: bundletool built no APKs/],
  ]) {
    const r = check16k({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(Object.keys(change)))
    assert.match(r.lines.join('\n'), line)
  }
  // compressed native libraries need no zip alignment (Google's AGP 8.5-and-lower fallback)
  const compressed = check16k({ ...base, config: CONFIG_NONE })
  assert.equal(compressed.ok, true, compressed.lines.join('\n'))
  assert.match(
    compressed.lines.join('\n'),
    /ok +native libraries compressed: no zip alignment needed/,
  )
})

const BUNDLE_OK = {
  certs: KEYTOOL_RELEASE,
  verify: JARSIGNER_OK,
  manifest: MANIFEST_012,
  version: '0.1.2',
}

test("checkBundle: the release certificate, package, versions, targetSdk and Play's TV checks", () => {
  const r = checkBundle({ ...BUNDLE_OK, versionCode: 3, minTargetSdk: PLAY_MIN_TARGET_SDK })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(text, /ok +package in\.openalgo\.tv/)
  assert.match(text, /ok +versionName 0\.1\.2/)
  assert.match(text, /ok +versionCode 3\n/)
  assert.match(text, /ok +targetSdk 36 \(Play needs 36 or more\)/)
  assert.match(text, /ok +uses-feature android\.software\.leanback required \(TV only\)/)
  assert.match(text, /ok +uses-feature android\.hardware\.touchscreen not required/)
  assert.match(text, /ok +LEANBACK_LAUNCHER activity in\.openalgo\.tv\.MainActivity/)
  assert.match(text, /ok +banner @drawable\/tv_banner on the application/)
  assert.doesNotMatch(text, /distribution/, 'the TV has one build: no distribution check')
  // above the last release's code (as release-check reads it), and a debug-key build's signer shown
  const debug = checkBundle({ ...BUNDLE_OK, minVersionCode: 2, cert: null, certs: KEYTOOL_A })
  assert.equal(debug.ok, true, debug.lines.join('\n'))
  assert.match(debug.lines.join('\n'), /ok +versionCode 3 > 2/)
  assert.match(
    debug.lines.join('\n'),
    new RegExp(`ok +certificate ${colons(AAB_A)} \\(not compared: debug key\\)`),
  )
  // the banner may be the launcher activity's, and android:required left out is required
  for (const manifest of [TV.bannerOnActivity, TV.leanbackDefault, TV.alias]) {
    const r2 = checkBundle({ ...BUNDLE_OK, manifest, versionCode: 3 })
    assert.equal(r2.ok, true, r2.lines.join('\n'))
  }
  assert.match(
    checkBundle({ ...BUNDLE_OK, manifest: TV.bannerOnActivity, versionCode: 3 }).lines.join('\n'),
    /ok +banner @drawable\/tv_banner on in\.openalgo\.tv\.MainActivity/,
  )
})

test('checkBundle fails, and names it, on each mismatch', () => {
  const base = { ...BUNDLE_OK, versionCode: 3, minTargetSdk: PLAY_MIN_TARGET_SDK }
  for (const [change, line] of [
    [{ certs: KEYTOOL_A }, /FAIL +certificate 8D:B7:35.*expected FB:E5:0D/],
    [{ certs: KEYTOOL_AB }, /FAIL +certificate\b.*2 signers/],
    [{ certs: KEYTOOL_UNSIGNED, verify: JARSIGNER_UNSIGNED }, /FAIL +certificate\b.*not verified/],
    [{ verify: JARSIGNER_ADDED }, /FAIL +certificate\b.*unsigned entries/],
    [{ certs: KEYTOOL_TAMPERED, verify: JARSIGNER_TAMPERED }, /FAIL +certificate\b.*digest error/],
    [
      { manifest: MANIFEST_012.replace(PACKAGE, 'in.openalgo.mobile') },
      /FAIL +package in\.openalgo\.mobile, expected in\.openalgo\.tv/,
    ],
    [{ version: '0.1.3' }, /FAIL +versionName 0\.1\.2, expected 0\.1\.3/],
    [{ versionCode: 4 }, /FAIL +versionCode 3, expected 4/],
    [{ versionCode: undefined, minVersionCode: 3 }, /FAIL +versionCode 3, expected more than 3/],
    [
      { manifest: MANIFEST_012.replace('targetSdkVersion="36"', 'targetSdkVersion="35"') },
      /FAIL +targetSdk 35, Play needs 36 or more/,
    ],
    [{ manifest: 'nothing' }, /FAIL +manifest/],
    [
      { manifest: TV.leanbackOff },
      /FAIL +uses-feature android\.software\.leanback required=false, expected required \(TV only\)/,
    ],
    [
      { manifest: TV.leanbackGone },
      /FAIL +uses-feature android\.software\.leanback not declared, expected required \(TV only\)/,
    ],
    [
      { manifest: TV.touchRequired },
      /FAIL +uses-feature android\.hardware\.touchscreen required, expected required=false/,
    ],
    [
      { manifest: TV.touchGone },
      /FAIL +uses-feature android\.hardware\.touchscreen not declared \(so required\), expected required=false/,
    ],
    [
      { manifest: TV.noLeanbackLauncher },
      /FAIL +LEANBACK_LAUNCHER: no activity's MAIN intent filter has the category/,
    ],
    [{ manifest: TV.launcherNotMain }, /FAIL +LEANBACK_LAUNCHER/],
    [{ manifest: TV.launcherOnService }, /FAIL +LEANBACK_LAUNCHER/],
    [
      { manifest: TV.noBanner },
      /FAIL +banner: no android:banner on the application or the LEANBACK_LAUNCHER activity/,
    ],
  ]) {
    const r = checkBundle({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(change).slice(0, 80))
    assert.match(r.lines.join('\n'), line)
  }
})

/** An AAB as bundletool lays one out, with its native libraries. */
function aabBytes({ libs = LIBS } = {}) {
  const entries = {
    'BundleConfig.pb': 'config',
    'base/manifest/AndroidManifest.xml': 'proto manifest',
    'base/resources.pb': 'resources',
  }
  for (const l of libs) entries[l.path] = l.bytes
  return zip(entries)
}

/**
 * A JDK whose keytool, jarsigner and java (running bundletool) print the given outputs; java
 * logs its arguments to java.log, and build-apks writes a set of three split APKs.
 */
function fakeJdk({
  certs = KEYTOOL_RELEASE,
  verify = JARSIGNER_OK,
  verifyStatus = 0,
  manifest = MANIFEST_012,
  config = CONFIG_16K,
} = {}) {
  const home = fresh('fake-jdk')
  const bin = join(home, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'keytool.out'), certs)
  writeFileSync(join(bin, 'jarsigner.out'), verify)
  writeFileSync(join(bin, 'manifest.out'), manifest)
  writeFileSync(join(bin, 'config.out'), config)
  writeFileSync(
    join(bin, 'splits.apks'),
    zip({
      'toc.pb': 'toc',
      'splits/base-master.apk': 'master',
      'splits/base-arm64_v8a.apk': 'arm64',
      'splits/base-armeabi_v7a.apk': 'armv7',
    }),
  )
  const script = (name, body) => {
    writeFileSync(join(bin, name), `#!/bin/sh\nd="$(dirname "$0")"\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  script('keytool', 'echo "$*" >> "$d/keytool.log"\ncat "$d/keytool.out"')
  script(
    'jarsigner',
    `echo "$*" >> "$d/jarsigner.log"\ncat "$d/jarsigner.out"\nexit ${verifyStatus}`,
  )
  script(
    'java',
    [
      'echo "$*" >> "$d/java.log"',
      'shift 2',
      'case "$1 $2" in',
      '  "dump manifest") cat "$d/manifest.out" ;;',
      '  "dump config") cat "$d/config.out" ;;',
      '  build-apks*) for a in "$@"; do case "$a" in --output=*) cp "$d/splits.apks" "$(echo "$a" | sed "s/^--output=//")" ;; esac; done ;;',
      '  *) echo "unexpected bundletool call: $*" >&2; exit 2 ;;',
      'esac',
    ].join('\n'),
  )
  return home
}

/** An Android SDK whose newest zipalign passes every APK but those named in `bad`. */
function fakeZipalignSdk(bad = []) {
  const sdk = fresh('fake-sdk-zipalign')
  const dir = join(sdk, 'build-tools', '37.0.0')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'zipalign'),
    `#!/bin/sh
for a in "$@"; do apk="$a"; done
case " ${bad.join(' ')} " in
  *" $(basename "$apk") "*) echo "    4096 lib/arm64-v8a/libc++_shared.so (BAD - 4096)"; echo "Verification FAILED"; exit 1 ;;
esac
echo "Verification successful"
`,
  )
  chmodSync(join(dir, 'zipalign'), 0o755)
  return sdk
}

/** Runs scripts/check-aab.mjs on an AAB in `cwd`, with a fake JDK and zipalign. */
function checkAab(cwd, args, { jdk = fakeJdk(), sdk = fakeZipalignSdk() } = {}) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'check-aab.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: sdk },
  })
}

const CHECK_AAB_OK = [
  'app.aab',
  '--bundletool',
  'bt.jar',
  '--version',
  '0.1.2',
  '--version-code',
  '3',
  '--abis',
  'armeabi-v7a,arm64-v8a',
]

test('check-aab prints every check and exits 0 on a release bundle, 1 on a failed check', () => {
  const cwd = fresh('check-aab')
  writeFileSync(join(cwd, 'app.aab'), aabBytes())
  writeFileSync(join(cwd, 'bt.jar'), 'jar')
  const jdk = fakeJdk()
  const ok = checkAab(cwd, [...CHECK_AAB_OK, '--expect-cert', RELEASE_CERT_SHA256], { jdk })
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  for (const line of [
    new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`),
    /ok +package in\.openalgo\.tv/,
    /ok +versionName 0\.1\.2/,
    /ok +versionCode 3\n/,
    /ok +targetSdk 36/,
    /ok +uses-feature android\.software\.leanback required/,
    /ok +uses-feature android\.hardware\.touchscreen not required/,
    /ok +LEANBACK_LAUNCHER activity/,
    /ok +banner/,
    /ok +ABIs arm64-v8a, armeabi-v7a/,
    /ok +16 KB ELF alignment: arm64-v8a/,
    /ok +zip alignment PAGE_ALIGNMENT_16K/,
    /ok +zipalign -c -P 16: 3 APKs/,
  ]) {
    assert.match(ok.stdout, line)
  }
  assert.doesNotMatch(ok.stdout, /FAIL/)
  // keytool and jarsigner print English in any locale: their text is what the checks read
  assert.equal(
    readFileSync(join(jdk, 'bin', 'keytool.log'), 'utf8'),
    '-J-Duser.language=en -J-Duser.country=US -printcert -jarfile app.aab\n',
  )
  assert.equal(
    readFileSync(join(jdk, 'bin', 'jarsigner.log'), 'utf8'),
    '-J-Duser.language=en -J-Duser.country=US -verify app.aab\n',
  )
  assert.match(
    readFileSync(join(jdk, 'bin', 'java.log'), 'utf8'),
    /^-jar bt\.jar dump manifest --bundle=app\.aab$/m,
  )
  const tv = checkAab(cwd, [...CHECK_AAB_OK, '--expect-cert', RELEASE_CERT_SHA256], {
    jdk: fakeJdk({ manifest: TV.noBanner }),
  })
  assert.equal(tv.status, 1, tv.stdout + tv.stderr)
  assert.match(tv.stdout, /FAIL +banner/)
})

test('check-aab refuses missing or malformed arguments', () => {
  const cwd = fresh('check-aab-args')
  writeFileSync(join(cwd, 'app.aab'), aabBytes())
  writeFileSync(join(cwd, 'bt.jar'), 'jar')
  const ok = CHECK_AAB_OK.slice(1)
  for (const args of [
    [],
    ['app.aab', ...ok],
    ['app.aab', ...ok, '--expect-cert', RELEASE_CERT_SHA256, '--debug-key'],
    ['app.aab', ...ok.slice(2), '--debug-key'],
    ['app.aab', ...ok.map((a) => (a === '3' ? '3x' : a)), '--debug-key'],
    ['app.aab', ...ok.map((a) => (a === '3' ? '0' : a)), '--debug-key'],
    ['app.aab', ...ok, '--expect-cert', 'fb:e5'],
    ['missing.aab', ...ok, '--debug-key'],
  ]) {
    const r = checkAab(cwd, args)
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`)
    assert.match(r.stderr, /usage/)
  }
})

// --- CI: the android-build action builds, verifies and uploads the AAB (input aab) ---

const AAB_STEP = 'Verify and rename AAB'

/** Runs the AAB verify step as GitHub's `shell: bash` does, after a build that made the AAB. */
function runVerifyAab({
  keystore = 'true',
  expect = RELEASE_CERT_SHA256,
  abis = 'armeabi-v7a,arm64-v8a',
  config = expoConfig('0.1.2', 3),
  jdk = {},
  aab = {},
  bad = [],
} = {}) {
  const ws = fresh('workspace-aab')
  for (const f of ['check-aab.mjs', 'lib/release.mjs', 'lib/aab.mjs']) {
    cpSync(join(root, 'scripts', f), join(ws, 'scripts', f))
  }
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'bundle', 'release')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'app-release.aab'), aabBytes(aab))
  const temp = fresh('runner-temp')
  writeFileSync(join(temp, 'bundletool.jar'), 'jar')
  const summary = join(ws, 'summary.md')
  writeFileSync(summary, '')
  // expo's config, as the APK check reads it
  const bin = fresh('aab-bin')
  writeFileSync(
    join(bin, 'npx'),
    `#!/bin/sh\n[ "$*" = "expo config --json --type public" ] || exit 3\ncat <<'JSON'\n${config}\nJSON\n`,
  )
  chmodSync(join(bin, 'npx'), 0o755)
  const java = fakeJdk(jdk)
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), AAB_STEP)
  const r = bash(run, ws, {
    PATH: `${bin}:${process.env.PATH}`,
    JAVA_HOME: java,
    ANDROID_HOME: fakeZipalignSdk(bad),
    RUNNER_TEMP: temp,
    KEYSTORE: keystore,
    EXPECT_CERT_SHA256: expect,
    ABIS: abis,
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_SHA: 'abcdef0123456789',
  })
  const dist = existsSync(join(ws, 'dist')) ? readdirSync(join(ws, 'dist')) : []
  return {
    ...r,
    summary: readFileSync(summary, 'utf8'),
    dist,
    javaLog: () => readFileSync(join(java, 'bin', 'java.log'), 'utf8'),
  }
}

test('the AAB verify step passes a release bundle, renames it and writes its checks to the summary', () => {
  const r = runVerifyAab()
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(r.dist, ['openalgo-tv-0.1.2-abcdef0.aab'], "the APK's naming")
  assert.match(r.summary, /### Android TV App Bundle \(release key, Google Play\)/)
  assert.match(r.summary, /Signed with the OpenAlgo release key, as the APK is/)
  for (const line of [
    new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`),
    /ok +package in\.openalgo\.tv/,
    /ok +versionName 0\.1\.2/,
    /ok +versionCode 3\n/,
    /ok +targetSdk 36 \(Play needs 36 or more\)/,
    /ok +uses-feature android\.software\.leanback required \(TV only\)/,
    /ok +uses-feature android\.hardware\.touchscreen not required/,
    /ok +LEANBACK_LAUNCHER activity in\.openalgo\.tv\.MainActivity/,
    /ok +banner @drawable\/tv_banner on the application/,
    /ok +ABIs arm64-v8a, armeabi-v7a/,
    /ok +16 KB ELF alignment: arm64-v8a, 2 libraries/,
    /ok +zip alignment PAGE_ALIGNMENT_16K/,
    /ok +zipalign -c -P 16: 3 APKs/,
  ]) {
    assert.match(r.summary, line)
  }
  // bundletool read this bundle and built its split APKs from it
  const aab = 'android/app/build/outputs/bundle/release/app-release.aab'
  assert.match(r.javaLog(), new RegExp(`dump config --bundle=${aab}`))
  assert.match(r.javaLog(), new RegExp(`build-apks --bundle=${aab} --output=`))
})

test("the AAB verify step wants the version and code the app's config gives, never a run number", () => {
  // 0.1.3's config over 0.1.2's bundle: both its version name and its code fail
  const r = runVerifyAab({ config: expoConfig('0.1.3', 4) })
  assert.notEqual(r.status, 0)
  assert.match(r.summary, /FAIL +versionName 0\.1\.2, expected 0\.1\.3/)
  assert.match(r.summary, /FAIL +versionCode 3, expected 4/)
  assert.deepEqual(r.dist, [])
  // a config expo cannot give stops the step before any check
  const broken = runVerifyAab({ config: '{}' })
  assert.notEqual(broken.status, 0)
  assert.equal(broken.summary, '')
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), AAB_STEP)
  assert.doesNotMatch(run, /BUILD_NUMBER|GITHUB_RUN_NUMBER/)
})

test('the AAB verify step fails, writes its checks to the summary and renames nothing, on each problem', () => {
  for (const [opts, line] of [
    [{ jdk: { certs: KEYTOOL_A } }, /FAIL +certificate 8D:B7:35/],
    [{ jdk: { certs: KEYTOOL_AB } }, /FAIL +certificate\b.*2 signers/],
    [{ jdk: { verify: JARSIGNER_ADDED } }, /FAIL +certificate\b.*unsigned entries/],
    [
      { jdk: { manifest: MANIFEST_012.replace('versionCode="3"', 'versionCode="2"') } },
      /FAIL +versionCode 2, expected 3/,
    ],
    [
      { jdk: { manifest: MANIFEST_012.replace('targetSdkVersion="36"', 'targetSdkVersion="35"') } },
      /FAIL +targetSdk 35/,
    ],
    [{ jdk: { manifest: TV.leanbackGone } }, /FAIL +uses-feature android\.software\.leanback/],
    [{ jdk: { manifest: TV.noLeanbackLauncher } }, /FAIL +LEANBACK_LAUNCHER/],
    [{ abis: 'armeabi-v7a,arm64-v8a,x86_64' }, /FAIL +ABIs arm64-v8a, armeabi-v7a, expected/],
    [
      { aab: { libs: [...LIBS, { path: 'base/lib/arm64-v8a/libold.so', bytes: LOAD_4K }] } },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libold\.so/,
    ],
    [{ jdk: { config: CONFIG_4K } }, /FAIL +zip alignment PAGE_ALIGNMENT_4K/],
    [
      { bad: ['base-arm64_v8a.apk'] },
      /FAIL +zipalign -c -P 16: splits\/base-arm64_v8a\.apk: lib\/arm64-v8a\/libc\+\+_shared\.so \(BAD - 4096\)/,
    ],
  ]) {
    const r = runVerifyAab(opts)
    assert.notEqual(r.status, 0, `${line}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, line)
    assert.match(r.stdout + r.stderr, /::error::The AAB failed its checks/)
    assert.match(r.summary, line)
    assert.deepEqual(r.dist, [], 'no AAB is renamed into dist/')
  }
})

test('the AAB verify step needs expect-cert-sha256 with the keystore, and compares none without it', () => {
  const none = runVerifyAab({ expect: '' })
  assert.notEqual(none.status, 0)
  assert.match(none.stdout + none.stderr, /expect-cert-sha256 is not set/)
  assert.deepEqual(none.dist, [])
  // a fork's pull request: the debug key, its signer shown and not compared
  const debug = runVerifyAab({ keystore: 'false', expect: '', jdk: { certs: KEYTOOL_A } })
  assert.equal(debug.status, 0, debug.stdout + debug.stderr)
  assert.deepEqual(debug.dist, ['openalgo-tv-0.1.2-abcdef0-debugkey.aab'])
  assert.match(debug.summary, /### Android TV App Bundle \(debug key, Google Play\)/)
  assert.match(debug.summary, /signed with the debug key\. Google Play would refuse it/)
  assert.match(
    debug.summary,
    new RegExp(`certificate ${colons(AAB_A)} \\(not compared: debug key\\)`),
  )
})

/** The `run: |` script of a step, by name, with its text. */
const stepRun = (name) => actionStep(readFileSync(ACTION, 'utf8'), name)

test('the action takes aab (default "false"), built in the keystore step after the APK', () => {
  const yaml = readFileSync(ACTION, 'utf8')
  const inputs = yaml.slice(yaml.indexOf('\ninputs:\n'), yaml.indexOf('\nruns:\n'))
  assert.match(
    inputs,
    /\n {2}aab:\n {4}description: .+\n {4}required: false\n {4}default: "false"(\n|$)/,
  )
  const build = stepRun(BUILD)
  assert.match(build.text, /\n {8}AAB: \$\{\{ inputs\.aab \}\}\n/)
  assert.match(build.run, /trap 'rm -f "\$RUNNER_TEMP\/release\.jks"' EXIT/)
  // the steps after the build: the APK's, then the AAB's
  const names = [...yaml.matchAll(/\n {4}- name: (.+)\n/g)].map((m) => m[1])
  assert.deepEqual(names.slice(names.indexOf(BUILD)), [
    BUILD,
    DECLARES,
    VERIFY,
    'Upload APK',
    'Download bundletool',
    AAB_STEP,
    'Upload AAB',
  ])
})

test('bundletool is pinned by version and SHA-256, and the AAB is uploaded as android-tv-aab', () => {
  const download = stepRun('Download bundletool')
  assert.match(download.text, /\n {6}if: inputs\.aab == 'true'\n/)
  assert.match(download.text, /\n {8}BUNDLETOOL_VERSION: 1\.18\.3\n/)
  assert.match(
    download.text,
    /\n {8}BUNDLETOOL_SHA256: a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29\n/,
  )
  assert.match(download.run, /sha256sum -c -/)
  assert.match(download.run, /"\$RUNNER_TEMP\/bundletool\.jar"/)
  const verify = stepRun(AAB_STEP)
  assert.match(verify.text, /\n {6}if: inputs\.aab == 'true'\n/)
  for (const env of [
    /\n {8}KEYSTORE: \$\{\{ inputs\.has-keystore \}\}\n/,
    /\n {8}EXPECT_CERT_SHA256: \$\{\{ inputs\.expect-cert-sha256 \}\}\n/,
    /\n {8}ABIS: \$\{\{ inputs\.abis \}\}\n/,
  ]) {
    assert.match(verify.text, env)
  }
  const yaml = readFileSync(ACTION, 'utf8')
  const upload = yaml.slice(yaml.indexOf('    - name: Upload AAB\n'))
  assert.match(upload, /\n {6}if: inputs\.aab == 'true'\n/)
  assert.match(
    upload,
    /\n {8}name: android-tv-aab\n {8}path: dist\/\*\.aab\n {8}if-no-files-found: error\n/,
  )
  // the APK upload takes the APK only
  assert.match(yaml, /\n {8}name: \$\{\{ inputs\.artifact \}\}\n {8}path: dist\/\*\.apk\n/)
})

test("CI's android-tv job builds the AAB with the APK", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(job(ci, 'android-tv'), /\n {10}aab: "true"\n/)
})
