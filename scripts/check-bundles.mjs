// Bundle budgets (Global Constraints, "Budgets"): each measured part may grow at most `growth` over
// the committed baseline and may never pass its absolute limit. `--update` rewrites the baseline
// from a fresh export. A passing part names its room under the limit, so the growth across PRs is
// tracked against the limit too, and warns when that room is less than one PR may add.
// OpenAlgo TV measures three parts: `android` (the Hermes bundle metadata.json lists), `chartDom`
// (the chart page's JS, found by its marker) and `chartRuntime` (www.bundle/chart-runtime/, the
// OpenScript runtime file).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { domPages } from './lib/dom-export.mjs'

const BASELINE = fileURLToPath(new URL('../bundle-baseline.json', import.meta.url))
const PLATFORMS = ['android']

/** Sizes in bytes of the Android bundle listed in `<dir>/metadata.json`, the chart page and the
 *  chart runtime file(s). */
export function measure(dir) {
  const meta = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8'))
  const out = {}
  for (const p of PLATFORMS) {
    const file = meta.fileMetadata?.[p]?.bundle
    if (file) out[p] = statSync(join(dir, file)).size
  }
  // a DOM page's size is its JS: the largest page with that marker
  for (const page of domPages(dir)) {
    if (!page.marker) continue
    const js = page.scripts.reduce((n, s) => n + s.bytes, 0)
    out[page.marker] = Math.max(out[page.marker] ?? 0, js)
  }
  const runtime = join(dir, 'www.bundle', 'chart-runtime')
  if (existsSync(runtime)) {
    out.chartRuntime = readdirSync(runtime).reduce(
      (n, name) => n + statSync(join(runtime, name)).size,
      0,
    )
  }
  return out
}

/** `size` against `base` as a signed percentage, and whether it grew past one PR's `growth`. */
function growthOf(size, base, growth) {
  const pct = ((size / base - 1) * 100).toFixed(1)
  const text = `${pct.startsWith('-') ? '' : '+'}${pct}%`
  return { text, over: size > base + base * growth + 1e-9 }
}

/** ", N B under the limit", and a warning when one PR could use that room up. */
function roomOf(limit, size, base, growth) {
  let room = `, ${limit - size} B under the limit`
  const onePr = typeof base === 'number' ? Math.round(base * growth) : null
  if (onePr !== null && limit - size < onePr) {
    room += `, less than one ${Math.round(growth * 100)}% PR (${onePr} B)`
  }
  return room
}

/** Compare measured sizes to the config; `lines` is the human-readable report, one per limit. */
export function compare(measured, cfg) {
  const lines = []
  let ok = true
  for (const [name, limit] of Object.entries(cfg.limits)) {
    const size = measured[name]
    const base = cfg.baseline[name]
    if (size === undefined) {
      if (PLATFORMS.includes(name)) {
        ok = false
        lines.push(`${name}: FAIL, no bundle in the export`)
      } else if (base === null || base === undefined) {
        lines.push(`${name}: not built (skipped)`)
      } else {
        ok = false
        lines.push(`${name}: FAIL, baseline exists but nothing was built`)
      }
      continue
    }
    const problems = []
    if (size > limit) problems.push(`over the ${limit} byte limit`)
    let growth = ''
    if (typeof base === 'number') {
      const g = growthOf(size, base, cfg.growth)
      growth = ` (${g.text})`
      if (g.over) problems.push(`${name} ${g.text} over the baseline ${base}`)
    }
    if (problems.length) ok = false
    lines.push(
      `${name}: ${size}${growth} ${problems.length ? `FAIL, ${problems.join('; ')}` : `ok${roomOf(limit, size, base, cfg.growth)}`}`,
    )
  }
  return { ok, lines }
}

/** The config with its baseline taken from a fresh export: every limited part (null when it was
 *  not built). The limits are never changed here. */
export function rebaseline(cfg, measured) {
  const baseline = {}
  for (const name of Object.keys(cfg.limits)) baseline[name] = measured[name] ?? null
  return { ...cfg, baseline }
}

function main(argv) {
  const dir = argv.find((a) => !a.startsWith('--'))
  if (!dir) {
    console.error('usage: check-bundles.mjs <export-dir> [--update]')
    return 2
  }
  const cfg = JSON.parse(readFileSync(BASELINE, 'utf8'))
  const measured = measure(resolve(dir))
  const next = argv.includes('--update') ? rebaseline(cfg, measured) : cfg
  if (next !== cfg) {
    writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`)
    console.log(`baseline updated: ${JSON.stringify(next.baseline)}`)
  }
  const { ok, lines } = compare(measured, next)
  for (const l of lines) console.log(l)
  console.log(ok ? 'ok' : 'FAILED')
  return ok ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
