package expo.modules.silvanative

import android.app.Activity
import android.os.Bundle

/**
 * Started by Android for the "digital assistant" gesture (holding the side
 * button) once Silva is the default assistant app. It has no UI of its own:
 * it opens the app's voice screen and closes.
 */
class SilvaAssistActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val locked = SilvaVoice.isLocked(this)
    SilvaVoice.lockScreenRequested = locked
    startActivity(SilvaVoice.intent(this, locked))
    finish()
    overridePendingTransitionCompat()
  }

  @Suppress("DEPRECATION")
  private fun overridePendingTransitionCompat() {
    overridePendingTransition(0, 0)
  }
}
