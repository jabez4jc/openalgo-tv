// OpenAlgo TV's Tizen probe (docs/superpowers/specs/2026-12-09-tizen-design.md, section 5): what
// this Samsung's web engine, Key Manager and network allow, on one screen, before the app is
// ported. It holds no token: the bearer it sends and the value it stores are random, made as it
// runs. window.PROBE.server is OpenAlgo's origin, written by scripts/tizen-probe.mjs.
const results = document.getElementById('results')
const config = window.PROBE || {}
const report = []

function row(name, state, detail) {
  report.push({ name, state, detail })
  const li = document.createElement('li')
  li.className = state
  const label = { ok: 'OK', fail: 'FAIL', note: 'NOTE' }[state]
  li.innerHTML = '<b></b> <span class="name"></span> <span class="detail"></span>'
  li.querySelector('b').textContent = label
  li.querySelector('.name').textContent = name
  li.querySelector('.detail').textContent = detail ? `: ${detail}` : ''
  results.appendChild(li)
}

function random(bytes) {
  const a = new Uint8Array(bytes)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
}

function engine() {
  // Samsung's agent names no Chrome: '(KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36'
  const m = /(?:Chrome\/|Gecko\) )(\d+)\./.exec(navigator.userAgent)
  const major = m ? Number(m[1]) : 0
  row('Web engine', major >= 85 ? 'ok' : 'fail', navigator.userAgent)
  let version
  try {
    version = tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')
  } catch (e) {
    version = e.name
  }
  row('Tizen', 'note', version)
  row('Screen', 'note', `${innerWidth}x${innerHeight} CSS px at ${devicePixelRatio}x`)
  const mem = performance.memory
  if (mem) row('JS heap limit', 'note', `${Math.round(mem.jsHeapSizeLimit / 1e6)} MB`)
}

// What the app and openalgo-charts use. A missing one the bundle can polyfill is a note, not a fail.
function features() {
  const need = {
    ResizeObserver: typeof ResizeObserver === 'function',
    AbortController: typeof AbortController === 'function',
    TextEncoder: typeof TextEncoder === 'function',
    WebSocket: typeof WebSocket === 'function',
    'Promise.allSettled': typeof Promise.allSettled === 'function',
    localStorage: (() => {
      try {
        localStorage.setItem('oatv-probe', '1')
        localStorage.removeItem('oatv-probe')
        return true
      } catch {
        return false
      }
    })(),
    indexedDB: typeof indexedDB === 'object' && indexedDB !== null,
    WebGL: (() => {
      try {
        return document.createElement('canvas').getContext('webgl') !== null
      } catch {
        return false
      }
    })(),
  }
  for (const name of Object.keys(need)) row(name, need[name] ? 'ok' : 'fail')
  const polyfill = {
    'Array.prototype.at': typeof [].at === 'function',
    structuredClone: typeof structuredClone === 'function',
    'Object.hasOwn': typeof Object.hasOwn === 'function',
    'AbortSignal.timeout': typeof AbortSignal.timeout === 'function',
  }
  const missing = Object.keys(polyfill).filter((n) => !polyfill[n])
  row(
    'Newer APIs',
    missing.length ? 'note' : 'ok',
    missing.length ? `missing ${missing.join(', ')}` : '',
  )
  // The chart buckets candles in IST; an engine without time zone data would put them off by 5:30.
  try {
    const hour = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(Date.UTC(2026, 0, 1, 0, 0)))
    row('IST time zone', hour === '05:30' ? 'ok' : 'fail', `00:00 UTC reads ${hour}`)
  } catch (e) {
    row('IST time zone', 'fail', e.name)
  }
}

async function subtle() {
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'))
    row('crypto.subtle SHA-256', new Uint8Array(d)[0] === 0xba ? 'ok' : 'fail')
  } catch (e) {
    row('crypto.subtle SHA-256', 'fail', e ? e.name : 'missing')
  }
}

// Where the device and refresh tokens would live (owner's ruling, design section 3).
function keyManager() {
  const km = window.tizen && tizen.keymanager
  if (!km) return row('Key Manager', 'fail', 'tizen.keymanager is missing')
  // An alias is { name } (a bare string is a TypeMismatchError), and saveData never overwrites:
  // a name already there is an UnknownError, so it is removed first.
  const alias = { name: 'oatvprobe' }
  const value = random(32)
  try {
    km.removeData(alias)
  } catch (e) {
    if (e.name !== 'NotFoundError') row('Key Manager clean-up', 'note', `${e.name} ${e.message}`)
  }
  return new Promise((resolve) => {
    const done = (state, detail) => {
      row('Key Manager', state, detail)
      resolve()
    }
    try {
      km.saveData(
        alias.name,
        value,
        null,
        () => {
          try {
            const back = km.getData(alias, null)
            km.removeData(alias)
            done(
              back === value ? 'ok' : 'fail',
              back === value ? 'saved, read back, removed' : 'read back a different value',
            )
          } catch (e) {
            done('fail', `read: ${e.name} ${e.message}`)
          }
        },
        (e) => done('fail', `save: ${e.name} ${e.message}`),
      )
    } catch (e) {
      done('fail', `${e.name} ${e.message}`)
    }
  })
}

// The chart page's isolation (design section 4): a sandboxed frame must talk by postMessage only.
// Two ways to load it: a file (an opaque origin may be refused file: scripts, as desktop Chrome
// refuses them) and srcdoc with the script inline, which the CSP allows by its hash.
function sandbox(name, load) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.style.display = 'none'
    let done = false
    const timer = setTimeout(() => finish('fail', 'no message from the frame in 5 s'), 5000)
    function finish(state, detail) {
      if (done) return
      done = true
      clearTimeout(timer)
      removeEventListener('message', onMessage)
      frame.remove()
      row(name, state, detail)
      resolve()
    }
    function onMessage(e) {
      if (e.source !== frame.contentWindow) return
      const d = e.data || {}
      const isolated = d.parent === 'blocked' && d.storage === 'blocked'
      finish(
        isolated ? 'ok' : 'fail',
        `parent ${d.parent}, storage ${d.storage}, origin ${e.origin}`,
      )
    }
    addEventListener('message', onMessage)
    load(frame)
    document.body.appendChild(frame)
  })
}

async function frames() {
  row('App URL scheme', 'note', location.protocol)
  await sandbox('Sandboxed frame, inline script', (f) => {
    f.srcdoc = `<!DOCTYPE html><script>${window.FRAME_SCRIPT}</script>`
  })
  await sandbox('Sandboxed frame from a file', (f) => {
    f.src = 'frame.html'
  })
}

function blockedOrUnreachable(url) {
  // An opaque no-cors fetch resolves when the server answered: then the engine hid its reply.
  return fetch(url, { mode: 'no-cors' }).then(
    () => 'the server answered, but the engine blocked the reply (CORS)',
    () => 'no answer (address, network or access policy)',
  )
}

async function call(name, url, init, good) {
  try {
    const res = await fetch(url, Object.assign({ credentials: 'omit' }, init))
    const text = await res.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {}
    // Read at all answers the CORS question; an unexpected status is a note, not a block
    row(name, good(res.status, json) ? 'ok' : 'note', `${res.status} ${text.slice(0, 80)}`)
    return json
  } catch (e) {
    row(name, 'fail', `${e.name}: ${await blockedOrUnreachable(url)}`)
    return null
  }
}

function socket(url) {
  return new Promise((resolve) => {
    let ws
    let done = false
    const timer = setTimeout(() => finish('fail', 'no open in 5 s'), 5000)
    function finish(state, detail) {
      if (done) return // closing a socket that never opened fires its error too
      done = true
      clearTimeout(timer)
      try {
        ws.close()
      } catch {}
      row('WebSocket', state, `${url} ${detail}`)
      resolve()
    }
    try {
      ws = new WebSocket(url)
      ws.onopen = () => finish('ok', 'opened')
      ws.onerror = () => finish('fail', 'error')
    } catch (e) {
      finish('fail', e.name)
    }
  })
}

// The calls the app makes, with nothing that signs in: a keyless GET, a form POST with a random
// device code (the server answers 400), and a GET with a random bearer (401) that needs a preflight.
async function network() {
  const server = config.server
  if (!server) return row('OpenAlgo', 'fail', 'no server in probe-config.js')
  const d = await call(
    'Discovery GET',
    `${server}/.well-known/openalgo-device`,
    {},
    (s, j) => s === 200 && j !== null,
  )
  const token =
    d && typeof d.token_endpoint === 'string' ? d.token_endpoint : `${server}/oauth/device/token`
  await call(
    'Form POST',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:device_code')}&client_id=openalgo-tv&device_code=${random(16)}`,
    },
    (s, j) => s >= 400 && s < 500 && j !== null,
  )
  // biome-ignore lint/complexity/useOptionalChain: the probe must parse on engines before ?.
  const sync = d && d.chart_sync && d.chart_sync.state_endpoint
  await call(
    'Bearer GET (preflight)',
    typeof sync === 'string' ? sync : `${server}/chart-sync/api/state`,
    { headers: { Authorization: `Bearer ${random(24)}` } },
    (s) => s === 401 || s === 403,
  )
  // biome-ignore lint/complexity/useOptionalChain: the probe must parse on engines before ?.
  const ws = d && d.websocket && d.websocket.url
  // As the app's deriveWsUrl (src/core/config/urlRules.ts) when discovery names none
  const u = new URL(server)
  const derived = u.protocol === 'https:' ? `wss://${u.host}/ws` : `ws://${u.hostname}:8765`
  await socket(typeof ws === 'string' ? ws : derived)
}

// The remote: which keys reach the app, by code, so the app's key map can be checked.
function keys() {
  const wanted = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'ChannelUp', 'ChannelDown', 'Info']
  const registered = []
  for (const k of wanted) {
    try {
      tizen.tvinputdevice.registerKey(k)
      registered.push(k)
    } catch {}
  }
  row('Registered keys', 'note', registered.join(', ') || 'none')
  let lastBack = 0
  addEventListener('keydown', (e) => {
    document.getElementById('key').textContent = `Last key: ${e.keyCode} ${e.key}`
    if (e.keyCode !== 10009) return
    e.preventDefault()
    const now = Date.now()
    if (now - lastBack < 2000) tizen.application.getCurrentApplication().exit()
    lastBack = now
  })
}

async function main() {
  try {
    keys()
  } catch (e) {
    row('Keys', 'fail', e.name)
  }
  engine()
  features()
  await subtle()
  await keyManager()
  await frames()
  await network()
  console.log(JSON.stringify(report))
}

main()
