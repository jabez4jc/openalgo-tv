// The release docs say exactly what is true (Milestone 3 tasks 9e, 9f and 9g). The notes that are
// tagged carry no placeholder: the APK is built after they are committed, so design section 12's
// publish step adds its SHA-256 to the release page after them, and this runs that step's shell on
// a release-check .sha256 in a clone switched to the merge commit, then the last step's check of
// the published body on what gh prints of it; the whole block, as pasted, stops at its first
// failed command. The notes' certificate is RELEASE_CERT_SHA256. The README (its requirements
// first) and the notes install with adb alone, in the order a new reader takes, by the menus the
// TV shows and with every adb command aimed at the TV, before naming scripts/install-tv.mjs; the
// TV signs in at the PC's LAN address or an https domain; they name the same TVs, tell a debug
// build by its name or its failed install (not by a commit), say which Connected devices row to
// sign out, and say how to check the WebView. Design 6.3 gives memory in one unit. Ruling M3-R6
// (release without e2e) is in design 14, and 11 and 12 cite it; 11 says what the offline Expo
// check no longer compares.
// 0.1.1 (two fixes from the owner's TV, and the candles built and repaired as OpenAlgo web's /trading
// does, as on the phone's 0.4.0) has short notes in 0.1.0's form: its fixes, an install over 0.1.0
// with no new sign-in, its testing and Verify. 0.1.2 is 0.1.1's app, now also on Google Play: its
// notes are as short, and say that the GitHub APK and the Play install update each other (one
// release key) and that nothing changes on the TV or the server. The 0.1.0 and 0.1.1 notes stay as
// they were tagged; the 0.1.0 notes hold the Setup a first install follows (FIRST_NOTES), which
// the README and the later notes link.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { adbSteps } from './install-tv.mjs'
import { RELEASE_CERT_SHA256, releaseApkName, sha256Line } from './lib/release.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8')
const scratch = mkdtempSync(join(tmpdir(), 'release-docs-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const VERSION = JSON.parse(read('package.json')).version
const APK = releaseApkName(VERSION)
const NOTES = join('docs', 'releases', `v${VERSION}.md`)
/** The first release's notes: the full Setup and "Coming from a CI build" a first install follows. */
const FIRST_VERSION = '0.1.0'
const FIRST_APK = releaseApkName(FIRST_VERSION)
const FIRST_NOTES = join('docs', 'releases', `v${FIRST_VERSION}.md`)
/** The first release's notes as GitHub shows them at their tag, which a release body can link. */
const FIRST_NOTES_URL = `https://github.com/marketcalls/openalgo-tv/blob/v${FIRST_VERSION}/docs/releases/v${FIRST_VERSION}.md`
/** 0.1.1's notes, as tagged: its fixes, which 0.1.2's app keeps. */
const FIXES_VERSION = '0.1.1'
const FIXES_APK = releaseApkName(FIXES_VERSION)
const FIXES_NOTES = join('docs', 'releases', `v${FIXES_VERSION}.md`)
const FIXES_NOTES_URL = `https://github.com/marketcalls/openalgo-tv/blob/v${FIXES_VERSION}/docs/releases/v${FIXES_VERSION}.md`
const DESIGN = join('docs', 'superpowers', 'specs', '2026-11-30-openalgo-tv-design.md')

/** A Markdown file's `## <heading>` section, up to the next `## ` heading. */
function section(md, heading) {
  const start = md.indexOf(`\n## ${heading}\n`)
  assert.ok(start >= 0, `there is a "## ${heading}" section`)
  const rest = md.slice(start + 1)
  const end = rest.slice(1).search(/\n## /)
  return end < 0 ? rest : rest.slice(0, end + 2)
}

/** A Markdown file's `### <heading>` subsection, up to the next `## ` or `### ` heading. */
function subsection(md, heading) {
  const start = md.indexOf(`\n### ${heading}\n`)
  assert.ok(start >= 0, `there is a "### ${heading}" subsection`)
  const rest = md.slice(start + 1)
  const end = rest.slice(1).search(/\n###? /)
  return end < 0 ? rest : rest.slice(0, end + 2)
}

/** Asserts that each needle is in the text, after the one before it. */
function assertInOrder(text, needles, what) {
  let from = 0
  for (const needle of needles) {
    const at = text.indexOf(needle, from)
    assert.ok(at >= 0, `${what}: "${needle}" comes after the step before it`)
    from = at + needle.length
  }
}

test('the notes hold no placeholder, and say the APK SHA-256 is on the release page', () => {
  for (const version of [VERSION, FIXES_VERSION, FIRST_VERSION]) {
    const notes = read('docs', 'releases', `v${version}.md`)
    const apk = releaseApkName(version)
    assert.doesNotMatch(notes, /filled in|placeholder/i)
    assert.doesNotMatch(notes, /SHA-256: `</)
    const verify = section(notes, 'Verify')
    // true in the repository's copy and in the release body alike
    assert.ok(
      verify.includes(
        `The APK's SHA-256 is on the v${version} release page on GitHub (the last line of the release notes there)`,
      ),
    )
    assert.doesNotMatch(verify, /these notes|this release page|\bbelow\b/i)
    assert.ok(verify.includes(`\`${apk}\``))
    assert.ok(verify.includes(`\`${apk}.sha256\``))
    assert.ok(verify.includes(RELEASE_CERT_SHA256), "the certificate is CI's expected one")
  }
})

test("the 0.1.1 notes, in 0.1.0's form: the two fixes, the candles as OpenAlgo web's, an install over 0.1.0 with no new sign-in, and where a first install is told", () => {
  const notes = read(FIXES_NOTES)
  assert.match(
    notes,
    new RegExp(`^This is \\*\\*OpenAlgo TV ${FIXES_VERSION.replaceAll('.', '\\.')}\\*\\*`),
  )
  const fixes = flat(section(notes, `What's in ${FIXES_VERSION}`))
  // the owner's TV, 3 December: new panes and the Grid lines label; Down from the top bar
  assert.match(fixes, /\*\*Grid lines\*\*/)
  assert.match(fixes, /Layout/)
  assert.match(fixes, /Down from any top bar button/)
  assert.match(fixes, /as Back does/)
  // owner, 3 December: the re-backfill and the realtime candles of OpenAlgo web's /trading, exactly
  assert.match(flat(notes.split('\n## ')[0]), /as OpenAlgo web's `\/trading` chart does/)
  assert.match(fixes, /\*\*Missed candles come back at once\.\*\*/)
  assert.match(fixes, /the live feed drops and comes back/)
  assert.match(fixes, /wakes from sleep/)
  assert.match(fixes, /\*\*Candles as OpenAlgo web builds them\.\*\*/)
  assert.match(fixes, /its own trade time/)
  assert.match(fixes, /09:15, 10:15/)
  assert.match(fixes, /every 30 seconds/)
  assert.match(fixes, /2\.5 seconds after/)
  assert.match(fixes, /larger volume/)
  assert.match(fixes, /03:00 IST/)
  const testing = flat(section(notes, 'Testing behind this release'))
  assert.match(testing, /the phone's/)
  assert.match(testing, /a candle missed for a whole interval/)
  const over = section(notes, `Installing over ${FIRST_VERSION}`)
  assert.match(flat(over), /no new sign-in/)
  assert.match(flat(over), /stays signed in/)
  // the app's data stays with an install over it: the chart changes, the theme and Grid lines
  assert.match(flat(notes), /chart changes, its theme and its \*\*Grid lines\*\* choice/)
  assertInOrder(
    flat(over),
    [
      `\`${FIXES_APK}\``,
      '`adb connect <tv-ip>:5555`',
      'Allow debugging?',
      `\`adb -s <tv-ip>:5555 install -r ${FIXES_APK}\``,
      'Success',
      `\`node scripts/install-tv.mjs <tv-ip> ${FIXES_APK}\``,
    ],
    FIXES_NOTES,
  )
  // install-tv.mjs installs with -r too: an install over the app keeps its data
  const [, install] = adbSteps('<tv-ip>', FIXES_APK)
  assert.deepEqual(install, ['adb', '-s', '<tv-ip>:5555', 'install', '-r', FIXES_APK])
  // a first install, and a TV with a CI build, follow the 0.1.0 notes, linked at their tag
  assert.ok(notes.includes(`(${FIRST_NOTES_URL}#setup)`), "a first install links 0.1.0's Setup")
  assert.ok(notes.includes(`(${FIRST_NOTES_URL}#coming-from-a-ci-build)`))
  assert.match(flat(notes), /-debugkey\.apk/)
  assert.match(flat(notes), /INSTALL_FAILED_UPDATE_INCOMPATIBLE/)
  assert.ok(flat(notes).includes(`\`${FIXES_APK}\` in place of \`${FIRST_APK}\``))
  assert.match(section(notes, 'Testing behind this release'), /failed before/)
  // short: no Setup of its own to drift from 0.1.0's
  assert.doesNotMatch(notes, /\n## Setup\n/)
})

test("the 0.1.2 notes: 0.1.1's app now also on Google Play, the APK and the Play install update each other, nothing else changes", () => {
  const notes = read(NOTES)
  assert.match(
    notes,
    new RegExp(`^This is \\*\\*OpenAlgo TV ${VERSION.replaceAll('.', '\\.')}\\*\\*`),
  )
  const intro = flat(notes.split('\n## ')[0])
  assert.match(intro, /0\.1\.1's app/)
  assert.match(intro, /now also on Google Play/)
  // 0.1.1's changes are told by its notes, linked at their tag
  assert.ok(notes.includes(`(${FIXES_NOTES_URL})`), 'the 0.1.1 notes, at their tag')
  const whats = flat(section(notes, `What's in ${VERSION}`))
  assert.match(whats, /\*\*Google Play\.\*\*/)
  assert.match(whats, /Play Store/)
  // Google reviews an app before Play lists it: the notes say what to do until it does
  assert.match(whats, /still reviewing it/)
  assert.match(whats, /\*\*The GitHub APK and the Play install update each other\.\*\*/)
  assert.match(whats, /same OpenAlgo release key/)
  assert.match(whats, /\*\*Nothing changes on the TV or the server\.\*\*/)
  assert.match(whats, /OpenAlgo 2\.0\.3\.7 or later/)
  const over = section(notes, `Installing over ${FIXES_VERSION} or ${FIRST_VERSION}`)
  assert.match(flat(over), /no new sign-in/)
  assert.match(flat(over), /stays signed in/)
  assert.match(flat(notes), /chart changes, its theme and its \*\*Grid lines\*\* choice/)
  assertInOrder(
    flat(over),
    [
      `\`${APK}\``,
      '`adb connect <tv-ip>:5555`',
      'Allow debugging?',
      `\`adb -s <tv-ip>:5555 install -r ${APK}\``,
      'Success',
      `\`node scripts/install-tv.mjs <tv-ip> ${APK}\``,
    ],
    NOTES,
  )
  assert.match(flat(over), /Play Store/, 'or the Play Store installs it over either')
  // a first install, and a TV with a CI build, follow the 0.1.0 notes, linked at their tag
  assert.ok(notes.includes(`(${FIRST_NOTES_URL}#setup)`), "a first install links 0.1.0's Setup")
  assert.ok(notes.includes(`(${FIRST_NOTES_URL}#coming-from-a-ci-build)`))
  assert.match(flat(notes), /-debugkey\.apk/)
  assert.match(flat(notes), /INSTALL_FAILED_UPDATE_INCOMPATIBLE/)
  assert.ok(flat(notes).includes(`\`${APK}\` in place of \`${FIRST_APK}\``))
  // CI's App Bundle check is what stands behind the Play build
  const testing = flat(section(notes, 'Testing behind this release'))
  for (const needle of [
    /App Bundle/,
    /LEANBACK_LAUNCHER/,
    /banner/,
    /targets Android 16 \(API level 36\)/,
    /16 KB/,
    /armeabi-v7a/,
  ]) {
    assert.match(testing, needle)
  }
  // the Play install's certificate is the APK's
  assert.match(flat(section(notes, 'Verify')), /Google Play/)
  assert.doesNotMatch(notes, /\n## Setup\n/)
})

/** Section 12's sh block as a reader pastes it (its indent removed). */
function shBlock(twelve) {
  const block = twelve.match(/\n( *)```sh\n([\s\S]*?)\n\1```\n/)
  assert.ok(block, 'section 12 has the publish commands in a sh block')
  return block[2]
    .split('\n')
    .map((line) => line.slice(block[1].length))
    .join('\n')
}

/** Section 12's sh block, one line per command or chain link (line continuations removed). */
function shLines(twelve) {
  return shBlock(twelve)
    .replace(/ \\\n\s*/g, ' ')
    .split('\n')
}

/** Section 12's sh block, one command per line: a line's trailing `&&`, its chain link, removed. */
function shCommands(twelve) {
  return shLines(twelve).map((line) => line.replace(/ &&$/, ''))
}

/** A clone's root after step 4: the notes, and release-check's dist-release/ .sha256 for an APK. */
function stepFourClone(name) {
  const clone = join(scratch, name)
  mkdirSync(join(clone, 'dist-release'), { recursive: true })
  mkdirSync(join(clone, 'docs', 'releases'), { recursive: true })
  writeFileSync(join(clone, NOTES), read(NOTES))
  const hex = createHash('sha256').update('an apk').digest('hex')
  writeFileSync(join(clone, 'dist-release', `${APK}.sha256`), sha256Line(hex, APK))
  return { clone, hex }
}

/** The environment without the caller's git settings, repository or identity. */
function isolatedEnv() {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name]
  return {
    ...env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Release docs test',
    GIT_AUTHOR_EMAIL: 'release-docs-test@example.invalid',
    GIT_COMMITTER_NAME: 'Release docs test',
    GIT_COMMITTER_EMAIL: 'release-docs-test@example.invalid',
  }
}

/** Runs git in `cwd` with the isolated environment; asserts it passes and returns its output. */
function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: isolatedEnv() })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

/**
 * Step 4's clone as a git repository whose checkout is a commit after the merge commit, with other
 * notes: the publish block has to switch to the merge commit to read the notes the tag holds.
 */
function laterClone(name) {
  const { clone, hex } = stepFourClone(name)
  writeFileSync(join(clone, '.gitignore'), 'dist-release/\n')
  git(clone, 'init', '-q')
  git(clone, 'add', '.')
  git(clone, 'commit', '-q', '-m', 'the merge commit')
  const merge = git(clone, 'rev-parse', 'HEAD')
  writeFileSync(join(clone, NOTES), 'Notes written after the merge commit.\n')
  git(clone, 'commit', '-q', '-am', 'a later commit')
  return { clone, hex, merge }
}

/** Runs a script with bash as the release steps do, failing on any failed command or pipe. */
function bash(cwd, script, env = {}) {
  return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    cwd,
    encoding: 'utf8',
    env: { ...isolatedEnv(), ...env },
  })
}

test("design 12 publishes the merge commit's notes with release-check's SHA-256 after them", () => {
  const twelve = section(read(DESIGN), '12. Release')
  assert.doesNotMatch(twelve, /placeholder/i)
  // the certificate's SHA-256 is in the notes; the APK's is not
  assert.match(twelve, /hold no APK SHA-256/)
  assert.doesNotMatch(twelve, /hold no SHA-256/)
  const commands = shCommands(twelve)
  const mergeAt = commands.findIndex((c) => c.startsWith('MERGE='))
  const switchAt = commands.indexOf('git switch --detach "$MERGE"')
  const sha = commands.find((c) => c.startsWith('SHA='))
  const publishAt = commands.findIndex((c) => c.startsWith('gh release create '))
  assert.ok(mergeAt >= 0 && sha && publishAt >= 0, 'the block sets MERGE and SHA, and publishes')
  assert.ok(
    mergeAt < switchAt && switchAt < publishAt,
    'it switches to the merge commit before it reads the notes',
  )
  const publish = commands[publishAt]
  assert.match(publish, /--verify-tag/)
  for (const asset of [releaseApkName('$VERSION'), `${releaseApkName('$VERSION')}.sha256`]) {
    assert.ok(publish.includes(`"dist-release/${asset}"`), `it uploads dist-release/${asset}`)
  }
  const notesFile = publish.match(/ --notes-file <\((.+)\)$/)
  assert.ok(notesFile, 'the release body is a process substitution')
  assert.match(twelve, /switched to the merge commit/, 'step 5 says where the block runs')

  const { clone, hex, merge } = laterClone('clone')
  const script = [
    `VERSION=${VERSION}`,
    `MERGE=${merge}`,
    commands[switchAt],
    sha,
    notesFile[1],
  ].join('\n')
  const r = bash(clone, script)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, `${read(NOTES)}\nAPK SHA-256: ${hex}\n`, "the merge commit's notes")
})

test("design 12's publish block, pasted whole, stops at its first failed command", () => {
  const twelve = section(read(DESIGN), '12. Release')
  const lines = shLines(twelve)
  const switchAt = lines.indexOf('git switch --detach "$MERGE" &&')
  assert.ok(switchAt >= 0, 'the switch is chained to what follows it')
  assert.deepEqual(
    lines.slice(0, switchAt).map((line) => line.split('=')[0]),
    ['VERSION', 'MERGE'],
    'only VERSION and MERGE come before the chain',
  )
  const last = lines.length - 1
  assert.match(lines[last], /^gh release create /, 'the chain ends by publishing')
  for (const line of lines.slice(switchAt, last)) {
    assert.match(line, / &&$/, `"${line}" goes on only when it passed`)
  }
  assert.doesNotMatch(lines[last], /&&$/)
  assert.match(twelve, /stops at the first command that fails/, 'step 5 says so')

  // Stand-ins for gitleaks and gh, which log their calls; gh keeps the release body it is given.
  const bin = join(scratch, 'chain-bin')
  mkdirSync(bin)
  const gitleaks = ['#!/bin/sh', 'printf \'gitleaks %s\\n\' "$*" >> "$STUB_LOG"']
  gitleaks.push('exit "$GITLEAKS_EXIT"', '')
  writeFileSync(join(bin, 'gitleaks'), gitleaks.join('\n'), { mode: 0o755 })
  const gh = ['#!/bin/sh', 'printf \'gh %s\\n\' "$*" >> "$STUB_LOG"', 'prev=', 'for a in "$@"; do']
  gh.push('  if [ "$prev" = --notes-file ]; then cat "$a" > "$STUB_NOTES"; fi', '  prev=$a', 'done')
  gh.push('exit 0', '')
  writeFileSync(join(bin, 'gh'), gh.join('\n'), { mode: 0o755 })

  /** The block as pasted, in a later clone with an origin, in bash without -e: the chain alone. */
  const paste = (name, merge, env = {}) => {
    const later = laterClone(name)
    const origin = join(scratch, `${name}-origin.git`)
    git(scratch, 'init', '-q', '--bare', origin)
    git(later.clone, 'remote', 'add', 'origin', origin)
    const head = git(later.clone, 'rev-parse', 'HEAD')
    const log = join(scratch, `${name}.log`)
    const notes = join(scratch, `${name}.notes`)
    const script = shBlock(twelve)
      .replace(/^VERSION=.*$/m, `VERSION=${VERSION}`)
      .replace(/^MERGE=.*$/m, `MERGE=${merge ?? later.merge}`)
    const r = spawnSync('bash', ['--noprofile', '--norc', '-c', script], {
      cwd: later.clone,
      encoding: 'utf8',
      env: {
        ...isolatedEnv(),
        PATH: `${bin}:${process.env.PATH}`,
        STUB_LOG: log,
        STUB_NOTES: notes,
        GITLEAKS_EXIT: '0',
        ...env,
      },
    })
    const calls = existsSync(log) ? readFileSync(log, 'utf8') : ''
    const tags = (cwd) => git(cwd, 'tag', '--list')
    return { ...later, r, head, calls, notes, origin, tags }
  }

  const missing = paste('chain-missing', 'f'.repeat(40))
  assert.notEqual(missing.r.status, 0, 'a merge commit the clone lacks fails the switch')
  assert.equal(missing.calls, '', 'no gitleaks, push or release after a failed switch')
  assert.equal(missing.tags(missing.clone), '', 'and no tag')
  assert.equal(git(missing.clone, 'rev-parse', 'HEAD'), missing.head)

  const finding = paste('chain-finding', null, { GITLEAKS_EXIT: '1' })
  assert.notEqual(finding.r.status, 0, 'a gitleaks finding fails the block')
  assert.equal(finding.calls, 'gitleaks git --redact .\n', 'no release after a finding')
  assert.equal(finding.tags(finding.origin), '', 'and no tag pushed')

  const ok = paste('chain-ok', null)
  assert.equal(ok.r.status, 0, ok.r.stderr)
  const [scan, publish, extra] = ok.calls.split('\n')
  assert.equal(scan, 'gitleaks git --redact .')
  const assets = `dist-release/${APK} dist-release/${APK}.sha256`
  const title = `--verify-tag --title OpenAlgo TV ${VERSION} --notes-file `
  assert.ok(publish.startsWith(`gh release create v${VERSION} ${assets} ${title}`), publish)
  assert.equal(extra, '', 'gh is called once')
  assert.equal(ok.tags(ok.origin), `v${VERSION}`, 'the tag is pushed')
  assert.equal(git(ok.origin, 'rev-parse', `v${VERSION}^{commit}`), ok.merge, 'on the merge commit')
  const body = readFileSync(ok.notes, 'utf8')
  assert.equal(body, `${read(NOTES)}\nAPK SHA-256: ${ok.hex}\n`, "the merge commit's notes")
})

test("design 12's last step finds the APK SHA-256 line in the body that gh prints", () => {
  const twelve = section(read(DESIGN), '12. Release')
  const commands = shCommands(twelve)
  const sha = commands.find((c) => c.startsWith('SHA='))
  const notesFile = commands
    .find((c) => c.startsWith('gh release create '))
    .match(/ --notes-file <\((.+)\)$/)
  const check = twelve.match(/`(gh release view [^`\n]+)`/)
  assert.ok(check, 'the last step reads the published body with gh release view')

  const { clone, hex } = stepFourClone('published')
  const published = bash(clone, `VERSION=${VERSION}\n${sha}\n${notesFile[1]}`)
  assert.equal(published.status, 0, published.stderr)

  // A stand-in gh: GitHub keeps the body's trailing newline, and `gh ... -q .body` prints one more.
  const bin = join(scratch, 'bin')
  mkdirSync(bin)
  const stub = ['#!/bin/sh', 'printf \'%s\\n\' "$*" > "$STUB_ARGS"', 'cat "$STUB_BODY"', 'echo', '']
  writeFileSync(join(bin, 'gh'), stub.join('\n'), { mode: 0o755 })
  const ghArgs = join(scratch, 'gh-args')
  const ghBody = join(scratch, 'gh-body')
  const runCheck = (body) => {
    writeFileSync(ghBody, body)
    return bash(clone, `VERSION=${VERSION}\n${sha}\n${check[1]}`, {
      PATH: `${bin}:${process.env.PATH}`,
      STUB_ARGS: ghArgs,
      STUB_BODY: ghBody,
    })
  }

  const found = runCheck(published.stdout)
  assert.equal(found.status, 0, found.stderr)
  assert.equal(found.stdout, `APK SHA-256: ${hex}\n`, 'it prints the APK SHA-256 line')
  assert.equal(readFileSync(ghArgs, 'utf8'), `release view v${VERSION} --json body -q .body\n`)

  const other = createHash('sha256').update('another apk').digest('hex')
  for (const [why, body] of [
    ['notes without the line', read(NOTES)],
    ["another APK's SHA-256", `${read(NOTES)}\nAPK SHA-256: ${other}\n`],
  ]) {
    assert.notEqual(runCheck(body).status, 0, `it fails on ${why}`)
  }
})

// What a new reader does, in order, with nothing but adb: get adb, find the TV's IP address, turn
// on USB debugging by the menu the TV's Settings shows (and Network debugging where the TV has
// it), connect, allow (connecting again after "failed to authenticate"), install on the TV.
const adbOnly = (apk) => [
  'Android SDK Platform-Tools',
  'Settings, Network & Internet (Network on older TVs)',
  'Settings, Device Preferences, About',
  'Settings, System, About',
  'Android TV OS build',
  'Network debugging',
  '`adb connect <tv-ip>:5555`',
  'Allow debugging?',
  'failed to authenticate',
  '`adb connect <tv-ip>:5555` again',
  `\`adb -s <tv-ip>:5555 install ${apk}\``,
  'INSTALL_FAILED_UPDATE_INCOMPATIBLE',
  'Coming from a CI build',
  'node scripts/install-tv.mjs',
]

/** Text with each run of white space, a hard-wrapped line's end among them, made one space. */
const flat = (text) => text.replace(/\s+/g, ' ')

test('the README and the notes install with adb alone, in order, then name install-tv.mjs', () => {
  const [connect, install] = adbSteps('<tv-ip>', '<apk>')
  assert.equal(connect.join(' '), 'adb connect <tv-ip>:5555')
  assert.deepEqual(install.slice(0, 3), ['adb', '-s', '<tv-ip>:5555'])
  assert.deepEqual(install.slice(-3), ['install', '-r', '<apk>'])
  const readme = section(read('README.md'), 'Install on your TV')
  const setup = section(read(FIRST_NOTES), 'Setup')
  // the README installs the current release; the first notes, as tagged, their own
  for (const [name, text, apk] of [
    ['README.md', readme, APK],
    [FIRST_NOTES, setup, FIRST_APK],
  ]) {
    assertInOrder(flat(text), adbOnly(apk), name)
    assert.match(text, /Build\*\* seven times/, `${name}: the Device Preferences menu's Build row`)
    assert.match(text, /Developer options/, name)
    assert.match(text, /USB debugging/, name)
    // the path is told by the menu the TV shows, not by the TV's Android version or brand
    assert.doesNotMatch(text, /\*\*(Android TV 10|Google TV):\*\*/, name)
    const script = text.indexOf('node scripts/install-tv.mjs')
    const near = text.slice(Math.max(0, script - 120), script + 120)
    assert.match(near, /a clone[\s\S]*Node\.js/, `${name}: the script is for a clone with Node.js`)
  }
  assert.match(readme, /unzip/i, 'a CI artifact is a zip')
})

test('every adb command in the README and the notes is aimed at the TV', () => {
  for (const [name, text, least] of [
    ['README.md', read('README.md'), 3],
    [FIRST_NOTES, read(FIRST_NOTES), 3],
    // an install over the release before: connect, then install
    [FIXES_NOTES, read(FIXES_NOTES), 2],
    [NOTES, read(NOTES), 2],
  ]) {
    const commands = [...text.matchAll(/`adb ([^`]+)`/g)].map((m) => m[1])
    assert.ok(commands.length >= least, `${name} gives its adb commands`)
    for (const args of commands) {
      // `adb connect` names the TV; every other command picks it with -s (a phone may be attached)
      const aimed = args === 'connect <tv-ip>:5555' || args.startsWith('-s <tv-ip>:5555 ')
      assert.ok(aimed, `${name}: \`adb ${args}\` names the TV`)
    }
  }
  const ci = section(read(FIRST_NOTES), 'Coming from a CI build')
  assert.match(ci, /`adb -s <tv-ip>:5555 uninstall in\.openalgo\.tv`/)
})

test("install-tv.mjs's header gives the same menus and the second connect", () => {
  const source = read('scripts', 'install-tv.mjs')
  const header = flat(
    source
      .slice(0, source.indexOf('\nimport '))
      .split('\n')
      .map((line) => line.replace(/^\/\/ ?/, ''))
      .join('\n'),
  )
  for (const needle of [
    'Settings, Network & Internet (Network on older TVs)',
    'Settings, Device Preferences, About',
    'Build seven times',
    'Settings, System, About',
    'Android TV OS build seven times',
    'Network debugging',
    'Allow debugging?',
    'failed to authenticate',
  ]) {
    assert.ok(header.includes(needle), `the header says "${needle}"`)
  }
  assert.doesNotMatch(header, /Android TV 10|Google TV/)
})

/** The text of a Markdown list's step `n.`, up to the next line that does not continue it. */
function listStep(text, n) {
  const start = text.indexOf(`\n${n}. `)
  assert.ok(start >= 0, `there is a step ${n}`)
  const rest = text.slice(start + 1)
  const end = rest.search(/\n(?! {3})/)
  return end < 0 ? rest : rest.slice(0, end)
}

test("the TV signs in at the PC's LAN address or an https domain, never 127.0.0.1", () => {
  const notes = read(FIRST_NOTES)
  const setup = section(notes, 'Setup')
  const server = listStep(setup, 4)
  assert.match(server, /`http:\/\/<your-PC's-IP>:5000`/, "server step 4's LAN address")
  const tv = setup.slice(setup.indexOf('**On your TV**'))
  assert.ok(tv.length < setup.length, 'the notes have the TV steps')
  const readme = section(read('README.md'), 'Install on your TV')
  for (const [name, step] of [
    [`${FIRST_NOTES} Setup, the TV's step 6`, listStep(tv, 6)],
    ['README.md Install, step 6', listStep(readme, 6)],
  ]) {
    assert.match(step, /`http:\/\/<your-PC's-IP>:5000`/, `${name}: the PC's LAN address`)
    assert.match(step, /https domain/, `${name}: or the server's https domain`)
    assert.match(flat(step), /[Nn]ever `127\.0\.0\.1` or `localhost`/, name)
  }
  assert.match(flat(subsection(notes, 'Signing in')), /never `127\.0\.0\.1` or `localhost`/)
  for (const [name, text] of [
    ['README.md', read('README.md')],
    [FIRST_NOTES, notes],
    [NOTES, read(NOTES)],
  ]) {
    // a browser on the server's own PC opens it at 127.0.0.1, which on the TV is the TV
    assert.doesNotMatch(flat(text), /address you open OpenAlgo at in a browser/, name)
  }
})

test("the README gives the requirements before the install, and links the notes' Setup", () => {
  const readme = read('README.md')
  const requirements = readme.indexOf('\n## Requirements\n')
  assert.ok(requirements >= 0, 'the README has Requirements')
  assert.ok(requirements < readme.indexOf('\n## Install on your TV\n'), 'before Install')
  const needs = section(readme, 'Requirements')
  assert.match(needs, /device sign-in/, 'a server with device sign-in')
  assert.match(needs, /WebView 120 or later/, 'and the WebView check')
  assert.match(needs, /Settings, Apps, Android System WebView/)
  // the Setup is the first notes': the later notes are short and link it too
  const link = `Setup](docs/releases/v${FIRST_VERSION}.md#setup)`
  const cited = readme.match(/\bSetup\b/g)?.length ?? 0
  assert.ok(cited >= 1, "the README cites the notes' Setup")
  assert.equal(readme.split(link).length - 1, cited, 'each time as a link to it')
  assert.match(read(FIRST_NOTES), /\n## Setup\n/, 'the link has its heading')
})

test('the README and the notes name the same TVs, and how to check the WebView', () => {
  for (const [name, text] of [
    ['README.md', read('README.md')],
    [FIRST_NOTES, read(FIRST_NOTES)],
  ]) {
    assert.match(text, /Android TV 10 or later/, name)
    assert.match(text, /\bARM\b/, name)
    assert.doesNotMatch(text, /not offered/, name)
    assert.match(text, /WebView 120 or later/, name)
    assert.match(text, /Settings, Apps, Android System WebView/, `${name}: where its version is`)
    assert.match(text, /Play Store/, `${name}: where it is updated`)
  }
})

test('a debug build is told by its name or its failed install, not by a commit', () => {
  for (const [name, text] of [
    ['README.md', read('README.md')],
    [FIRST_NOTES, read(FIRST_NOTES)],
  ]) {
    assert.match(text, /-debugkey\.apk/, name)
    assert.match(text, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/, name)
    assert.match(text, /App not installed/, name)
    // the owner's own debug build was made after release signing came in, on another branch
    assert.doesNotMatch(text, /1a28834/, name)
    assert.doesNotMatch(flat(text), /before release signing came in/, name)
    assert.match(flat(text), /from a branch without release signing/, name)
  }
  const twelve = section(read(DESIGN), '12. Release')
  assert.match(flat(twelve), /built from a branch without release signing/)
  assert.doesNotMatch(flat(twelve), /built after `1a28834`/)
  const ci = section(read(FIRST_NOTES), 'Coming from a CI build')
  assert.match(ci, /ends in `-debugkey\.apk`, or the install fails that way/)
  const steps = ci.split('\n').filter((line) => /^\d+\. /.test(line))
  assert.equal(steps.length, 5, 'five steps')
  assert.match(steps[0], /OpenAlgo web first/)
  assert.match(ci.slice(ci.indexOf(steps[0]), ci.indexOf(steps[1])), /Changes made on this TV/)
  assert.match(steps[1], /Uninstall/)
  assert.match(ci.slice(ci.indexOf(steps[1]), ci.indexOf(steps[2])), /theme[\s\S]*Grid lines/)
  assert.match(steps[2], new RegExp(`Install ${FIRST_VERSION.replaceAll('.', '\\.')}`))
  assert.match(steps[3], /new code/)
  // the uninstall took the server's address with it: Setup's steps 6 to 8 again
  assert.match(steps[3], /Setup's steps 6 to 8/)
  assert.match(steps[3], /address/)
  // both sign-ins are named `OpenAlgo TV (<model>)` (src/core/auth/deviceName.ts). OpenAlgo's
  // Connected devices card shows a New badge for a grant under 24 hours old and "Approved on <day>"
  // (frontend/src/pages/ConnectedDevices.tsx, services/device_auth_service.py NEW_FOR); other
  // devices can sit between the two, so the old one is told by its date, not its place
  const remove = ci.slice(ci.indexOf(steps[4]))
  assert.match(remove, /Connected devices/)
  assert.match(remove, /`OpenAlgo TV \(MiTV-MOOQ0\)`/)
  assert.match(remove, /\*\*New\*\* badge/)
  assert.match(remove, /\*\*Approved on\*\*/)
  assert.match(remove, /\*\*Last used\*\*/)
  assert.match(remove, /\*\*Sign out\*\* on the old one/)
  assert.doesNotMatch(remove, /listed second/)
  assert.doesNotMatch(ci, /Sync now/, 'no Sync now first: it does not keep a change')
  assert.match(section(read(FIRST_NOTES), 'Known limits'), /no timed sync/i)
})

test('the README says 0.1.0 was the first release and names the latest', () => {
  const status = flat(section(read('README.md'), 'Status'))
  assert.match(status, new RegExp(`${FIRST_VERSION.replaceAll('.', '\\.')} was the first release`))
  assert.match(status, new RegExp(`${VERSION.replaceAll('.', '\\.')} is the latest`))
  assert.match(status, /installs over 0\.1\.0 and 0\.1\.1 with no new sign-in/)
  assert.match(status, /now also on Google Play/)
  assert.match(status, /as OpenAlgo web's `\/trading` chart does/)
  assert.match(status, /GitHub Releases/)
  assert.doesNotMatch(status, /will be the first release|until then/i)
  // the README installs the latest release's APK
  const install = section(read('README.md'), 'Install on your TV')
  assert.ok(install.includes(`\`${APK}\``), "the latest release's APK")
  assert.ok(!install.includes(`\`${FIRST_APK}\``), "not the first release's")
})

test("the record's TV and its checks are cited as the design holds them", () => {
  const design = read(DESIGN)
  const notes = read(FIRST_NOTES)
  // 1,841,820 kB is 1,842 MB, as the soak's MemAvailable line gives the total
  const six3 = subsection(design, '6.3 Performance')
  assert.equal(six3.match(/1,842 MB/g)?.length, 2, 'the TV and the soak give the same total')
  for (const [name, text] of [
    [DESIGN, design],
    [FIRST_NOTES, notes],
    [NOTES, read(NOTES)],
  ]) {
    assert.doesNotMatch(text, /1\.8 GB/, name)
    // Milestone 3's checks are in 5.0, 5.2, 5.4 and 6.3; 5.1 and 5.3 hold none
    assert.doesNotMatch(text, /5\.0 to 5\.4/, name)
  }
  const testing = section(notes, 'Testing behind this release')
  assert.match(testing, /1,842 MB/)
  assert.match(testing, /sections 5\.0, 5\.2, 5\.4 and 6\.3/)
  assert.match(testing, /Milestones 1 and 2 were checked on the same TV\./)
})

test('design 6.3 and 5.2 give memory in one unit, kB divided by 1,000, and say so', () => {
  // The readings were dumpsys meminfo's TOTAL and /proc/meminfo's MemAvailable, in kB, written
  // divided by 1,000 (the soak's 408,994 kB is its 409.0 MB); tv-check.mjs's own MB is kB / 1,024.
  const design = read(DESIGN).replaceAll('**', '')
  const six3 = flat(subsection(design, '6.3 Performance'))
  assert.match(six3, /divided by 1,000/, 'the unit is stated')
  assert.match(six3, /`tv-check\.mjs mem` prints[^.]*kB[^.]*1,024/, "and tv-check's own")
  assert.match(six3, /1,842 MB \(1,841,820 kB\)/, "the TV's total")
  assert.match(six3, /702 MB \(702,188 kB\)/, 'the least MemAvailable')
  assert.match(six3, /420 MB \(420,000 kB\)/, 'the limit')
  assert.match(six3, /409\.0 MB \(408,994 kB/, "the soak's highest")
  const checked = flat(design.slice(design.indexOf("Checked on the owner's TV (2 Dec 2026)")))
  assert.match(checked.slice(0, 300), /1,842 MB \(1,841,820 kB\)/, "5.2's header")
  assert.doesNotMatch(design, /MiB/, 'no second unit')
  const pairs = [...flat(design).matchAll(/([\d,]+(?:\.\d+)?) MB \(([\d,]+) kB/g)]
  assert.ok(pairs.length >= 5, 'the figures carry their kB')
  for (const [text, mb, kb] of pairs) {
    const decimals = mb.split('.')[1]?.length ?? 0
    const value = (Number(kb.replaceAll(',', '')) / 1000).toFixed(decimals)
    assert.equal(value, mb.replaceAll(',', ''), `${text}: kB divided by 1,000`)
  }
  const tvCheck = flat(read('scripts', 'tv-check.mjs').split('\nimport ')[0])
  assert.match(tvCheck, /1,024/, "tv-check.mjs's header says what its MB is")
  assert.match(tvCheck, /1,000/, 'and what design 6.3 uses')
})

test("design 11 names what the offline Expo check no longer compares with Expo's latest", () => {
  const eleven = flat(section(read(DESIGN), '11. Engineering practices'))
  const sentence = eleven.match(/[^.;]*no longer compares ([^;]*?) with Expo's latest[^.]*\./)
  assert.ok(sentence, 'design 11 says what the offline check no longer compares')
  const named = [...sentence[1].matchAll(/`([^`]+)`/g)].map((m) => m[1])
  assert.deepEqual(named, ['expo', 'jest', 'typescript', '@types/jest', '@types/react'])
  // each is the app's, and the installed expo's own list (what the offline check reads) lacks it
  const pkg = JSON.parse(read('package.json'))
  const app = { ...pkg.dependencies, ...pkg.devDependencies }
  const bundled = JSON.parse(read('node_modules', 'expo', 'bundledNativeModules.json'))
  for (const name of named) {
    assert.ok(name in app, `${name} is the app's`)
    assert.ok(!(name in bundled), `the installed expo's list has no ${name}`)
  }
  assert.match(sentence[0], /dependency change with its own check on the owner's TV/)
})

test('ruling M3-R6, release without e2e, is an owner decision that design 11 and 12 cite', () => {
  const design = read(DESIGN)
  const fourteen = section(design, '14. Owner decisions (2026-11-30)')
  const ruling = fourteen.split('\n').findIndex((line) => /M3-R6/.test(line))
  assert.ok(ruling >= 0, 'section 14 lists M3-R6')
  const item = fourteen
    .split('\n')
    .slice(ruling, ruling + 4)
    .join('\n')
  assert.match(item, /2026-12-03/)
  assert.match(item, /Release without e2e/)
  assert.match(item, /5\.0, 5\.2, 5\.4 and 6\.3/)
  const eleven = section(design, '11. Engineering practices')
  assert.match(eleven, /M3-R6/)
  assert.match(eleven, /`scripts\/release-check\.mjs`/)
  assert.match(eleven, /`scripts\/lib\/release\.mjs`/)
  assert.match(eleven, /0\.1\.0 notes/)
  assert.doesNotMatch(eleven, /signing only/)
  assert.match(section(design, '12. Release'), /M3-R6/)
})

test("shared-from-mobile lists the build action, the TV's own file, apart from the whole copies", () => {
  const r1 = section(
    read('docs', 'shared-from-mobile.md'),
    'Release signing and the release check (release 0.1.0, task R1)',
  )
  const whole = r1.split('\n- ')[1]
  assert.match(whole, /`scripts\/release\.test\.mjs`/, 'the whole-file copies')
  assert.doesNotMatch(whole, /action\.yml/)
  assert.match(r1, /`\.github\/actions\/android-build\/action\.yml` is the TV's own file/)
  assert.match(r1, /`e2191e4`/)
})
