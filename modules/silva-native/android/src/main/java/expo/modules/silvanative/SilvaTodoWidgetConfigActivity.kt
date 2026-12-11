package expo.modules.silvanative

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Shown when the todo widget is placed (or reconfigured): pick which list
 * it shows. Lists come from Silva; without a connection the default list
 * and "All lists" are still offered.
 */
class SilvaTodoWidgetConfigActivity : Activity() {
  private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Backing out without a choice doesn't place the widget.
    setResult(RESULT_CANCELED)
    appWidgetId = intent?.extras?.getInt(
      AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID,
    ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
    if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
      finish()
      return
    }

    val padding = dp(20)
    val layout = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(padding, padding, padding, padding)
    }
    val title = TextView(this).apply {
      text = getString(R.string.silva_widget_pick_list)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      setPadding(0, 0, 0, dp(12))
    }
    val listView = ListView(this)
    layout.addView(title)
    layout.addView(listView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    setContentView(layout)

    // (label, stored value): "" = default list, "*" = all lists.
    val choices = mutableListOf(
      getString(R.string.silva_widget_default_list) to "",
      getString(R.string.silva_widget_all_lists) to "*",
    )
    val adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, choices.map { it.first }.toMutableList())
    listView.adapter = adapter
    listView.setOnItemClickListener { _, _, position, _ -> choose(choices[position].second) }

    thread(name = "silva-widget-lists") {
      val names = try {
        val json = JSONObject(SilvaApi.request(this, "GET", "/api/todo-lists"))
        val lists = json.optJSONArray("lists")
        (0 until (lists?.length() ?: 0)).map { lists!!.getString(it) }
      } catch (error: Exception) {
        emptyList()
      }
      runOnUiThread {
        if (!isFinishing && names.isNotEmpty()) {
          names.forEach { name -> choices.add(name to name) }
          adapter.clear()
          adapter.addAll(choices.map { it.first })
          adapter.notifyDataSetChanged()
        }
      }
    }
  }

  private fun choose(list: String) {
    SilvaPrefs.get(this).edit().putString(SilvaTodoWidget.listKey(appWidgetId), list).apply()
    val manager = AppWidgetManager.getInstance(this)
    SilvaTodoWidget.update(this, manager, appWidgetId)
    @Suppress("DEPRECATION")
    manager.notifyAppWidgetViewDataChanged(intArrayOf(appWidgetId), R.id.silva_widget_list)
    setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
    finish()
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}
