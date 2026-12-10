package expo.modules.silvanative

import android.content.Context
import android.content.SharedPreferences

/** App-private storage shared by the module, the push service and the action receiver. */
internal object SilvaPrefs {
  private const val NAME = "silva_native"

  const val API_URL = "api_url"
  const val TOKEN = "token"
  const val ENDPOINT = "endpoint"
  const val P256DH = "p256dh"
  const val AUTH = "auth"
  const val REGISTRATION_ERROR = "registration_error"

  fun get(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)
}

/** Forwards service events to the JS module while it is alive. */
internal object SilvaEvents {
  @Volatile
  var listener: ((String, Map<String, Any?>) -> Unit)? = null

  fun emit(action: String, data: Map<String, Any?> = emptyMap()) {
    listener?.invoke(action, data)
  }
}
