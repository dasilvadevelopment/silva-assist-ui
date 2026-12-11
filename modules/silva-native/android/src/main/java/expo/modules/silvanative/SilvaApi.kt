package expo.modules.silvanative

import android.content.Context
import java.net.HttpURLConnection
import java.net.URL

/** Small blocking HTTP helper for the widget (call it off the main thread). */
internal object SilvaApi {
  class NotConfigured : Exception("Silva isn't signed in on this phone")

  fun request(context: Context, method: String, path: String, body: String? = null): String {
    val prefs = SilvaPrefs.get(context)
    val base = prefs.getString(SilvaPrefs.API_URL, null) ?: throw NotConfigured()
    val token = prefs.getString(SilvaPrefs.TOKEN, null) ?: throw NotConfigured()
    val connection = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
    try {
      connection.requestMethod = method
      connection.connectTimeout = 10_000
      connection.readTimeout = 25_000
      connection.setRequestProperty("Authorization", "Bearer $token")
      connection.setRequestProperty("Accept", "application/json")
      if (body != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.outputStream.use { it.write(body.toByteArray()) }
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
      if (code !in 200..299) {
        throw Exception("HTTP $code")
      }
      return text
    } finally {
      connection.disconnect()
    }
  }
}
