// The release docs say exactly what is true (Milestone 3 task 9e). The notes that are tagged carry
// no placeholder: the APK is built after they are committed, so design section 12's publish step
// adds its SHA-256 to the release page after them, and this runs that step's shell on a
// release-check .sha256. The notes' certificate is RELEASE_CERT_SHA256; the README installs with
// adb alone, as scripts/install-tv.mjs does, before naming the script; and the README and the
// notes name the same TVs.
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

test('the notes hold no placeholder, and say the APK SHA-256 line is on the release page', () => {
  const notes = read(NOTES)
  assert.doesNotMatch(notes, /filled in|placeholder/i)
  assert.doesNotMatch(notes, /SHA-256: `</)
  const verify = section(notes, 'Verify')
  assert.match(verify, /APK SHA-256/)
  assert.match(verify, /release page/)
  assert.ok(verify.includes(`\`${releaseApkName(VERSION)}\``))
  assert.ok(verify.includes(`\`${releaseApkName(VERSION)}.sha256\``))
  assert.ok(verify.includes(RELEASE_CERT_SHA256), "the certificate is CI's expected one")
})

test("design 12 publishes the notes with release-check's SHA-256 after them", () => {
  const twelve = section(read(DESIGN), '12. Release')
  assert.doesNotMatch(twelve, /placeholder/i)
  const block = twelve.match(/\n( *)```sh\n([\s\S]*?)\n\1```\n/)
  assert.ok(block, 'section 12 has the publish commands in a sh block')
  const commands = block[2]
    .split('\n')
    .map((line) => line.slice(block[1].length))
    .join('\n')
    .replace(/ \\\n\s*/g, ' ')
    .split('\n')
  const sha = commands.find((c) => c.startsWith('SHA='))
  const publish = commands.find((c) => c.startsWith('gh release create '))
  assert.ok(sha && publish, 'the block sets SHA and runs gh release create')
  assert.match(publish, /--verify-tag/)
  for (const asset of [releaseApkName('$VERSION'), `${releaseApkName('$VERSION')}.sha256`]) {
    assert.ok(publish.includes(`"dist-release/${asset}"`), `it uploads dist-release/${asset}`)
  }
  const notesFile = publish.match(/ --notes-file <\((.+)\)$/)
  assert.ok(notesFile, 'the release body is a process substitution')

  // a clone's root after step 4: the notes, and release-check's dist-release/
  const clone = join(scratch, 'clone')
  mkdirSync(join(clone, 'dist-release'), { recursive: true })
  mkdirSync(join(clone, 'docs', 'releases'), { recursive: true })
  writeFileSync(join(clone, NOTES), read(NOTES))
  const hex = createHash('sha256').update('an apk').digest('hex')
  writeFileSync(
    join(clone, 'dist-release', `${releaseApkName(VERSION)}.sha256`),
    sha256Line(hex, releaseApkName(VERSION)),
  )
  const body = `VERSION=${VERSION}\n${sha}\n${notesFile[1]}`
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', body], {
    cwd: clone,
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, `${read(NOTES)}\nAPK SHA-256: ${hex}\n`)
})

test('the README installs with adb alone, as install-tv.mjs does, and names the script after', () => {
  const install = section(read('README.md'), 'Install on your TV')
  const [connect, install1] = adbSteps('<tv-ip>', '<apk>')
  assert.ok(install.includes(`\`${connect.join(' ')}\``), connect.join(' '))
  assert.deepEqual(install1.slice(-3), ['install', '-r', '<apk>'])
  const plain = install.indexOf('`adb install <apk>`')
  assert.ok(plain >= 0, 'the plain path runs adb install')
  assert.ok(install.indexOf('node scripts/install-tv.mjs') > plain, 'the script comes after')
  assert.match(install, /unzip/i, 'a CI artifact is a zip')
})

test('the README and the notes name the same TVs, and what an uninstall of a debug build loses', () => {
  const readme = read('README.md')
  const notes = read(NOTES)
  for (const [name, text] of [
    ['README.md', readme],
    [NOTES, notes],
  ]) {
    assert.match(text, /Android TV 10 or later/, name)
    assert.match(text, /\bARM\b/, name)
    assert.doesNotMatch(text, /not offered/, name)
    // every debug-key build is named -debugkey.apk; the release key signs from 1a28834 on
    assert.match(text, /-debugkey\.apk/, name)
    assert.match(text, /1a28834/, name)
  }
  const ci = section(notes, 'Coming from a CI build')
  assert.match(ci, /Changes made on this TV/)
  assert.match(ci, /Sync now/)
  assert.match(section(notes, 'Known limits'), /no timed sync/i)
})
