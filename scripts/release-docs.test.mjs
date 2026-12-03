// The release docs say exactly what is true (Milestone 3 tasks 9e and 9f). The notes that are
// tagged carry no placeholder: the APK is built after they are committed, so design section 12's
// publish step adds its SHA-256 to the release page after them, and this runs that step's shell on
// a release-check .sha256 in a clone switched to the merge commit, then the last step's check of
// the published body on what gh prints of it. The notes' certificate is RELEASE_CERT_SHA256. The
// README and the notes install with adb alone, in the order a new reader takes, before naming
// scripts/install-tv.mjs; they name the same TVs, tell a debug build by its name or its failed
// install (not by a commit), and say how to check the WebView. Ruling M3-R6 (release without e2e)
// is in design 14, and 11 and 12 cite it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  const notes = read(NOTES)
  assert.doesNotMatch(notes, /filled in|placeholder/i)
  assert.doesNotMatch(notes, /SHA-256: `</)
  const verify = section(notes, 'Verify')
  // true in the repository's copy and in the release body alike
  assert.ok(
    verify.includes(
      `The APK's SHA-256 is on the v${VERSION} release page on GitHub (the last line of the release notes there)`,
    ),
  )
  assert.doesNotMatch(verify, /these notes|this release page|\bbelow\b/i)
  assert.ok(verify.includes(`\`${APK}\``))
  assert.ok(verify.includes(`\`${APK}.sha256\``))
  assert.ok(verify.includes(RELEASE_CERT_SHA256), "the certificate is CI's expected one")
})

/** Section 12's sh block, one command per line (indent and line continuations removed). */
function shCommands(twelve) {
  const block = twelve.match(/\n( *)```sh\n([\s\S]*?)\n\1```\n/)
  assert.ok(block, 'section 12 has the publish commands in a sh block')
  return block[2]
    .split('\n')
    .map((line) => line.slice(block[1].length))
    .join('\n')
    .replace(/ \\\n\s*/g, ' ')
    .split('\n')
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

/**
 * Step 4's clone as a git repository whose checkout is a commit after the merge commit, with other
 * notes: the publish block has to switch to the merge commit to read the notes the tag holds.
 */
function laterClone(name) {
  const { clone, hex } = stepFourClone(name)
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: clone, encoding: 'utf8', env: isolatedEnv() })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  writeFileSync(join(clone, '.gitignore'), 'dist-release/\n')
  git('init', '-q')
  git('add', '.')
  git('commit', '-q', '-m', 'the merge commit')
  const merge = git('rev-parse', 'HEAD')
  writeFileSync(join(clone, NOTES), 'Notes written after the merge commit.\n')
  git('commit', '-q', '-am', 'a later commit')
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
// on USB debugging (Android TV 10, then Google TV), connect, allow, install.
const ADB_ONLY = [
  'Android SDK Platform-Tools',
  'Settings, Network',
  'Settings, Device Preferences, About',
  'Settings, System, About',
  'Android TV OS build',
  '`adb connect <tv-ip>:5555`',
  'Allow debugging?',
  `\`adb install ${APK}\``,
  'INSTALL_FAILED_UPDATE_INCOMPATIBLE',
  'Coming from a CI build',
  'node scripts/install-tv.mjs',
]

test('the README and the notes install with adb alone, in order, then name install-tv.mjs', () => {
  const [connect, install] = adbSteps('<tv-ip>', '<apk>')
  assert.equal(connect.join(' '), 'adb connect <tv-ip>:5555')
  assert.deepEqual(install.slice(-3), ['install', '-r', '<apk>'])
  const readme = section(read('README.md'), 'Install on your TV')
  const setup = section(read(NOTES), 'Setup')
  for (const [name, text] of [
    ['README.md', readme],
    [NOTES, setup],
  ]) {
    assertInOrder(text, ADB_ONLY, name)
    assert.match(text, /Build\*\* seven times/, `${name}: Android TV 10's Build row`)
    assert.match(text, /Developer options/, name)
    assert.match(text, /USB debugging/, name)
    const script = text.indexOf('node scripts/install-tv.mjs')
    const near = text.slice(Math.max(0, script - 120), script + 120)
    assert.match(near, /a clone[\s\S]*Node\.js/, `${name}: the script is for a clone with Node.js`)
  }
  assert.match(readme, /unzip/i, 'a CI artifact is a zip')
})

test('the README and the notes name the same TVs, and how to check the WebView', () => {
  for (const [name, text] of [
    ['README.md', read('README.md')],
    [NOTES, read(NOTES)],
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
    [NOTES, read(NOTES)],
  ]) {
    assert.match(text, /-debugkey\.apk/, name)
    assert.match(text, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/, name)
    assert.match(text, /App not installed/, name)
    // the owner's own debug build was made after release signing came in, on another branch
    assert.doesNotMatch(text, /1a28834/, name)
  }
  const ci = section(read(NOTES), 'Coming from a CI build')
  assert.match(ci, /ends in `-debugkey\.apk`, or the install fails that way/)
  const steps = ci.split('\n').filter((line) => /^\d+\. /.test(line))
  assert.equal(steps.length, 5, 'five steps')
  assert.match(steps[0], /OpenAlgo web first/)
  assert.match(ci.slice(ci.indexOf(steps[0]), ci.indexOf(steps[1])), /Changes made on this TV/)
  assert.match(steps[1], /Uninstall/)
  assert.match(ci.slice(ci.indexOf(steps[1]), ci.indexOf(steps[2])), /theme[\s\S]*Grid lines/)
  assert.match(steps[2], new RegExp(`Install ${VERSION.replaceAll('.', '\\.')}`))
  assert.match(steps[3], /new code/)
  assert.match(ci.slice(ci.indexOf(steps[4])), /Connected devices/)
  assert.doesNotMatch(ci, /Sync now/, 'no Sync now first: it does not keep a change')
  assert.match(section(read(NOTES), 'Known limits'), /no timed sync/i)
})

test('the README says 0.1.0 is the first release', () => {
  const status = section(read('README.md'), 'Status')
  assert.match(status, new RegExp(`${VERSION.replaceAll('.', '\\.')} is the first release`))
  assert.match(status, /GitHub Releases/)
  assert.doesNotMatch(status, /will be the first release|until then/i)
})

test("the record's TV and its checks are cited as the design holds them", () => {
  const design = read(DESIGN)
  const notes = read(NOTES)
  // 1,841,820 kB is 1,842 MB, as the soak's MemAvailable line gives the total
  const six3 = subsection(design, '6.3 Performance')
  assert.equal(six3.match(/1,842 MB/g)?.length, 2, 'the TV and the soak give the same total')
  for (const [name, text] of [
    [DESIGN, design],
    [NOTES, notes],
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
