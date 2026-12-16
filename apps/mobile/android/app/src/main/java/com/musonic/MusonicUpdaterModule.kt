package com.musonic

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Updates the app from inside it: downloads the APK of a release, checks it is this app,
 * newer and signed with the same key, then installs it with Android's [PackageInstaller].
 *
 * Android asks the user to confirm the first time (and allow "install unknown apps" once).
 * From Android 12 on, once Musonic installed itself, the next updates need no confirmation
 * ([PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED]). The update stops the app, and
 * Android does not let it reopen itself: [MusonicUpdatedReceiver] posts a notification that does.
 *
 * Events: `musonic-update-progress` `{received, total}`, `musonic-update-status`
 * `{status: "confirm" | "failed", message?}`.
 *
 * @author DoodzProg
 */
class MusonicUpdaterModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName(): String = "MusonicUpdater"

  init {
    // Musonic is open again: the "update installed" notification has done its job.
    runCatching { NotificationManagerCompat.from(context).cancel(MusonicUpdatedReceiver.NOTIFICATION_ID) }
  }

  private var receiver: BroadcastReceiver? = null
  @Volatile private var downloading = false

  /** `version`: this app's version name without the build suffix (`2.8.0`, not `2.8.0-bench`). */
  override fun getConstants(): Map<String, Any> {
    val ctx = reactApplicationContext
    val name = runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull()
    return if (name == null) emptyMap() else mapOf("version" to name.substringBefore('-'))
  }

  // Required by NativeEventEmitter on the JS side.
  @ReactMethod fun addListener(eventName: String) = Unit
  @ReactMethod fun removeListeners(count: Double) = Unit

  /** Whether Android lets Musonic install packages (the "install unknown apps" switch). */
  @ReactMethod
  fun canInstall(promise: Promise) {
    val ctx = reactApplicationContext
    promise.resolve(Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ctx.packageManager.canRequestPackageInstalls())
  }

  /** Opens Android's "install unknown apps" switch for Musonic. */
  @ReactMethod
  fun openInstallSettings(promise: Promise) {
    val ctx = reactApplicationContext
    try {
      val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("settings", e.message, e)
    }
  }

  /** Downloads `url` (following GitHub's redirect) to the cache; resolves with the file's path. */
  @ReactMethod
  fun download(url: String, promise: Promise) {
    if (downloading) return promise.reject("busy", "A download is already running")
    downloading = true
    Thread {
      try {
        val dir = File(reactApplicationContext.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val file = File(dir, "Musonic.apk")
        var conn = URL(url).openConnection() as HttpURLConnection
        var hops = 0
        // Cross-host redirects (github.com → objects.githubusercontent.com) are followed by hand.
        while (conn.responseCode in 300..399 && hops++ < 5) {
          val next = conn.getHeaderField("Location") ?: break
          conn.disconnect()
          conn = URL(URL(url), next).openConnection() as HttpURLConnection
        }
        if (conn.responseCode != 200) throw IllegalStateException("HTTP ${conn.responseCode}")
        val total = conn.contentLengthLong
        var received = 0L
        var lastSent = 0L
        conn.inputStream.use { input ->
          file.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val n = input.read(buffer)
              if (n < 0) break
              output.write(buffer, 0, n)
              received += n
              val now = SystemClock.elapsedRealtime()
              if (now - lastSent > 120) {
                lastSent = now
                progress(received, total)
              }
            }
          }
        }
        progress(received, if (total > 0) total else received)
        promise.resolve(file.absolutePath)
      } catch (e: Exception) {
        promise.reject("download", e.message ?: e.javaClass.simpleName, e)
      } finally {
        downloading = false
      }
    }.start()
  }

  /**
   * Installs the APK at `path` after checking it: this app's package, a newer version, the same
   * signing key (else Android would refuse it, with a less clear message). Resolves once the
   * install is handed to Android; the outcome comes as `musonic-update-status` (or the app restarts).
   */
  @ReactMethod
  fun install(path: String, promise: Promise) {
    val ctx = reactApplicationContext
    try {
      val file = File(path)
      val pm = ctx.packageManager
      val archive = archiveInfo(pm, file.absolutePath) ?: return promise.reject("invalid", "Not an Android package")
      if (archive.packageName != ctx.packageName) return promise.reject("invalid", "Another app's package: ${archive.packageName}")
      val installed = installedInfo(pm, ctx.packageName)
      if (versionCode(archive) <= versionCode(installed)) return promise.reject("older", "Not newer than the installed version")
      if (signatures(archive) != signatures(installed)) return promise.reject("signature", "Signed with another key")

      listen(ctx)
      val installer = pm.packageInstaller
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(ctx.packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
      }
      val id = installer.createSession(params)
      installer.openSession(id).use { session ->
        session.openWrite("Musonic.apk", 0, file.length()).use { out ->
          file.inputStream().use { it.copyTo(out) }
          session.fsync(out)
        }
        // Opens the app again once Android has replaced it (see MusonicUpdatedReceiver).
        File(ctx.filesDir, MusonicUpdatedReceiver.FLAG).writeText(SystemClock.elapsedRealtime().toString())
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
        val status = PendingIntent.getBroadcast(ctx, id, Intent(ACTION_STATUS).setPackage(ctx.packageName), flags)
        session.commit(status.intentSender)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("install", e.message ?: e.javaClass.simpleName, e)
    }
  }

  private fun listen(ctx: Context) {
    if (receiver != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context, intent: Intent) {
        when (val code = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
          PackageInstaller.STATUS_PENDING_USER_ACTION -> {
            @Suppress("DEPRECATION")
            val confirm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
              intent.getParcelableExtra(Intent.EXTRA_INTENT)
            }
            confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)?.let(c::startActivity)
            status("confirm", null)
          }
          PackageInstaller.STATUS_SUCCESS -> Unit
          else -> {
            File(c.filesDir, MusonicUpdatedReceiver.FLAG).delete()
            val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
            status(if (code == PackageInstaller.STATUS_FAILURE_ABORTED) "cancelled" else "failed", message)
          }
        }
      }
    }
    ContextCompat.registerReceiver(ctx, r, IntentFilter(ACTION_STATUS), ContextCompat.RECEIVER_NOT_EXPORTED)
    receiver = r
  }

  private fun progress(received: Long, total: Long) {
    emit("musonic-update-progress", Arguments.createMap().apply {
      putDouble("received", received.toDouble())
      putDouble("total", total.toDouble())
    })
  }

  private fun status(status: String, message: String?) {
    emit("musonic-update-status", Arguments.createMap().apply {
      putString("status", status)
      if (message != null) putString("message", message)
    })
  }

  private fun emit(name: String, payload: WritableMap) {
    if (!reactApplicationContext.hasActiveReactInstance()) return
    reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(name, payload)
  }

  override fun invalidate() {
    receiver?.let { runCatching { reactApplicationContext.unregisterReceiver(it) } }
    receiver = null
    super.invalidate()
  }

  @Suppress("DEPRECATION")
  private fun archiveInfo(pm: PackageManager, path: String): PackageInfo? =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNING_CERTIFICATES)
      } else {
        pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNATURES)
      }

  @Suppress("DEPRECATION")
  private fun installedInfo(pm: PackageManager, name: String): PackageInfo =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        pm.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES)
      } else {
        pm.getPackageInfo(name, PackageManager.GET_SIGNATURES)
      }

  @Suppress("DEPRECATION")
  private fun versionCode(info: PackageInfo): Long =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

  /** SHA-256 of each signing certificate, sorted: equal sets = same key. */
  @SuppressLint("PackageManagerGetSignatures")
  @Suppress("DEPRECATION")
  private fun signatures(info: PackageInfo): List<String> {
    val sigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.signingInfo?.apkContentsSigners
    } else {
      info.signatures
    } ?: return emptyList()
    val sha = MessageDigest.getInstance("SHA-256")
    return sigs.map { s -> sha.digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }.sorted()
  }

  companion object {
    private const val ACTION_STATUS = "com.musonic.UPDATE_STATUS"
  }
}
