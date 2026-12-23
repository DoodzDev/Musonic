package com.musonic

import android.os.Bundle
import kotlin.math.pow

/**
 * Volume normalization (issue #27): how much to turn a track down so that every track sounds
 * equally loud. The rule is `volumeFactor` in `packages/core/src/playback/loudness.ts`: keep
 * them in step.
 *
 * @author DoodzProg
 */
object MusonicLoudness {
  private const val TARGET_DB = 4.0
  private const val UNKNOWN_GAIN = -8.0

  /** Volume from 0 to 1 for a JS [track] (its `replayGain` holds the values of its file). */
  fun factor(mode: String, track: Bundle?): Float {
    // Episodes (`noFade`) are voices, without values: left alone.
    if (mode == "off" || track == null || track.getBoolean("noFade")) return 1f
    val gain = track.getBundle("replayGain")
    val known = (if (mode == "album") gain.number("albumGain") else null) ?: gain.number("trackGain")
    val db = (known ?: UNKNOWN_GAIN) + TARGET_DB
    return if (db >= 0) 1f else 10.0.pow(db / 20).toFloat()
  }

  private fun Bundle?.number(key: String): Double? =
      if (this != null && containsKey(key)) getDouble(key, Double.NaN).takeIf(Double::isFinite) else null
}
