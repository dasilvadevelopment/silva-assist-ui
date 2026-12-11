package expo.modules.silvanative

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.RemoteViews
import android.widget.Toast
import kotlin.concurrent.thread

/**
 * Home-screen widget with open todos (due first) of one list: tap the
 * circle to tick a todo off, + opens the new-todo form, the mic opens
 * voice mode where what you say becomes a todo. The list is picked when
 * the widget is placed (SilvaTodoWidgetConfigActivity) and can be changed
 * by long-pressing the widget → reconfigure.
 */
class SilvaTodoWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
    appWidgetIds.forEach { update(context, manager, it) }
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    val edit = SilvaPrefs.get(context).edit()
    appWidgetIds.forEach { edit.remove(listKey(it)) }
    edit.apply()
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    when (intent.action) {
      ACTION_REFRESH -> refreshAll(context)
      ACTION_COMPLETE -> {
        val uid = intent.getStringExtra(EXTRA_UID) ?: return
        val appContext = context.applicationContext
        val pending = goAsync()
        thread(name = "silva-widget-complete") {
          val ok = try {
            SilvaApi.request(appContext, "POST", "/api/todos/${Uri.encode(uid)}/complete", "{}")
            true
          } catch (error: Exception) {
            Log.w(TAG, "Completing $uid failed: $error")
            false
          }
          Handler(Looper.getMainLooper()).post {
            if (!ok) {
              Toast.makeText(appContext, "Couldn't reach Silva", Toast.LENGTH_SHORT).show()
            }
            refreshAll(appContext)
            pending.finish()
          }
        }
      }
    }
  }

  companion object {
    private const val TAG = "SilvaTodoWidget"
    const val ACTION_REFRESH = "expo.modules.silvanative.WIDGET_REFRESH"
    const val ACTION_COMPLETE = "expo.modules.silvanative.WIDGET_COMPLETE"
    const val EXTRA_UID = "uid"

    /** null key = not configured yet; "" = default list; "*" = all lists. */
    fun listKey(appWidgetId: Int) = "widget_${appWidgetId}_list"

    fun listFor(context: Context, appWidgetId: Int): String =
      SilvaPrefs.get(context).getString(listKey(appWidgetId), "") ?: ""

    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, SilvaTodoWidget::class.java))
      ids.forEach { update(context, manager, it) }
      @Suppress("DEPRECATION")
      manager.notifyAppWidgetViewDataChanged(ids, R.id.silva_widget_list)
    }

    private fun link(context: Context, requestCode: Int, uri: String): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
        setPackage(context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      return PendingIntent.getActivity(
        context, requestCode, intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    fun update(context: Context, manager: AppWidgetManager, appWidgetId: Int) {
      val list = listFor(context, appWidgetId)
      val encoded = Uri.encode(if (list == "*") "" else list)
      val views = RemoteViews(context.packageName, R.layout.silva_todo_widget)
      views.setTextViewText(
        R.id.silva_widget_title,
        when (list) {
          "" -> "Todos"
          "*" -> "All todos"
          else -> list
        },
      )

      // The rows come from SilvaTodoWidgetService (one adapter per widget).
      val adapter = Intent(context, SilvaTodoWidgetService::class.java).apply {
        putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        data = Uri.parse("silva-widget://todos/$appWidgetId")
      }
      @Suppress("DEPRECATION")
      views.setRemoteAdapter(R.id.silva_widget_list, adapter)
      views.setEmptyView(R.id.silva_widget_list, R.id.silva_widget_empty)

      // Ticking a todo off: one broadcast template, each row adds its uid.
      val complete = Intent(context, SilvaTodoWidget::class.java).apply { action = ACTION_COMPLETE }
      views.setPendingIntentTemplate(
        R.id.silva_widget_list,
        PendingIntent.getBroadcast(
          context, appWidgetId, complete,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        ),
      )

      views.setOnClickPendingIntent(
        R.id.silva_widget_add, link(context, appWidgetId * 10 + 1, "silva://todo/new?list=$encoded"),
      )
      views.setOnClickPendingIntent(
        R.id.silva_widget_mic, link(context, appWidgetId * 10 + 2, "silva://voice?todo=1&list=$encoded"),
      )
      views.setOnClickPendingIntent(R.id.silva_widget_title, link(context, appWidgetId * 10 + 3, "silva://plan"))
      val refresh = Intent(context, SilvaTodoWidget::class.java).apply { action = ACTION_REFRESH }
      views.setOnClickPendingIntent(
        R.id.silva_widget_refresh,
        PendingIntent.getBroadcast(
          context, appWidgetId * 10 + 4, refresh,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
      )
      manager.updateAppWidget(appWidgetId, views)
    }
  }
}
