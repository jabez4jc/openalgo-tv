// The remote's search key for voice search (TV design 5.6, ruling M2-R9). React Native passes no
// search key to JavaScript, and unhandled Android opens its own search with it. While the app's
// JavaScript listens (VoiceInputModule.listening: the chart or the symbol search is in front), this
// handler takes the key, both its down and its up, and tells JavaScript once per press. The
// microphone key is the same where Android hands it to the app; many systems keep it for the
// Assistant, and then nothing arrives here and nothing breaks.
package expo.modules.voiceinput

import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

class VoiceInputPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context?): List<ReactActivityHandler> =
    listOf(SearchKeyHandler)
}

internal object SearchKeyHandler : ReactActivityHandler {
  private val KEYS = setOf(KeyEvent.KEYCODE_SEARCH, KeyEvent.KEYCODE_VOICE_ASSIST)

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (keyCode !in KEYS) return false
    val module = VoiceInputModule.listening ?: return false
    // a held key repeats its down: one press is one search
    if ((event?.repeatCount ?: 0) == 0) module.searchKey()
    return true
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean =
    keyCode in KEYS && VoiceInputModule.listening != null
}
