package com.musonic

import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

/**
 * Shares an image the app drew (a recap card, ADR-038) through Android's share sheet. React
 * Native's own Share only carries text on Android; this hands the file over by a
 * FileProvider, so no storage permission is needed and nothing lands in the gallery.
 */
class MusonicShareModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName(): String = "MusonicShare"

  /** Opens the share sheet with the PNG at `path`, which must be an image in the app's cache. */
  @ReactMethod
  fun shareImage(path: String, title: String, promise: Promise) {
    val ctx = reactApplicationContext
    try {
      val file = File(path.removePrefix("file://")).canonicalFile
      // Only files the app wrote to its own cache: never a path handed from elsewhere.
      val roots = listOfNotNull(ctx.cacheDir, ctx.externalCacheDir).map { it.canonicalPath + File.separator }
      // A PNG the app drew, nothing else of the cache (songs, covers, answers kept there).
      if (!file.isFile || !file.name.endsWith(".png") || roots.none { file.path.startsWith(it) }) {
        promise.reject("share", "Not an image of the app's cache")
        return
      }
      val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.share", file)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        // Through the chooser, the read grant only follows the clip data.
        clipData = ClipData.newRawUri(title, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(send, title)
      val activity = ctx.currentActivity
      if (activity != null) activity.startActivity(chooser)
      else ctx.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("share", e.message, e)
    }
  }
}

/** Its own class, so its declaration never clashes with a library's FileProvider. */
class MusonicShareProvider : FileProvider()
