// Onboarding's server step on the TV (design 5.1), as plain functions over an injected fetch.
// Copied from the phone's flow and trimmed to what the TV decides here: read discovery at the
// address, then app-info for the server's version, and route by what the server says. The phone's
// probe and feed test are not here: the TV charts only and needs no capability table.
import type { DeviceAvailability } from '~/core/auth/contract'
import { discoveryProduct, readDiscovery } from '~/core/auth/discovery'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { readProduct, type ServerProduct, serverProduct } from '~/core/config/product'
import { normalizeServerUrl } from '~/core/config/urlRules'
import { atLeast, normalizeVersion } from '~/core/config/version'
import { keylessClient } from '~/core/http/clients'
import { ApiError, userMessage } from '~/core/http/errors'
import { AppInfoSchema } from '~/core/http/schemas'
import { COPY, urlErrorText } from './copy'

export type AppInfo = { version: string; product: ServerProduct | null }

/** What the server step learned: discovery's answer and app-info (null: none readable). */
export type DiscoveryResult = {
  availability: DeviceAvailability
  appInfo: { version: string | null; product: ServerProduct | null } | null
}

export type ServerRoute = '/device' | '/device-off' | '/desktop-not-yet' | '/not-ready' | '/update'

/**
 * Where a discovery result goes: the code when device sign-in is on, `/update` for OpenAlgo web older than the floor, `/not-ready` when the server
 * says it is not ready, `/desktop-not-yet` for OpenAlgo Desktop without it (discovery's `product`,
 * else app-info's, else a 1.x version: product.ts), `/device-off` for every other answer from a
 * server that answers as OpenAlgo; or the one line to show under the field.
 */
export function routeForDiscovery(r: DiscoveryResult): ServerRoute | { error: string } {
  const a = r.availability
  if (a.kind === 'unknown') {
    if (a.error.kind === 'Network') return { error: COPY.unreachable }
    if (a.error.kind === 'IpBanned') return { error: userMessage(a.error) }
    return { error: COPY.deviceUnknown }
  }
  if (a.kind === 'absent') {
    if (r.appInfo === null) return { error: COPY.notOpenAlgo }
    if (productOfResult(r) === 'desktop') return '/desktop-not-yet'
    // web with no discovery: at the floor or later a proxy dropped the path (device-off, missing);
    // older, or naming no version, it has no device sign-in to find (update)
    return atLeast(r.appInfo.version, MIN_SERVER_VERSION) ? '/device-off' : '/update'
  }
  if (a.kind === 'on') return '/device'
  if (a.kind === 'off' && a.reason === 'server_not_ready') return '/not-ready'
  return '/device-off'
}

/** The product the result names: discovery's wins, then app-info's, then the version's shape. */
export function productOfResult(r: DiscoveryResult): ServerProduct {
  return serverProduct({
    discovery: discoveryProduct(r.availability),
    appInfo: r.appInfo?.product ?? null,
    version: r.appInfo?.version ?? null,
  })
}

/** App-info's version and product; null unless the reply is JSON with a string `version`. */
async function readAppInfo(http: ReturnType<typeof keylessClient>): Promise<AppInfo | null> {
  const info = AppInfoSchema.safeParse((await http.getPublic('/auth/app-info')).json)
  if (!info.success) return null
  return { version: normalizeVersion(info.data.version), product: readProduct(info.data.product) }
}

export type ServerCheck =
  | {
      route: ServerRoute
      /** The normalized address (no trailing slash), and its host as typed. */
      url: string
      host: string
      availability: DeviceAvailability
      product: ServerProduct
      version: string | null
    }
  | { error: string }

/**
 * Normalizes the address, reads discovery there, then app-info. For a server with no discovery
 * app-info decides (Desktop by its version, "not OpenAlgo" by no answer, `/update` below the
 * floor), and its failure is the error line. For one whose discovery answered it is read for the
 * full version only (discovery's `openalgo_version` is major.minor), best effort: a failure leaves
 * the version unknown and never changes the route. Keyless throughout.
 */
export async function checkServer(
  input: string,
  d: { fetch: typeof fetch; allowDevHosts: boolean },
): Promise<ServerCheck> {
  const check = normalizeServerUrl(input, { allowDevHosts: d.allowDevHosts })
  if (!check.ok) return { error: urlErrorText(check.reason) }
  const http = keylessClient(check.url, d.fetch)
  const availability = await readDiscovery(http, check.url, { allowDevHosts: d.allowDevHosts })
  let appInfo: AppInfo | null = null
  if (availability.kind === 'absent') {
    try {
      appInfo = await readAppInfo(http)
    } catch (e) {
      const kind = e instanceof ApiError ? e.kind : 'Network'
      if (kind === 'IpBanned' && e instanceof ApiError) return { error: userMessage(e) }
      return { error: COPY.unreachable }
    }
  } else if (availability.kind !== 'unknown') {
    appInfo = await readAppInfo(http).catch(() => null)
  }
  const result: DiscoveryResult = { availability, appInfo }
  const route = routeForDiscovery(result)
  if (typeof route === 'object') return route
  return {
    route,
    url: check.url,
    host: check.host,
    availability,
    product: productOfResult(result),
    version: appInfo?.version ?? null,
  }
}
