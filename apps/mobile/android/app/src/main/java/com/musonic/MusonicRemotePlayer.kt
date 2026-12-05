package com.musonic

import android.net.Uri
import android.os.Bundle
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * The device the phone controls through Musonic Connect (ADR-019), shown in the media session
 * in place of the phone's own player: the notification, the lock screen, StandBy screens,
 * launcher widgets and watches then show that device's track and control it (ISS-060). It plays
 * nothing: play and pause reach JS as `remote-play` and `remote-pause`, next, previous and seeks
 * through [MusonicPlayerService.RemoteControls], and JS sends them to the device.
 *
 * @author DoodzProg
 */
@OptIn(UnstableApi::class)
class MusonicRemotePlayer : SimpleBasePlayer(Looper.getMainLooper()) {

  /** What the other device plays. [positionMs] is its position when this was sent. */
  data class Remote(
      val id: String,
      val title: String,
      val artist: String,
      val album: String,
      val artworkUri: String?,
      val durationMs: Long,
      val positionMs: Long,
      val playing: Boolean,
  )

  private var remote: Remote? = null

  fun show(next: Remote) {
    if (next == remote) return
    remote = next
    invalidateState()
  }

  override fun getState(): State {
    val builder = State.Builder().setAvailableCommands(COMMANDS)
    val shown = remote ?: return builder.setPlaybackState(Player.STATE_IDLE).build()
    val metadata = MediaMetadata.Builder()
        .setTitle(shown.title)
        .setArtist(shown.artist)
        .setAlbumTitle(shown.album)
        // Only covers served by the app (content://), as for the phone's own tracks.
        .apply { shown.artworkUri?.let(Uri::parse)?.takeIf { it.scheme == "content" }?.let(::setArtworkUri) }
        .build()
    val item = MediaItemData.Builder(shown.id)
        .setMediaItem(MediaItem.Builder().setMediaId(shown.id).setMediaMetadata(metadata).build())
        .setDurationUs(if (shown.durationMs > 0) shown.durationMs * 1000 else C.TIME_UNSET)
        .setIsSeekable(true)
        .build()
    return builder
        .setPlaylist(listOf(item))
        .setCurrentMediaItemIndex(0)
        .setPlaybackState(Player.STATE_READY)
        .setPlayWhenReady(shown.playing, Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE)
        .setContentPositionMs(
            if (shown.playing) PositionSupplier.getExtrapolating(shown.positionMs, 1f)
            else PositionSupplier.getConstant(shown.positionMs),
        )
        .build()
  }

  override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
    MusonicPlayback.emit(if (playWhenReady) "remote-play" else "remote-pause")
    // Shown at once; the device's answer comes back through Connect.
    remote = remote?.copy(playing = playWhenReady, positionMs = currentPosition)
    return Futures.immediateVoidFuture()
  }

  // Seeks reach JS through RemoteControls: only the position shown moves here.
  override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
    if (positionMs != C.TIME_UNSET) remote = remote?.copy(positionMs = positionMs)
    return Futures.immediateVoidFuture()
  }

  companion object {
    private val COMMANDS = Player.Commands.Builder()
        .addAll(
            Player.COMMAND_PLAY_PAUSE,
            Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_NEXT,
            Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_PREVIOUS,
            Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
            Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
            Player.COMMAND_GET_METADATA,
            Player.COMMAND_GET_TIMELINE,
        )
        .build()

    fun from(map: Bundle): Remote = Remote(
        id = map.getString("id") ?: "",
        title = map.getString("title") ?: "",
        artist = map.getString("artist") ?: "",
        album = map.getString("album") ?: "",
        artworkUri = map.getString("artwork"),
        durationMs = (map.getDouble("duration") * 1000).toLong(),
        positionMs = (map.getDouble("position") * 1000).toLong(),
        playing = map.getBoolean("playing"),
    )
  }
}
