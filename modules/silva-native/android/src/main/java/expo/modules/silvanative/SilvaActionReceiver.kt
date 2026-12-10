package expo.modules.silvanative

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Handles "Done" and "Snooze 1h" on a todo reminder by calling the API
 * directly (URL and login token are handed over by the app via
 * `SilvaNative.configure`), so the app doesn't have to open.
 */
class SilvaActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val todo = intent.getStringExtra(SilvaNotifications.EXTRA_TODO) ?: return
    val notificationId = intent.getIntExtra(SilvaNotifications.EXTRA_NOTIFICATION_ID, 0)
    val encoded = Uri.encode(todo)
    val (path, done) = when (intent.action) {
      SilvaNotifications.ACTION_DONE -> "/api/todos/$encoded/complete" to "Todo completed"
      SilvaNotifications.ACTION_SNOOZE -> "/api/todos/$encoded/snooze?minutes=60" to "Snoozed for an hour"
      else -> return
    }

    val appContext = context.applicationContext
    val pending = goAsync()
    thread(name = "silva-notification-action") {
      val ok = try {
        post(appContext, path)
      } catch (error: Exception) {
        Log.w(TAG, "Notification action failed: $error")
        false
      }
      if (ok) {
        NotificationManagerCompat.from(appContext).cancel(notificationId)
      }
      Handler(Looper.getMainLooper()).post {
        val text = if (ok) done else "Couldn't reach Silva — open the app and try again"
        Toast.makeText(appContext, text, Toast.LENGTH_SHORT).show()
        pending.finish()
      }
    }
  }

  private fun post(context: Context, path: String): Boolean {
    val prefs = SilvaPrefs.get(context)
    val base = prefs.getString(SilvaPrefs.API_URL, null) ?: return false
    val token = prefs.getString(SilvaPrefs.TOKEN, null) ?: return false
    val connection = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
    return try {
      connection.requestMethod = "POST"
      connection.connectTimeout = 10_000
      connection.readTimeout = 20_000
      connection.doOutput = true
      connection.setRequestProperty("Authorization", "Bearer $token")
      connection.setRequestProperty("Content-Type", "application/json")
      connection.outputStream.use { it.write("{}".toByteArray()) }
      connection.responseCode in 200..299
    } finally {
      connection.disconnect()
    }
  }

  private companion object {
    const val TAG = "SilvaActionReceiver"
  }
}
