package expo.modules.silvanative

import android.util.Log
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/**
 * UnifiedPush callbacks. The endpoint is stored so the JS side can send it
 * to the API; messages are shown as Silva notifications natively, so they
 * also arrive when the app is closed.
 */
class SilvaPushService : PushService() {
  override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
    val keys = endpoint.pubKeySet
    SilvaPrefs.get(this).edit()
      .putString(SilvaPrefs.ENDPOINT, endpoint.url)
      .putString(SilvaPrefs.P256DH, keys?.pubKey)
      .putString(SilvaPrefs.AUTH, keys?.auth)
      .remove(SilvaPrefs.REGISTRATION_ERROR)
      .apply()
    SilvaEvents.emit(
      "registered",
      mapOf("url" to endpoint.url, "pubKey" to keys?.pubKey, "auth" to keys?.auth),
    )
  }

  override fun onMessage(message: PushMessage, instance: String) {
    if (!message.decrypted) {
      Log.w(TAG, "Ignoring a push message that could not be decrypted")
      return
    }
    SilvaNotifications.show(applicationContext, String(message.content, Charsets.UTF_8))
  }

  override fun onRegistrationFailed(reason: FailedReason, instance: String) {
    SilvaPrefs.get(this).edit().putString(SilvaPrefs.REGISTRATION_ERROR, reason.name).apply()
    SilvaEvents.emit("registrationFailed", mapOf("reason" to reason.name))
  }

  override fun onUnregistered(instance: String) {
    SilvaPrefs.get(this).edit()
      .remove(SilvaPrefs.ENDPOINT)
      .remove(SilvaPrefs.P256DH)
      .remove(SilvaPrefs.AUTH)
      .apply()
    SilvaEvents.emit("unregistered")
  }

  private companion object {
    const val TAG = "SilvaPushService"
  }
}
