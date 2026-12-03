// CI's "Expo dependency versions" step is decided by the commit alone (Milestone 3 task 9f, fix
// round 1). Online, `expo install --check` compares the installed packages with Expo's versions
// API, which moves when Expo publishes a patch: on 2 Dec 2026 a0cfdde's green CI turned red for
// every later commit with no change to package.json or the lockfile, and no run could build the
// APK. With EXPO_OFFLINE the check compares them with the list the installed `expo` ships
// (node_modules/expo/bundledNativeModules.json), which only a commit changes. Offline it still
// fails a package that list does not allow (`expo start` skips its own check offline; `expo
// install --check` must not), so it is the same check, made reproducible.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8')
const scratch = mkdtempSync(join(tmpdir(), 'expo-check-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const CLI = join(root, 'node_modules', 'expo', 'bin', 'cli')
const STEP = 'Expo dependency versions'

/** A workflow's job, from its key to the next job's. */
function job(yaml, name) {
  const start = yaml.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the workflow has a ${name} job`)
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

/** A job step's one-line `run:` and its `env:` map (quoted string values, as ci.yml writes them). */
function step(jobText, name) {
  const start = jobText.indexOf(`      - name: ${name}\n`)
  assert.ok(start >= 0, `the job has a "${name}" step`)
  const rest = jobText.slice(start + 1)
  const end = rest.search(/\n {6}- name: /)
  const lines = (end < 0 ? rest : rest.slice(0, end + 1)).split('\n')
  const env = {}
  let inEnv = false
  let run = null
  for (const line of lines.slice(1)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    if (line.startsWith('          ') && inEnv) {
      const m = line.match(/^ {10}([A-Z][A-Z0-9_]*): "([^"]*)"$/)
      assert.ok(m, `"${name}" env line is KEY: "value": ${line}`)
      env[m[1]] = m[2]
      continue
    }
    inEnv = line === '        env:'
    const r = line.match(/^ {8}run: (.+)$/)
    if (r) run = r[1]
  }
  return { run, env }
}

const ci = read('.github', 'workflows', 'ci.yml')
const checks = job(ci, 'checks')
const expoCheck = step(checks, STEP)

/** Runs `expo install --check` in `cwd` with the step's env and nothing else that steers it. */
function expoInstallCheck(cwd) {
  const env = { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' }
  delete env.EXPO_OFFLINE
  return spawnSync(process.execPath, [CLI, 'install', '--check'], {
    cwd,
    encoding: 'utf8',
    env: { ...env, ...expoCheck.env },
    timeout: 120_000,
  })
}

test("CI's Expo dependency check compares with the installed expo's own list (EXPO_OFFLINE)", () => {
  assert.equal(expoCheck.run, 'npx expo install --check')
  assert.deepEqual(expoCheck.env, { EXPO_OFFLINE: '1' })
  // on this step only, not the workflow: nothing else in CI is steered by it
  assert.equal((ci.match(/EXPO_OFFLINE:/g) ?? []).length, 1)
})

test("CI's Expo dependency step, with its own env, passes at this commit's lockfile", () => {
  const r = expoInstallCheck(root)
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`)
  assert.match(`${r.stdout}${r.stderr}`, /Dependencies are up to date/)
})

test('with the same env, the check still fails a package the installed expo does not allow', () => {
  const bundled = JSON.parse(read('node_modules', 'expo', 'bundledNativeModules.json'))
  const range = bundled['expo-file-system']
  const m = /^~(\d+\.\d+\.\d+)$/.exec(range)
  assert.ok(m, `expo lists expo-file-system as ~x.y.z: ${range}`)

  // a project with this repository's expo and one expo-file-system the test chooses
  const project = join(scratch, 'project')
  const fs = join(project, 'node_modules', 'expo-file-system')
  mkdirSync(fs, { recursive: true })
  symlinkSync(join(root, 'node_modules', 'expo'), join(project, 'node_modules', 'expo'), 'dir')
  writeFileSync(
    join(project, 'package.json'),
    `${JSON.stringify({
      name: 'expo-check-fixture',
      version: '1.0.0',
      dependencies: { expo: '*', 'expo-file-system': '*' },
    })}\n`,
  )
  const install = (version) =>
    writeFileSync(
      join(fs, 'package.json'),
      `${JSON.stringify({ name: 'expo-file-system', version })}\n`,
    )

  install('1.0.0')
  const bad = expoInstallCheck(project)
  const badOut = `${bad.stdout}${bad.stderr}`
  assert.equal(bad.status, 1, badOut)
  assert.ok(badOut.includes(`expo-file-system@1.0.0 - expected version: ${range}`), badOut)
  assert.match(badOut, /Found outdated dependencies/)

  install(m[1])
  const good = expoInstallCheck(project)
  assert.equal(good.status, 0, `${good.stdout}${good.stderr}`)
  assert.match(`${good.stdout}${good.stderr}`, /Dependencies are up to date/)
})
