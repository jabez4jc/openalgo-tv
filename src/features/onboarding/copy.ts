// What onboarding says on the TV, by case (design 5.1). Copied from the phone's onboarding copy and
// trimmed to the server step and the discovery outcomes; "phone" is "TV", "tap" is "select", and
// there is no browser button (a TV has none): a screen names the page and its address instead.
import {
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceScope,
  type StartResult,
  TV_SCOPES,
} from '~/core/auth/contract'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { type ServerProduct, serverName } from '~/core/config/product'
import type { UrlCheck } from '~/core/config/urlRules'
import { userMessage } from '~/core/http/errors'

export type UrlError = Extract<UrlCheck, { ok: false }>['reason']

export const COPY = {
  /** The server field's pre-filled text and the hint under it (design 5.1). */
  prefill: 'http://192.168.',
  hint: 'The address you open OpenAlgo at, for example http://192.168.1.10:5000',
  unreachable: "Can't reach this server. Check the address and that OpenAlgo is running.",
  notOpenAlgo: "This doesn't look like an OpenAlgo server",
  /** Discovery got no answer: stay on the server screen and ask again. */
  deviceUnknown: "Couldn't check whether this server offers device sign-in. Try again.",
  failed: 'Something went wrong. Try again.',
} as const

const URL_ERRORS: Record<UrlError, string> = {
  cleartext_public: 'This address needs https. http is allowed only on your home network.',
  dev_host_in_release:
    "localhost is this TV, not your PC. Use your PC's network address, for example 192.168.1.20:5000.",
  empty: "Enter your OpenAlgo server's address.",
  invalid: 'That is not a server address, for example https://algo.example.com.',
  has_credentials: 'Leave the user name and password out of the address.',
  wrong_scheme: 'A live feed address starts with wss:// or ws://.',
}

export const urlErrorText = (reason: UrlError): string => URL_ERRORS[reason]

/** Why a server that answered cannot sign this TV in (device-only design 4.1). */
export type DeviceOffVariant =
  | { kind: 'turned_off' | 'not_ready' | 'off_other' | 'version' | 'scopes' }
  /** `host` is the address as entered, without its scheme. */
  | { kind: 'address_mismatch'; host: string }
  | { kind: 'missing'; version: string; host: string }

export const DEVICE_OFF_COPY = {
  check: 'Check again',
  back: 'Change server',
  /** Where an admin turns it on, on OpenAlgo web. */
  admin: 'Admin → Device sign-in',
  /** The same on OpenAlgo Desktop, whose switch is not known yet: its Admin page. */
  desktopAdmin: 'Admin page',
} as const

/** `device-off-admin`: where the admin turns device sign-in on, per product (a page of the server). */
export function deviceOffAdmin(product: ServerProduct): { label: string; path: string } {
  return product === 'desktop'
    ? { label: DEVICE_OFF_COPY.desktopAdmin, path: '/admin' }
    : { label: DEVICE_OFF_COPY.admin, path: '/admin/device-sign-in' }
}

/** The line that tells the admin which address to open, on a phone or computer. */
export const deviceOffPageLine = (url: string, product: ServerProduct): string =>
  `On a phone or computer, open ${url}${deviceOffAdmin(product).path}`

/**
 * `/device-off`: its heading and fix per variant, and whether an admin can fix it by turning
 * device sign-in on. OpenAlgo Desktop has no device sign-in yet, so its fixes name its Admin page
 * and nothing of web's (owner 2026-11-30).
 */
export function deviceOffText(
  v: DeviceOffVariant,
  product: ServerProduct,
): { reason: string; fix: string; admin: boolean } {
  if (product === 'desktop') {
    const desktop = desktopOffFix(v)
    if (desktop) return { ...webOffText(v), ...desktop }
  }
  return webOffText(v)
}

function desktopOffFix(v: DeviceOffVariant): { fix: string } | null {
  switch (v.kind) {
    case 'turned_off':
      return {
        fix: "OpenAlgo TV signs in only with a code you approve on your OpenAlgo Desktop. An admin turns device sign-in on in OpenAlgo Desktop's Admin page. Then select Check again.",
      }
    case 'not_ready':
      return {
        fix: "OpenAlgo Desktop reports that its device sign-in is not ready. Check OpenAlgo Desktop's logs, then select Check again.",
      }
    case 'off_other':
      return {
        fix: "An admin can turn it on in OpenAlgo Desktop's Admin page. Then select Check again.",
      }
    case 'missing':
      return {
        fix: `It runs ${serverName('desktop', v.version)}, but ${v.host}/.well-known/openalgo-device did not answer. If a proxy sits in front of OpenAlgo Desktop, let that path through to it.`,
      }
    default:
      return null
  }
}

function webOffText(v: DeviceOffVariant): { reason: string; fix: string; admin: boolean } {
  switch (v.kind) {
    case 'turned_off':
      return {
        reason: 'Device sign-in is turned off on this server',
        fix: 'OpenAlgo TV signs in only with a code you approve on the OpenAlgo web. Device sign-in starts off: an admin turns it on in OpenAlgo web under Admin → Device sign-in. Then select Check again. OpenAlgo needs no restart.',
        admin: true,
      }
    case 'not_ready':
      return {
        reason: 'Device sign-in is not ready on this server',
        fix: "Its API_KEY_PEPPER is shorter than 32 characters. Change it only as OpenAlgo's upgrade/rotate_pepper.py describes, then restart OpenAlgo.",
        admin: false,
      }
    case 'off_other':
      return {
        reason: 'Device sign-in is off on this server',
        fix: 'An admin can turn it on in OpenAlgo web under Admin → Device sign-in. Then select Check again. OpenAlgo needs no restart.',
        admin: true,
      }
    case 'missing':
      return {
        reason: 'This server did not answer the device sign-in check',
        fix: `It runs OpenAlgo ${v.version}, but ${v.host}/.well-known/openalgo-device did not answer. If nginx, Cloudflare or another proxy sits in front of OpenAlgo, let that path through to it.`,
        admin: false,
      }
    case 'version':
      return {
        reason: "This server's device sign-in is newer than this app",
        fix: 'Update OpenAlgo TV, then check again.',
        admin: false,
      }
    case 'address_mismatch':
      return {
        reason: "This server's sign-in links point to another address",
        fix: `They do not match ${v.host}. Enter the address you open OpenAlgo with in a browser.`,
        admin: false,
      }
    case 'scopes':
      return {
        reason: 'This server does not offer what the app needs',
        fix: 'Its device sign-in offers no Market data permission, which the app needs to show prices and charts.',
        admin: false,
      }
  }
}

/** `/desktop-not-yet` (owner 2026-11-30): Desktop answers as OpenAlgo does but has no device sign-in yet. */
export const DESKTOP_COPY = {
  reason: 'OpenAlgo Desktop does not offer device sign-in yet',
  check: 'Check again',
  back: 'Change server',
} as const

export const desktopNotYetFix = (version: string | null) =>
  `${version ? `This server runs ${serverName('desktop', version)}. ` : ''}OpenAlgo TV signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.`

/** `/not-ready`: discovery says the server's device sign-in is off because the server is not ready. */
export const NOT_READY_COPY = {
  check: 'Check again',
  back: 'Change server',
} as const

/** The variant for discovery's answer at `url`, or null when it is `on` or `unknown`. */
export function deviceOffVariant(
  device: DeviceAvailability,
  at: { url: string; version: string | null },
): DeviceOffVariant | null {
  const host = at.url.replace(/^https?:\/\//i, '')
  switch (device.kind) {
    case 'off':
      if (device.reason === 'turned_off') return { kind: 'turned_off' }
      return { kind: device.reason === 'server_not_ready' ? 'not_ready' : 'off_other' }
    case 'unusable':
      if (device.reason === 'address_mismatch') return { kind: 'address_mismatch', host }
      return { kind: device.reason }
    case 'absent':
      return at.version === null ? null : { kind: 'missing', version: at.version, host }
    default:
      return null
  }
}

/** The update screen (device-only design 4.2): the floor, what the server runs, how to update. */
export const UPDATE_COPY = {
  floor: `Update OpenAlgo to ${MIN_SERVER_VERSION} or later`,
  native: 'Native install: run install/update.sh, then restart OpenAlgo.',
  docker: 'Docker: docker pull marketcalls/openalgo:latest, then recreate the container.',
  check: 'Check again',
  back: 'Change server',
} as const

export const updateVersionText = (version: string | null) =>
  version
    ? `This server runs OpenAlgo ${version}.`
    : 'This server does not say which OpenAlgo it runs.'

/** The code screen (design 5.1): the sketch's lines and the states of the poll. */
export const DEVICE_COPY = {
  open: 'On your phone or computer, open',
  enter: 'and enter',
  gettingCode: 'Getting a code…',
  waiting: 'Waiting for approval…',
  stillTrying: "Can't reach the server. Still trying…",
  expired: 'Code expired',
  restart: 'Get a new code',
  changeServer: 'Change server',
  denied: 'Sign-in was denied on the OpenAlgo web.',
  saving: 'Approved. Signing in…',
  tooMany: 'Too many sign-in requests are waiting. Try again in a few minutes.',
  unreachable: "Can't reach the server. Check your connection and try again.",
  gone: 'This server no longer offers device sign-in.',
  saveFailed: "Approved, but this TV couldn't save the sign-in. Get a new code to try again.",
  qrLabel: 'QR code of the approval page',
} as const

const ASKS: Record<DeviceScope, string> = {
  'read:market': 'see market data',
  'read:charts': 'see your chart setup',
  'read:account': 'see your account',
  'write:orders': 'trade',
}

/** `device-scopes`: what the code asks for, of what the server offers (never Account or Trading). */
export function deviceScopesLine(e: Pick<DeviceEndpoints, 'scopes'>): string {
  const asked = TV_SCOPES.filter((s) => e.scopes.includes(s)).map((s) => ASKS[s])
  return `This TV asks to: ${asked.join(', ')}.`
}

/** `device-expiry`: minutes and seconds, no time zone. */
export function expiresInText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `Code expires in ${m}:${String(s).padStart(2, '0')}`
}

/** Why no code came (a refusal other than 429 is final: trying again cannot help). */
export function startErrorText(r: Exclude<StartResult, { kind: 'ok' } | { kind: 'gone' }>): string {
  if (r.kind === 'failed') {
    const k = r.error.kind
    return k === 'Network' || k === 'Server' ? DEVICE_COPY.unreachable : userMessage(r.error)
  }
  if (r.error === 'temporarily_unavailable') return DEVICE_COPY.tooMany
  if (r.error === 'invalid_request' && r.message) return r.message
  return `This server's device sign-in did not accept this app (${r.error}).`
}

/** A poll refused with an OAuth error the loop does not know. */
export const pollFailedText = (r: { error: string; message: string | null }) =>
  `Sign-in failed: ${(r.message ?? r.error).replace(/\.$/, '')}.`

/** The approval left out a permission the TV cannot work without. */
export const scopesMissingText = (missing: readonly DeviceScope[]) =>
  `This TV needs ${missing.map((s) => ASKS[s]).join(' and ')}, and the approval left it out.`
