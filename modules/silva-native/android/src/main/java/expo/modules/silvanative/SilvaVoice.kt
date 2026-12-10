package expo.modules.silvanative

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.WindowManager

/** Opening the voice screen (silva://voice) from the assistant gesture, the tile or a shortcut. */
internal object SilvaVoice {
  const val VOICE_URL = "silva://voice?talk=1"

  /** Set when the next activity start/intent should show over the lock screen. */
  @Volatile
  var lockScreenRequested = false

  fun isLocked(context: Context): Boolean {
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    return keyguard?.isKeyguardLocked == true
  }

  fun intent(context: Context, locked: Boolean): Intent {
    val url = if (locked) "$VOICE_URL&locked=1" else VOICE_URL
    return Intent(Intent.ACTION_VIEW, Uri.parse(url))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  }

  fun isLockedVoiceIntent(intent: Intent?): Boolean {
    val data = intent?.data ?: return false
    return data.scheme == "silva" && data.host == "voice" && data.getQueryParameter("locked") == "1"
  }

  /** Let [activity] show over the keyguard (true) or hide behind it again (false). */
  @Suppress("DEPRECATION")
  fun setShowWhenLocked(activity: Activity, show: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      activity.setShowWhenLocked(show)
      activity.setTurnScreenOn(show)
    } else {
      val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (show) {
        activity.window.addFlags(flags)
      } else {
        activity.window.clearFlags(flags)
      }
    }
  }
}
