// Google's voice input on the TV (TV design 5.6, ruling M2-R9), through this local Expo module
// (android/.../VoiceInputModule.kt). The app starts Android's RecognizerIntent: Google's own
// "Speak now" overlay listens and records, so the app needs no microphone permission and asks for
// none. The words come back as a list, the best guess first.
// - `isAvailable()`: a recognizer answers RecognizerIntent on this TV (some Fire TV models have
//   none). Where the native module is missing (a test, the web, an APK built before it), false.
// - `start(prompt, language)`: the overlay with `prompt`, in `language` (Indian English by default).
//   It ends without words in one of a few distinct ways, each a VoiceInputError `reason`: the
//   viewer pressed Back (`cancelled`), nothing was heard (`noMatch`), voice input was already
//   listening (`busy`), there is no recognizer or no screen to start it from (`unavailable`), or it
//   failed (`failed`: a network or recognizer error).
// - `onSearchKey(fn)`: the remote's search key (or its microphone key, where Android hands it to
//   the app) while something listens; the native side takes the key from Android's own search only
//   then. A remote without one, or a system that keeps the key, just never calls `fn`.
import { requireOptionalNativeModule } from 'expo'

/** The language voice input listens for: Indian English, so "Nifty" and "Reliance" are heard. */
export const VOICE_LANGUAGE = 'en-IN'

/** The native rejection codes, one for each way voice input ends without words. */
export const VOICE_ERRORS = {
  cancelled: 'E_VOICE_CANCELLED',
  noMatch: 'E_VOICE_NO_MATCH',
  busy: 'E_VOICE_BUSY',
  unavailable: 'E_VOICE_UNAVAILABLE',
  failed: 'E_VOICE_FAILED',
} as const
export type VoiceReason = keyof typeof VOICE_ERRORS

/** Voice input ended without words, and why. */
export class VoiceInputError extends Error {
  readonly reason: VoiceReason
  constructor(reason: VoiceReason, message: string) {
    super(message)
    this.name = 'VoiceInputError'
    this.reason = reason
  }
}

type NativeVoiceInput = {
  isAvailable(): boolean
  start(prompt: string, language: string): Promise<unknown>
  addListener(event: 'onSearchKey', listener: () => void): { remove(): void }
}

const native = requireOptionalNativeModule<NativeVoiceInput>('VoiceInput')

const reasonOf = (code: unknown): VoiceReason =>
  (Object.keys(VOICE_ERRORS) as VoiceReason[]).find((r) => VOICE_ERRORS[r] === code) ?? 'failed'

/** Whether this TV has Google's voice input (a recognizer for RecognizerIntent). */
export function isAvailable(): boolean {
  if (native === null) return false
  try {
    return native.isAvailable() === true
  } catch {
    return false
  }
}

/** Listens once: the words heard, best first, never empty; or a VoiceInputError. */
export async function start(prompt: string, language: string = VOICE_LANGUAGE): Promise<string[]> {
  if (native === null) throw new VoiceInputError('unavailable', 'This TV has no voice input.')
  let heard: unknown
  try {
    heard = await native.start(prompt, language)
  } catch (e) {
    const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined
    throw new VoiceInputError(reasonOf(code), e instanceof Error ? e.message : String(e))
  }
  const words = Array.isArray(heard)
    ? heard.filter((w): w is string => typeof w === 'string' && w.trim() !== '')
    : []
  if (words.length === 0) throw new VoiceInputError('noMatch', 'Nothing was heard.')
  return words
}

/** Calls `fn` on each press of the remote's search key until the returned function is called. */
export function onSearchKey(fn: () => void): () => void {
  if (native === null) return () => {}
  try {
    const sub = native.addListener('onSearchKey', () => fn())
    return () => sub.remove()
  } catch {
    return () => {}
  }
}
