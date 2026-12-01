// Sign out of this TV (design 5.5, device sign-in design 12.4): the device is signed out on
// OpenAlgo first, then its tokens and marker are deleted whether or not the server answered, and
// chart sync's files go, and the TV's desk with them (task 10: no chart setup of this account is
// left for the next), and the web watchlists' copy (Milestone 3). The profile stays, so the server
// step pre-fills its address for the next sign-in (server.tsx).
//
// Ruling M2-R5: the revoke goes through the running services' own session, as the phone's
// AuthControl.revoke does, never a session of its own. The session leaves first, so OpenAlgo's
// 4403 close and 401s during the revoke sign nothing out under it (no second trip to the server
// step, no "signed out" notice); a refresh in flight lands before the newest refresh token is
// revoked; and the wipe bumps the session's generation, so a late write never puts tokens back.
import { log } from '~/core/log/logger'
import type { Services } from '~/core/services/services'

/**
 * 'revoked' when OpenAlgo answered; 'unreachable' when a revoke was sent and failed; 'no_token' when
 * no refresh token was held, so nothing was sent. The tokens are gone in every case. When the
 * tokens cannot be deleted it throws, and the sign-in works again.
 */
export async function signOut(
  s: Pick<Services, 'session' | 'signOut' | 'chartSync' | 'watchlists'>,
): Promise<'revoked' | 'unreachable' | 'no_token'> {
  let result: 'revoked' | 'unreachable' | 'no_token'
  try {
    result = await s.signOut.revokeAtServer()
    await s.session.wipe()
  } catch (e) {
    // Not signed out on this TV: the quietened sign-in works again.
    s.signOut.stay()
    throw e
  }
  // Chart sync's copy and module cache (chart sync design 7.4): both folders and the record, and
  // the TV's own changes to the chart (its desk, task 10).
  await s.chartSync.forget().catch((e: unknown) => {
    log.warn('account', 'the chart sync files were not deleted', e)
  })
  // The web's lists kept for this sign-in (TV design 8).
  await s.watchlists.forget().catch((e: unknown) => {
    log.warn('account', 'the web watchlists were not deleted', e)
  })
  return result
}
