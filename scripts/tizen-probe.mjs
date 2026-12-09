// Build OpenAlgo TV's Tizen probe (tizen/probe; Tizen design, section 5) as a .wgt:
//   node scripts/tizen-probe.mjs <openalgo-address>
//   node scripts/tizen-probe.mjs http://192.168.1.5:5000
// It writes dist-tizen/OpenAlgoTVProbe.wgt, unsigned, with OpenAlgo's address in probe-config.js
// (the address never enters the repository). Apps2Samsung signs it with the TV's certificate and
// installs it: Custom WGT / TPK in the desktop app, or
//   apps2samsung-cli install dist-tizen/OpenAlgoTVProbe.wgt --tv <tv-ip> --launch
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BAD_SERVER = "Give OpenAlgo's address, for example http://192.168.1.5:5000"

/** OpenAlgo's origin from the address given; throws for anything but a bare http(s) origin. */
export function serverOrigin(address) {
  let url
  try {
    url = new URL(String(address ?? '').trim())
  } catch {
    throw new Error(BAD_SERVER)
  }
  const bare = url.pathname === '/' && url.search === '' && url.hash === ''
  if (!['http:', 'https:'].includes(url.protocol) || !bare || url.username || url.password)
    throw new Error(BAD_SERVER)
  return url.origin
}

/** Writes the probe, the app icon and probe-config.js into `out`; returns its files, sorted. */
export function buildProbe(root, out, origin) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const src = join(root, 'tizen', 'probe')
  for (const f of readdirSync(src)) copyFileSync(join(src, f), join(out, f))
  // The srcdoc frame runs frame.js inline (an opaque origin cannot load file: scripts): the page
  // gets its text, and the CSP allows exactly that text by its hash.
  const frame = readFileSync(join(src, 'frame.js'), 'utf8')
  const hash = createHash('sha256').update(frame).digest('base64')
  writeFileSync(join(out, 'frame-src.js'), `window.FRAME_SCRIPT = ${JSON.stringify(frame)}\n`)
  const config = readFileSync(join(src, 'config.xml'), 'utf8')
  writeFileSync(join(out, 'config.xml'), config.replace('{{FRAME_HASH}}', `'sha256-${hash}'`))
  copyFileSync(join(root, 'assets', 'images', 'icon.png'), join(out, 'icon.png'))
  writeFileSync(
    join(out, 'probe-config.js'),
    `window.PROBE = ${JSON.stringify({ server: origin })}\n`,
  )
  return readdirSync(out).sort()
}

/** Zips `dir` into `wgt` with its files at the root, as a widget package needs; returns `wgt`. */
export function packWgt(dir, wgt) {
  rmSync(wgt, { force: true })
  execFileSync('zip', ['-r', '-X', '-q', wgt, '.'], { cwd: dir })
  return wgt
}

function main(argv) {
  let origin
  try {
    origin = serverOrigin(argv[0])
  } catch (error) {
    console.error(`${error.message}\nUsage: node scripts/tizen-probe.mjs <openalgo-address>`)
    return 2
  }
  const dir = resolve('dist-tizen', 'probe')
  buildProbe(resolve('.'), dir, origin)
  const wgt = packWgt(dir, resolve('dist-tizen', 'OpenAlgoTVProbe.wgt'))
  console.log(
    `Built ${wgt}\nInstall it with Apps2Samsung (Custom WGT / TPK), then open it on the TV.`,
  )
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
