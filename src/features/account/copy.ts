// The signed-in screens' words. The sign-out sentences are the phone's, with "phone" -> "TV"
// (ruling R3: the TV signs out locally and says so when the server could not be told).
import { quoted } from './quote'

export const SETTINGS_COPY = {
  title: 'Settings',
  server: 'Server address',
  openalgo: 'OpenAlgo version',
  app: 'App version',
  theme: 'Theme',
  unknown: 'Unknown',
  signOut: 'Sign out',
  confirm: 'Sign out of OpenAlgo on this TV?',
  cancel: 'Cancel',
  signingOut: 'Signing out…',
  failed: 'Could not sign out. Try again.',
  revokeFailed: (name: string) =>
    `Could not reach OpenAlgo to sign this TV out there. It will be signed out on this TV only; remove ${quoted(name)} on the OpenAlgo web's Connected devices page.`,
  continue: 'Continue',
} as const

export const HOME_COPY = {
  signedIn: (server: string) => `Signed in to ${server}`,
  /** Under the top bar while its first three items cannot be selected (they take no focus). */
  comingNext: 'Watchlist, Chart and Option chain come in the next update.',
} as const
