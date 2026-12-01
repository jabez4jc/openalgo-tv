// Google's voice input on the TV (TV design 5.6, ruling M2-R9). The app starts Android's
// RecognizerIntent with startActivityForResult: Google's own "Speak now" overlay listens and
// records, and hands back the words it heard, so the app itself never records and declares no
// microphone permission. The JavaScript side is modules/voice-input/index.ts.
//
// - isAvailable(): a recognizer resolves RecognizerIntent on this TV (the manifest's <queries> lets
//   Android 11 and later answer that).
// - start(prompt, language): resolves with the words heard, best first; rejects with one code for
//   each way it ends without words: E_VOICE_CANCELLED (Back on the overlay), E_VOICE_NO_MATCH
//   (nothing heard), E_VOICE_BUSY (already listening), E_VOICE_UNAVAILABLE (no recognizer, or no
//   screen to start it from) and E_VOICE_FAILED (a network or recognizer error).
// - onSearchKey: the remote's search key (VoiceInputPackage), sent while JavaScript listens.
package expo.modules.voiceinput

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VoiceInputModule : Module() {
  /** The start() waiting for the overlay's answer; one at a time. */
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("VoiceInput")

    Events(SEARCH_KEY)

    // The search key is taken from Android only while JavaScript listens for it.
    OnStartObserving(SEARCH_KEY) {
      listening = this@VoiceInputModule
    }
    OnStopObserving(SEARCH_KEY) {
      if (listening === this@VoiceInputModule) listening = null
    }

    OnDestroy {
      if (listening === this@VoiceInputModule) listening = null
      pending?.reject(UNAVAILABLE, "The app closed while voice input was listening", null)
      pending = null
    }

    Function("isAvailable") {
      val context = appContext.reactContext ?: return@Function false
      recognizer("", DEFAULT_LANGUAGE).resolveActivity(context.packageManager) != null
    }

    AsyncFunction("start") { prompt: String, language: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject(UNAVAILABLE, "There is no screen to start voice input from", null)
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject(BUSY, "Voice input is already listening", null)
        return@AsyncFunction
      }
      val intent = recognizer(prompt, language)
      if (intent.resolveActivity(activity.packageManager) == null) {
        promise.reject(UNAVAILABLE, "This TV has no voice input", null)
        return@AsyncFunction
      }
      pending = promise
      try {
        activity.startActivityForResult(intent, REQUEST_CODE)
      } catch (e: ActivityNotFoundException) {
        pending = null
        promise.reject(UNAVAILABLE, "This TV has no voice input", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      val words = payload.data
        ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        ?.filter { it.isNotBlank() }
        .orEmpty()
      when (payload.resultCode) {
        Activity.RESULT_OK ->
          if (words.isNotEmpty()) promise.resolve(words)
          else promise.reject(NO_MATCH, "Nothing was heard", null)
        RecognizerIntent.RESULT_NO_MATCH ->
          promise.reject(NO_MATCH, "Nothing was heard", null)
        Activity.RESULT_CANCELED ->
          promise.reject(CANCELLED, "Voice input was closed", null)
        else ->
          promise.reject(FAILED, "Voice input failed (${payload.resultCode})", null)
      }
    }
  }

  /** The remote's search key was pressed: JavaScript hears it. */
  internal fun searchKey() {
    sendEvent(SEARCH_KEY)
  }

  companion object {
    internal const val SEARCH_KEY = "onSearchKey"
    private const val REQUEST_CODE = 0x564f
    private const val DEFAULT_LANGUAGE = "en-IN"
    private const val CANCELLED = "E_VOICE_CANCELLED"
    private const val NO_MATCH = "E_VOICE_NO_MATCH"
    private const val BUSY = "E_VOICE_BUSY"
    private const val UNAVAILABLE = "E_VOICE_UNAVAILABLE"
    private const val FAILED = "E_VOICE_FAILED"

    /** The module JavaScript listens to for the search key, or null while nothing listens. */
    @Volatile
    internal var listening: VoiceInputModule? = null

    /** Google's voice input for a short query, with `prompt` on its overlay. */
    private fun recognizer(prompt: String, language: String): Intent =
      Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
        if (prompt.isNotEmpty()) putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
      }
  }
}
