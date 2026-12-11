package expo.modules.silvanative

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import org.json.JSONArray
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Supplies the widget's rows: open todos of its list, due first. */
class SilvaTodoWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
    TodoFactory(
      applicationContext,
      intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID),
    )
}

private data class WidgetTodo(val uid: String, val title: String, val due: String?, val overdue: Boolean)

private class TodoFactory(private val context: Context, private val appWidgetId: Int) :
  RemoteViewsService.RemoteViewsFactory {
  private var todos: List<WidgetTodo> = emptyList()

  override fun onCreate() {}

  override fun onDataSetChanged() {
    // Runs on a binder thread: blocking network is fine here.
    val list = SilvaTodoWidget.listFor(context, appWidgetId)
    val query = if (list.isEmpty() || list == "*") "" else "?list=${Uri.encode(list)}"
    todos = try {
      val json = JSONArray(SilvaApi.request(context, "GET", "/api/todos$query"))
      val defaultOnly = list.isEmpty()
      val defaultName = if (defaultOnly) defaultList() else null
      (0 until json.length())
        .map { json.getJSONObject(it) }
        .filter { !it.optBoolean("completed", false) }
        .filter { !defaultOnly || defaultName == null || it.optString("list") == defaultName }
        .map {
          WidgetTodo(
            uid = it.getString("uid"),
            title = it.optString("title", "(no title)"),
            due = if (it.isNull("due")) null else it.optString("due"),
            overdue = it.optBoolean("overdue", false),
          )
        }
        .sortedWith(compareBy<WidgetTodo>({ it.due == null }, { it.due ?: "" }, { it.title.lowercase() }))
    } catch (error: Exception) {
      Log.w("SilvaTodoWidget", "Loading todos failed: $error")
      todos // keep what was shown
    }
  }

  private fun defaultList(): String? = try {
    org.json.JSONObject(SilvaApi.request(context, "GET", "/api/todo-lists")).optString("default").ifEmpty { null }
  } catch (error: Exception) {
    null
  }

  override fun onDestroy() {
    todos = emptyList()
  }

  override fun getCount(): Int = todos.size

  override fun getViewAt(position: Int): RemoteViews {
    val todo = todos.getOrNull(position)
    val views = RemoteViews(context.packageName, R.layout.silva_todo_widget_item)
    if (todo == null) return views
    views.setTextViewText(R.id.silva_item_title, todo.title)
    val due = formatDue(todo.due)
    if (due != null) {
      views.setViewVisibility(R.id.silva_item_due, View.VISIBLE)
      views.setTextViewText(R.id.silva_item_due, if (todo.overdue) "Overdue · $due" else due)
      views.setTextColor(
        R.id.silva_item_due,
        context.getColor(if (todo.overdue) R.color.silva_widget_overdue else R.color.silva_widget_secondary),
      )
    } else {
      views.setViewVisibility(R.id.silva_item_due, View.GONE)
    }
    val fill = Intent().putExtra(SilvaTodoWidget.EXTRA_UID, todo.uid)
    views.setOnClickFillInIntent(R.id.silva_item_check, fill)
    return views
  }

  private fun formatDue(value: String?): String? {
    if (value.isNullOrEmpty()) return null
    return try {
      if (value.length <= 10) {
        val date = LocalDate.parse(value)
        relative(date) ?: date.format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault()))
      } else {
        val time = OffsetDateTime.parse(value).atZoneSameInstant(java.time.ZoneId.systemDefault())
        val day = relative(time.toLocalDate()) ?: time.format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault()))
        "$day ${time.format(DateTimeFormatter.ofPattern("HH:mm"))}"
      }
    } catch (error: Exception) {
      value
    }
  }

  private fun relative(date: LocalDate): String? {
    val today = LocalDate.now()
    return when (date) {
      today -> "Today"
      today.plusDays(1) -> "Tomorrow"
      today.minusDays(1) -> "Yesterday"
      else -> null
    }
  }

  override fun getLoadingView(): RemoteViews? = null

  override fun getViewTypeCount(): Int = 1

  override fun getItemId(position: Int): Long = todos.getOrNull(position)?.uid?.hashCode()?.toLong() ?: position.toLong()

  override fun hasStableIds(): Boolean = true
}
