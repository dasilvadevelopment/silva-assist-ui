package expo.modules.silvanative

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

class SilvaNativePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> {
    return listOf(SilvaActivityListener(activityContext))
  }
}

/**
 * Shows the app over the lock screen only for a voice request started while
 * locked (assistant gesture / tile), and hides it behind the keyguard again
 * as soon as it is paused — so waking the phone later never reveals the app.
 */
internal class SilvaActivityListener(activityContext: Context) : ReactActivityLifecycleListener {
  private val activity = WeakReference(activityContext as? Activity)

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    apply(activity, activity.intent)
  }

  override fun onNewIntent(intent: Intent): Boolean {
    activity.get()?.let { apply(it, intent) }
    return false
  }

  override fun onPause(activity: Activity) {
    SilvaVoice.setShowWhenLocked(activity, false)
  }

  private fun apply(activity: Activity, intent: Intent?) {
    if (SilvaVoice.lockScreenRequested && SilvaVoice.isLockedVoiceIntent(intent)) {
      SilvaVoice.lockScreenRequested = false
      SilvaVoice.setShowWhenLocked(activity, true)
    }
  }
}
