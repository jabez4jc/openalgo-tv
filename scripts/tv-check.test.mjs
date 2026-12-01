// The checks run on the owner's TV over adb (plan M2, Task 6 step 4 and Task 11): launch the app,
// take a screenshot, press remote keys, dump the log and scan it for token-shaped text, and read
// the app's and the WebView renderer's memory. The steps are pure; the CLI runs them.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkSteps, KEYS, memSummary, scanLog } from './tv-check.mjs'

const HOST = '192.168.1.9'
const T = '192.168.1.9:5555'
const CONNECT = { cmd: ['adb', 'connect', T] }
const SAMPLE = readFileSync(new URL('./fixtures/meminfo-sample.txt', import.meta.url), 'utf8')

test('launch connects, then opens the app from the TV launcher', () => {
  assert.deepEqual(checkSteps(HOST, { what: 'launch' }), [
    CONNECT,
    {
      cmd: [
        'adb',
        '-s',
        T,
        'shell',
        'monkey',
        '-p',
        'in.openalgo.tv',
        '-c',
        'android.intent.category.LEANBACK_LAUNCHER',
        '1',
      ],
    },
  ])
})

test('a host with a port keeps it', () => {
  const [connect, launch] = checkSteps('192.168.1.9:37099', { what: 'launch' })
  assert.deepEqual(connect, { cmd: ['adb', 'connect', '192.168.1.9:37099'] })
  assert.deepEqual(launch?.cmd.slice(0, 3), ['adb', '-s', '192.168.1.9:37099'])
})

test('shot is exec-out screencap -p, to <out>/<name>.png', () => {
  assert.deepEqual(checkSteps(HOST, { what: 'shot', out: 'dist-tv/checks', name: 'first-chart' }), [
    CONNECT,
    {
      cmd: ['adb', '-s', T, 'exec-out', 'screencap', '-p'],
      stdoutTo: 'dist-tv/checks/first-chart.png',
    },
  ])
})

test('keys are one input keyevent, in the order given', () => {
  assert.deepEqual(checkSteps(HOST, { what: 'keys', keys: ['left', 'select', 'playPause'] }), [
    CONNECT,
    {
      cmd: [
        'adb',
        '-s',
        T,
        'shell',
        'input',
        'keyevent',
        'KEYCODE_DPAD_LEFT',
        'KEYCODE_DPAD_CENTER',
        'KEYCODE_MEDIA_PLAY_PAUSE',
      ],
    },
  ])
  assert.deepEqual(KEYS, {
    up: 'KEYCODE_DPAD_UP',
    down: 'KEYCODE_DPAD_DOWN',
    left: 'KEYCODE_DPAD_LEFT',
    right: 'KEYCODE_DPAD_RIGHT',
    select: 'KEYCODE_DPAD_CENTER',
    back: 'KEYCODE_BACK',
    playPause: 'KEYCODE_MEDIA_PLAY_PAUSE',
    menu: 'KEYCODE_MENU',
  })
  assert.throws(() => checkSteps(HOST, { what: 'keys', keys: ['home'] }), /home/)
  assert.throws(() => checkSteps(HOST, { what: 'keys', keys: [] }), /key/)
})

test('mem reads dumpsys meminfo in.openalgo.tv, then every sandboxed_process pid from ps -A', () => {
  const steps = checkSteps(HOST, { what: 'mem', out: 'o', name: 'four-panes' })
  assert.equal(steps.length, 2)
  assert.deepEqual(steps[0], CONNECT)
  const mem = steps[1]
  assert.equal(mem?.stdoutTo, 'o/four-panes.txt')
  assert.deepEqual(mem?.cmd.slice(0, 4), ['adb', '-s', T, 'shell'])
  assert.equal(mem?.cmd.length, 5)
  const sh = mem?.cmd[4] ?? ''
  const app = sh.indexOf('dumpsys meminfo in.openalgo.tv')
  const ps = sh.indexOf('ps -A')
  assert.ok(app >= 0 && ps > app, sh)
  assert.match(sh.slice(ps), /sandboxed_process/)
  assert.match(sh.slice(ps), /dumpsys meminfo "\$\w+"/)
})

test('log dumps logcat to <out>/<name>.txt', () => {
  assert.deepEqual(checkSteps(HOST, { what: 'log', out: 'o', name: 'after-keys' }), [
    CONNECT,
    { cmd: ['adb', '-s', T, 'logcat', '-d'], stdoutTo: 'o/after-keys.txt' },
  ])
})

test('the defaults: dist-tv/checks, and a name for each kind', () => {
  assert.equal(checkSteps(HOST, { what: 'log' })[1]?.stdoutTo, 'dist-tv/checks/logcat.txt')
  assert.equal(checkSteps(HOST, { what: 'mem' })[1]?.stdoutTo, 'dist-tv/checks/meminfo.txt')
  assert.equal(checkSteps(HOST, { what: 'shot' })[1]?.stdoutTo, 'dist-tv/checks/shot.png')
  assert.throws(() => checkSteps(HOST, { what: 'reboot' }), /reboot/)
})

test('an empty host throws "Give the TV\'s address"', () => {
  assert.throws(() => checkSteps('', { what: 'launch' }), /Give the TV's address/)
  assert.throws(() => checkSteps('  ', { what: 'shot' }), /Give the TV's address/)
})

test('scanLog reports a refresh token, a Bearer credential and a 64-hex run by line number only', () => {
  // built at run time: no token-shaped text is committed
  const refresh = `oadr_${randomBytes(32).toString('base64url')}`
  const hex = randomBytes(32).toString('hex')
  const text = [
    '12-01 09:30:00.000  4321  4400 I ReactNativeJS: [chart] open 2100 ms, panes 1, csp on',
    `12-01 09:30:01.000  4321  4400 I ReactNativeJS: token ${refresh}`,
    '12-01 09:30:02.000  4321  4400 I ReactNativeJS: Authorization: Bearer x',
    `12-01 09:30:03.000  4321  4400 I chromium: key=${hex}`,
    '12-01 09:30:04.000  4321  4400 I ReactNativeJS: [http] Bearer [redacted] 200',
    `12-01 09:30:05.000  4321  4400 I ReactNativeJS: ${hex.slice(1)}`,
  ].join('\n')
  const found = scanLog(text)
  assert.deepEqual(found, [
    'line 2: an oadr_ refresh token',
    'line 3: a Bearer credential',
    'line 4: a run of 64 hex characters',
  ])
  // never the text
  for (const line of found) {
    assert.ok(!line.includes(refresh.slice(5, 15)))
    assert.ok(!line.includes(hex.slice(0, 10)))
  }
  assert.deepEqual(scanLog('nothing here\r\nor here'), [])
  // a line with two kinds names both
  assert.deepEqual(scanLog(`Bearer ${refresh}`), [
    'line 1: an oadr_ refresh token',
    'line 1: a Bearer credential',
  ])
})

test('memSummary reads the TOTAL PSS: and the App Summary TOTAL: forms of the sample', () => {
  // the app (Android 10's App Summary "TOTAL:") and the WebView renderer ("TOTAL PSS:")
  assert.deepEqual(memSummary(SAMPLE), { totalPssKb: 128_310 + 108_116 })
  const [head, renderer] = SAMPLE.split('** MEMINFO in pid 4388')
  assert.deepEqual(memSummary(head ?? ''), { totalPssKb: 128_310 })
  assert.deepEqual(memSummary(`** MEMINFO in pid 4388${renderer}`), { totalPssKb: 108_116 })
  // the table's own TOTAL row is not the summary, and "TOTAL SWAP PSS:" is not a total
  assert.deepEqual(memSummary('        TOTAL   128310    87164\n  TOTAL SWAP PSS:        0\n'), {
    totalPssKb: null,
  })
  assert.deepEqual(memSummary('No process found for: in.openalgo.tv'), { totalPssKb: null })
})
