// Checks on a TV over the network (plan M2, Task 6 step 4 and Task 11), with adb:
//   node scripts/tv-check.mjs <tv-ip[:port]> launch
//   node scripts/tv-check.mjs <tv-ip[:port]> shot <name>        a screenshot, <out>/<name>.png
//   node scripts/tv-check.mjs <tv-ip[:port]> keys <key> [...]   remote keys, in order
//   node scripts/tv-check.mjs <tv-ip[:port]> log [name]         logcat, <out>/<name>.txt, scanned
//   node scripts/tv-check.mjs <tv-ip[:port]> mem [name]         meminfo, <out>/<name>.txt, summed
// Add `--out <dir>` for another folder than dist-tv/checks (git-ignored). Keys: up, down, left,
// right, select, back, playPause, menu.
//
// `log` scans the dump for token-shaped text (an `oadr_` refresh token, a Bearer credential, a
// JWT-shaped token, a run of 64 hex characters) and prints the line numbers and kinds, never the
// text; it exits 1 when it finds any. `mem` reads the app's `dumpsys meminfo` and then that of
// every WebView renderer process (`sandboxed_process` in `ps -A`; TV design 6.3), and prints their
// total PSS in kB and, beside it, the kB divided by 1,024 (labelled MB). Design 6.3 writes memory
// as kB divided by 1,000, so compare the kB with its limits. The TV needs USB debugging on (README,
// Install on your TV).
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGE = 'in.openalgo.tv'
const OUT = 'dist-tv/checks'

/** @typedef {'up'|'down'|'left'|'right'|'select'|'back'|'playPause'|'menu'} RemoteKey */

/** The Android key code each remote key sends. @type {Record<RemoteKey, string>} */
export const KEYS = Object.freeze({
  up: 'KEYCODE_DPAD_UP',
  down: 'KEYCODE_DPAD_DOWN',
  left: 'KEYCODE_DPAD_LEFT',
  right: 'KEYCODE_DPAD_RIGHT',
  select: 'KEYCODE_DPAD_CENTER',
  back: 'KEYCODE_BACK',
  playPause: 'KEYCODE_MEDIA_PLAY_PAUSE',
  menu: 'KEYCODE_MENU',
})

/** The app's meminfo, then each WebView renderer's, by its pid (mksh's `read`: no awk needed). */
const MEMINFO =
  `dumpsys meminfo ${PACKAGE}; ` +
  'ps -A | grep sandboxed_process | while read -r user pid rest; do dumpsys meminfo "$pid"; done'

/**
 * The adb commands of one check, each `{cmd}` or `{cmd, stdoutTo}` (its output saved to that
 * file). Every check connects first. Pure; the CLI runs them.
 * @param {string} host
 * @param {{ what: 'launch'|'shot'|'log'|'mem'|'keys'; out?: string; name?: string; keys?: RemoteKey[] }} o
 * @returns {Array<{ cmd: string[]; stdoutTo?: string }>}
 */
export function checkSteps(host, o) {
  const address = String(host ?? '').trim()
  if (address === '') throw new Error("Give the TV's address, for example 192.168.1.9")
  const target = address.includes(':') ? address : `${address}:5555`
  const adb = (...args) => ['adb', '-s', target, ...args]
  const out = o.out ?? OUT
  const to = (name, ext) => join(out, `${name}.${ext}`)
  const connect = { cmd: ['adb', 'connect', target] }
  switch (o.what) {
    case 'launch':
      return [
        connect,
        {
          cmd: adb(
            'shell',
            'monkey',
            '-p',
            PACKAGE,
            '-c',
            'android.intent.category.LEANBACK_LAUNCHER',
            '1',
          ),
        },
      ]
    case 'shot':
      return [
        connect,
        { cmd: adb('exec-out', 'screencap', '-p'), stdoutTo: to(o.name ?? 'shot', 'png') },
      ]
    case 'keys': {
      const keys = o.keys ?? []
      if (keys.length === 0) throw new Error(`Name a key: ${Object.keys(KEYS).join(', ')}`)
      const codes = keys.map((k) => {
        if (!Object.hasOwn(KEYS, k)) {
          throw new Error(`No remote key ${k}: ${Object.keys(KEYS).join(', ')}`)
        }
        return KEYS[k]
      })
      return [connect, { cmd: adb('shell', 'input', 'keyevent', ...codes) }]
    }
    case 'log':
      return [connect, { cmd: adb('logcat', '-d'), stdoutTo: to(o.name ?? 'logcat', 'txt') }]
    case 'mem':
      return [connect, { cmd: adb('shell', MEMINFO), stdoutTo: to(o.name ?? 'meminfo', 'txt') }]
    default:
      throw new Error(`No check ${o.what}: launch, shot, keys, log or mem`)
  }
}

/** Token-shaped text, by kind (src/core/log/logger.ts redacts the same shapes). */
const TOKENS = [
  ['an oadr_ refresh token', /\boadr_[A-Za-z0-9_-]{8,}/],
  // the logger's own "Bearer [redacted]" is not one
  ['a Bearer credential', /\bBearer\s+[A-Za-z0-9._~+/=-]+/i],
  ['a JWT-shaped token', /\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/],
]
const HEX_RUN = /[0-9a-fA-F]{64,}/g

/** One line per token-shaped find in `text`: its line number and kind, never the text. */
export function scanLog(text) {
  const found = []
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    for (const [kind, re] of TOKENS) if (re.test(line)) found.push(`line ${i + 1}: ${kind}`)
    for (const m of line.matchAll(HEX_RUN)) {
      found.push(`line ${i + 1}: a run of ${m[0].length} hex characters`)
    }
  }
  return found
}

/**
 * The total PSS of every process in a meminfo dump, in kB: each `** MEMINFO in pid` block's App
 * Summary total, `TOTAL PSS:` (Android 11 and later) or `TOTAL:` (Android 10), summed; null when
 * no block has one.
 * @returns {{ totalPssKb: number | null }}
 */
export function memSummary(text) {
  const blocks = text.split(/^\*\* MEMINFO in pid /m)
  let total = null
  for (const block of blocks) {
    const m = /^\s*TOTAL PSS:\s+(\d+)/m.exec(block) ?? /^\s*TOTAL:\s+(\d+)/m.exec(block)
    if (m) total = (total ?? 0) + Number(m[1])
  }
  return { totalPssKb: total }
}

/** The command line as a check: `<host> <what> [args...] [--out <dir>]`. */
function parse(argv) {
  const args = [...argv]
  let out
  const at = args.indexOf('--out')
  if (at >= 0) {
    out = args[at + 1]
    args.splice(at, 2)
  }
  const [host, what, ...rest] = args
  if (what === 'keys') return { host, o: { what, out, keys: rest } }
  return { host, o: { what, out, name: rest[0] } }
}

function main(argv) {
  const { host, o } = parse(argv)
  if (!o.what) {
    console.error(
      'Usage: node scripts/tv-check.mjs <tv-ip[:port]> launch | shot <name> | keys <key>... | log [name] | mem [name] [--out <dir>]',
    )
    return 2
  }
  let steps
  try {
    steps = checkSteps(host, o)
  } catch (error) {
    console.error(error.message)
    return 2
  }
  let saved = null
  for (const { cmd, stdoutTo } of steps) {
    const [bin, ...args] = cmd
    console.log(`$ ${cmd.join(' ')}${stdoutTo ? ` > ${stdoutTo}` : ''}`)
    const r = spawnSync(bin, args, {
      stdio: stdoutTo ? ['ignore', 'pipe', 'inherit'] : 'inherit',
      maxBuffer: 256 * 1024 * 1024,
    })
    if (r.error) {
      console.error(`Could not run ${bin}: ${r.error.message}`)
      return 1
    }
    if (r.status !== 0) return r.status ?? 1
    if (stdoutTo) {
      mkdirSync(dirname(stdoutTo), { recursive: true })
      writeFileSync(stdoutTo, r.stdout)
      saved = stdoutTo
      console.log(`saved ${stdoutTo} (${r.stdout.length} B)`)
    }
  }
  if (o.what === 'log' && saved) {
    const found = scanLog(readFileSync(saved, 'utf8'))
    for (const line of found) console.log(line)
    console.log(
      found.length ? `FAILED: ${found.length} token-shaped find(s)` : 'ok: no token-shaped text',
    )
    return found.length ? 1 : 0
  }
  if (o.what === 'mem' && saved) {
    const { totalPssKb } = memSummary(readFileSync(saved, 'utf8'))
    console.log(
      totalPssKb === null
        ? 'no total PSS found (is the app running?)'
        : `total PSS (app and renderers): ${totalPssKb} kB (${(totalPssKb / 1024).toFixed(1)} MB)`,
    )
  }
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
