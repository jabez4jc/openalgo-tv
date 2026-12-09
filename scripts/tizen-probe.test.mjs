// Building the Tizen probe (tizen/probe) for a Samsung TV or monitor.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildProbe, packWgt, serverOrigin } from './tizen-probe.mjs'

test("OpenAlgo's address becomes its origin", () => {
  assert.equal(serverOrigin('http://192.168.1.5:5000'), 'http://192.168.1.5:5000')
  assert.equal(serverOrigin(' http://192.168.1.5:5000/ '), 'http://192.168.1.5:5000')
  assert.equal(serverOrigin('https://algo.example.in'), 'https://algo.example.in')
})

test('an address with a path, query, user or another scheme is refused', () => {
  for (const bad of [
    '',
    '192.168.1.5:5000',
    'ftp://192.168.1.5',
    'http://192.168.1.5:5000/trading',
    'http://192.168.1.5:5000/?x=1',
    'http://u:p@192.168.1.5:5000',
  ]) {
    assert.throws(() => serverOrigin(bad), /Give OpenAlgo's address/, bad)
  }
})

test('the build holds the probe, the icon and the server, and nothing else of the repo', () => {
  const out = mkdtempSync(join(tmpdir(), 'probe-'))
  try {
    const files = buildProbe(process.cwd(), out, 'http://192.168.1.5:5000')
    assert.deepEqual(files, [
      'config.xml',
      'frame-src.js',
      'frame.html',
      'frame.js',
      'icon.png',
      'index.html',
      'probe-config.js',
      'probe.css',
      'probe.js',
    ])
    // The srcdoc frame's inline script is allowed by its hash, and by nothing looser
    const frame = readFileSync(join(out, 'frame.js'), 'utf8')
    const hash = createHash('sha256').update(frame).digest('base64')
    const config = readFileSync(join(out, 'config.xml'), 'utf8')
    assert.match(
      config,
      new RegExp(`script-src 'self' file: 'sha256-${hash.replace(/[+/]/g, '\\$&')}'`),
    )
    assert.doesNotMatch(config, /unsafe-inline|\{\{/)
    assert.equal(
      readFileSync(join(out, 'frame-src.js'), 'utf8'),
      `window.FRAME_SCRIPT = ${JSON.stringify(frame)}\n`,
    )
    assert.equal(
      readFileSync(join(out, 'probe-config.js'), 'utf8'),
      'window.PROBE = {"server":"http://192.168.1.5:5000"}\n',
    )
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('the .wgt is the build, zipped with config.xml at its root', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'probe-'))
  try {
    const dir = join(tmp, 'probe')
    const files = buildProbe(process.cwd(), dir, 'http://192.168.1.5:5000')
    const wgt = packWgt(dir, join(tmp, 'OpenAlgoTVProbe.wgt'))
    const listed = execFileSync('unzip', ['-Z1', wgt], { encoding: 'utf8' }).trim().split('\n')
    assert.deepEqual(listed.sort(), files)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
