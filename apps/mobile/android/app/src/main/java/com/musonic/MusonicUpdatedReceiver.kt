package com.musonic

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.File

/**
 * After Musonic updated itself ([MusonicUpdaterModule]): Android stops the app to replace it,
 * then tells the new version with `MY_PACKAGE_REPLACED`. Android forbids an app in the background
 * to open its own screen, so a notification says the update is done and opens Musonic when
 * touched. Only when the update came from the app (a flag file written just before), not after
 * an update installed another way.
 *
 * @author DoodzProg
 */
class MusonicUpdatedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    val flag = File(context.filesDir, FLAG)
    if (!flag.exists()) return
    flag.delete()
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    val open = PendingIntent.getActivity(
        context, 0, launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val french = context.resources.configuration.locales[0].language == "fr"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(
          NotificationChannel(CHANNEL, if (french) "Mises à jour" else "Updates", NotificationManager.IMPORTANCE_HIGH))
    }
    val version = runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }
        .getOrNull()?.substringBefore('-').orEmpty()
    val notification = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_launcher_monochrome)
        .setColor(0xFFFF6B35.toInt())
        .setContentTitle(if (french) "Musonic $version est installé" else "Musonic $version is installed")
        .setContentText(if (french) "Touchez pour rouvrir Musonic." else "Tap to open Musonic again.")
        .setContentIntent(open)
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .build()
    runCatching { NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification) }
  }

  companion object {
    const val FLAG = "update-relaunch"
    private const val CHANNEL = "musonic-updates"
    const val NOTIFICATION_ID = 4210
  }
}
