package expo.modules.silvanative

import android.app.KeyguardManager
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.unifiedpush.android.connector.INSTANCE_DEFAULT
import org.unifiedpush.android.connector.UnifiedPush

/**
 * Silva's Android glue: UnifiedPush registration, API access for
 * notification buttons, and the voice/assistant helpers.
 */
class SilvaNativeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SilvaNative")

    Events("onPush")

    OnCreate {
      SilvaEvents.listener = { action, data ->
        sendEvent("onPush", mapOf("action" to action, "data" to data))
      }
      appContext.reactContext?.let { ctx ->
        SilvaNotifications.ensureChannels(ctx)
        SilvaShortcuts.install(ctx)
      }
    }

    OnDestroy {
      SilvaEvents.listener = null
    }

    // --- API access for the notification buttons ---------------------------

    Function("configure") { apiUrl: String?, token: String? ->
      SilvaPrefs.get(context).edit()
        .putString(SilvaPrefs.API_URL, apiUrl)
        .putString(SilvaPrefs.TOKEN, token)
        .commit()
      // Logged in or out: the todo widget shows the right thing again.
      SilvaTodoWidget.refreshAll(context)
    }

    // --- Home-screen widget ------------------------------------------------------

    Function("refreshWidgets") {
      SilvaTodoWidget.refreshAll(context)
    }

    // --- UnifiedPush ----------------------------------------------------------

    Function("getDistributors") {
      val ctx = context
      val saved = UnifiedPush.getSavedDistributor(ctx)
      UnifiedPush.getDistributors(ctx).map { id ->
        mapOf(
          "id" to id,
          "name" to appLabel(ctx, id),
          "isSaved" to (id == saved),
          "isInternal" to (id == ctx.packageName),
        )
      }
    }

    Function("getSavedDistributor") {
      UnifiedPush.getSavedDistributor(context)
    }

    Function("saveDistributor") { distributor: String ->
      UnifiedPush.saveDistributor(context, distributor)
    }

    Function("register") { vapid: String ->
      val ctx = appContext.currentActivity ?: context
      UnifiedPush.register(ctx, INSTANCE_DEFAULT, "Silva notifications", vapid)
    }

    Function("unregister") {
      UnifiedPush.unregister(context, INSTANCE_DEFAULT)
      SilvaPrefs.get(context).edit()
        .remove(SilvaPrefs.ENDPOINT)
        .remove(SilvaPrefs.P256DH)
        .remove(SilvaPrefs.AUTH)
        .apply()
    }

    Function("getRegistration") {
      val prefs = SilvaPrefs.get(context)
      mapOf(
        "url" to prefs.getString(SilvaPrefs.ENDPOINT, null),
        "pubKey" to prefs.getString(SilvaPrefs.P256DH, null),
        "auth" to prefs.getString(SilvaPrefs.AUTH, null),
        "error" to prefs.getString(SilvaPrefs.REGISTRATION_ERROR, null),
      )
    }

    Function("notificationsEnabled") {
      NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    Function("showLocalNotification") { json: String ->
      SilvaNotifications.show(context, json)
    }

    // --- Voice / digital assistant ------------------------------------------------

    Function("isDefaultAssistant") {
      val ctx = context
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ctx.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
      } else {
        Settings.Secure.getString(ctx.contentResolver, "assistant")
          ?.startsWith(ctx.packageName) == true
      }
    }

    /** Opens "Default apps" → "Digital assistant app" (the role can't be requested in-app). */
    Function("openAssistantSettings") {
      val ctx = context
      val attempts = listOf(
        Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
        Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
      )
      for (intent in attempts) {
        try {
          ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@Function true
        } catch (error: ActivityNotFoundException) {
          // try the next one
        }
      }
      false
    }

    Function("isLocked") {
      SilvaVoice.isLocked(context)
    }

    Function("setShowWhenLocked") { show: Boolean ->
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread { SilvaVoice.setShowWhenLocked(activity, show) }
      true
    }

    /** Ask for the PIN/fingerprint; resolves true once unlocked. */
    AsyncFunction("requestUnlock") { promise: Promise ->
      val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
      val activity = appContext.currentActivity
      if (keyguard == null || !keyguard.isKeyguardLocked) {
        promise.resolve(true)
        return@AsyncFunction
      }
      if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        promise.resolve(false)
        return@AsyncFunction
      }
      activity.runOnUiThread {
        keyguard.requestDismissKeyguard(
          activity,
          object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() {
              promise.resolve(true)
            }

            override fun onDismissCancelled() {
              promise.resolve(false)
            }

            override fun onDismissError() {
              promise.resolve(false)
            }
          },
        )
      }
    }
  }

  private fun appLabel(ctx: Context, packageName: String): String {
    return try {
      val info = ctx.packageManager.getApplicationInfo(packageName, 0)
      ctx.packageManager.getApplicationLabel(info).toString()
    } catch (error: PackageManager.NameNotFoundException) {
      packageName
    }
  }
}
