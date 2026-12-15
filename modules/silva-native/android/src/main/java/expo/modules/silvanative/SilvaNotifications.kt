package expo.modules.silvanative

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONException
import org.json.JSONObject

/**
 * Renders the API's push payload `{id, title, body, type, url?, todo?}` as
 * a notification in one of Silva's channels. `type` is the channel
 * (Reminders / Briefing / Files); `url` is opened on tap; with `todo` the
 * notification gets "Done" and "Snooze 1h" buttons.
 */
internal object SilvaNotifications {
  const val ACTION_DONE = "expo.modules.silvanative.TODO_DONE"
  const val ACTION_SNOOZE = "expo.modules.silvanative.TODO_SNOOZE"
  const val EXTRA_TODO = "todo"
  const val EXTRA_NOTIFICATION_ID = "notification_id"

  private const val TAG = "SilvaNotifications"
  private const val ACCENT = 0xFF208AEF.toInt()

  private data class Channel(val id: String, val name: String, val importance: Int, val description: String)

  private val channels = mapOf(
    "Reminders" to Channel(
      "silva_reminders", "Reminders", NotificationManager.IMPORTANCE_HIGH,
      "Todos that are due and upcoming events",
    ),
    "Briefing" to Channel(
      "silva_briefing", "Briefing", NotificationManager.IMPORTANCE_DEFAULT,
      "The daily morning briefing",
    ),
    "Files" to Channel(
      "silva_files", "Files", NotificationManager.IMPORTANCE_LOW,
      "Processed uploads and questions about files",
    ),
    "Chat" to Channel(
      "silva_chat", "Chat", NotificationManager.IMPORTANCE_DEFAULT,
      "Answers Silva finished while the app was closed",
    ),
    "Mail" to Channel(
      "silva_mail", "Mail", NotificationManager.IMPORTANCE_DEFAULT,
      "New mail Silva thinks is important",
    ),
  )

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return
    }
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    channels.values.forEach { channel ->
      val created = NotificationChannel(channel.id, channel.name, channel.importance)
      created.description = channel.description
      manager.createNotificationChannel(created)
    }
  }

  fun show(context: Context, json: String) {
    val data = try {
      JSONObject(json)
    } catch (error: JSONException) {
      Log.w(TAG, "Push payload is not JSON: $error")
      return
    }
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      Log.w(TAG, "Notification permission not granted")
      return
    }
    ensureChannels(context)

    val id = data.optInt("id", (System.currentTimeMillis() % Int.MAX_VALUE).toInt())
    val type = data.optString("type", "Reminders")
    val channel = channels[type] ?: channels.getValue("Reminders")
    val title = data.optString("title", "Silva")
    val body = data.optString("body", "")
    val url = data.optString("url", "").ifEmpty { null }
    val todo = data.optString("todo", "").ifEmpty { null }

    val builder = NotificationCompat.Builder(context, channel.id)
      .setSmallIcon(R.drawable.silva_ic_notification)
      .setColor(ACCENT)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setPriority(
        if (type == "Reminders") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT,
      )
      .setContentIntent(openIntent(context, url, id))
    if (type == "Reminders") {
      builder.setCategory(NotificationCompat.CATEGORY_REMINDER)
    }
    if (todo != null) {
      builder.addAction(
        0, context.getString(R.string.silva_action_done), actionIntent(context, ACTION_DONE, todo, id),
      )
      builder.addAction(
        0, context.getString(R.string.silva_action_snooze), actionIntent(context, ACTION_SNOOZE, todo, id),
      )
    }

    try {
      NotificationManagerCompat.from(context).notify(id, builder.build())
    } catch (error: SecurityException) {
      Log.w(TAG, "Could not show notification: $error")
    }
  }

  private fun openIntent(context: Context, url: String?, id: Int): PendingIntent? {
    val intent = if (url != null) {
      Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
    } else {
      context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    }
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      context, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }

  private fun actionIntent(context: Context, action: String, todo: String, id: Int): PendingIntent {
    val intent = Intent(context, SilvaActionReceiver::class.java)
      .setAction(action)
      .putExtra(EXTRA_TODO, todo)
      .putExtra(EXTRA_NOTIFICATION_ID, id)
    return PendingIntent.getBroadcast(
      context,
      (action + todo).hashCode(),
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }
}
