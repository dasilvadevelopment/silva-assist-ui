package expo.modules.silvanative

import android.content.Context
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Log

/** The "Talk to Silva" app shortcut (long-press the app icon). */
internal object SilvaShortcuts {
  fun install(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
      return
    }
    try {
      val manager = context.getSystemService(ShortcutManager::class.java) ?: return
      val label = context.getString(R.string.silva_shortcut_voice)
      val shortcut = ShortcutInfo.Builder(context, "voice")
        .setShortLabel(label)
        .setLongLabel(label)
        .setIcon(Icon.createWithResource(context, R.drawable.silva_ic_mic))
        .setIntent(SilvaVoice.intent(context, false))
        .build()
      manager.setDynamicShortcuts(listOf(shortcut))
    } catch (error: Exception) {
      Log.w("SilvaShortcuts", "Could not add the app shortcut: $error")
    }
  }
}
