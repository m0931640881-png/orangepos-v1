package com.orangepos.tone

import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OrangePosToneModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var toneGenerator: ToneGenerator? = null
  private var playbackGeneration = 0

  private fun playDoubleTone() {
    handler.post {
      playbackGeneration += 1
      val generation = playbackGeneration
      val generator = try {
        toneGenerator ?: ToneGenerator(AudioManager.STREAM_ALARM, 100).also { toneGenerator = it }
      } catch (_: RuntimeException) {
        return@post
      }

      generator.stopTone()
      generator.startTone(ToneGenerator.TONE_PROP_BEEP2, 150)
      handler.postDelayed({
        if (generation == playbackGeneration) generator.startTone(ToneGenerator.TONE_PROP_ACK, 210)
      }, 195)
      handler.postDelayed({
        if (generation == playbackGeneration) generator.stopTone()
      }, 455)
    }
  }

  private fun releaseToneGenerator() {
    playbackGeneration += 1
    handler.removeCallbacksAndMessages(null)
    toneGenerator?.stopTone()
    toneGenerator?.release()
    toneGenerator = null
  }

  override fun definition() = ModuleDefinition {
    Name("OrangePosTone")

    Function("playNewOrder") {
      playDoubleTone()
    }

    OnDestroy {
      releaseToneGenerator()
    }
  }
}
