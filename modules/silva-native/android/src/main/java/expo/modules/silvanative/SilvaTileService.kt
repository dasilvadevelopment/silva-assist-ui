package expo.modules.silvanative

import android.app.PendingIntent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings tile "Silva voice": opens the voice screen. */
class SilvaTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    qsTile?.let { tile ->
      tile.state = Tile.STATE_INACTIVE
      tile.updateTile()
    }
  }

  override fun onClick() {
    super.onClick()
    val locked = isLocked
    SilvaVoice.lockScreenRequested = locked
    val intent = SilvaVoice.intent(this, locked)
    if (Build.VERSION.SDK_INT >= 34) {
      val pending = PendingIntent.getActivity(
        this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      startActivityAndCollapse(pending)
    } else {
      startLegacy(intent)
    }
  }

  @Suppress("DEPRECATION")
  private fun startLegacy(intent: android.content.Intent) {
    startActivityAndCollapse(intent)
  }
}
