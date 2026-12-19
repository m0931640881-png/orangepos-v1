package com.orangepos.tone

import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OrangePosToneModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var toneGenerator: ToneGenerator? = null
  private var textToSpeech: TextToSpeech? = null
  private var ttsReady = false
  private var ttsInitializing = false
  private var pendingVoiceRequest: Pair<Int, String>? = null
  private var fallbackGeneration = -1
  @Volatile private var destroyed = false
  private var playbackGeneration = 0

  private fun startNewOrder(mode: String) {
    if (destroyed) return
    playbackGeneration += 1
    val generation = playbackGeneration
    stopCurrentOutput()

    when (mode) {
      "voice1", "voice2", "doorbell", "kitchen" -> playVoiceOrFallback(mode, generation)
      else -> playVoiceOrFallback("doorbell", generation)
    }
  }

  private fun playVoiceOrFallback(mode: String, generation: Int) {
    val engine = textToSpeech
    if (engine != null && ttsReady) {
      speakWithOfflineVoice(engine, mode, generation)
      return
    }
    if (ttsInitializing) {
      pendingVoiceRequest = generation to mode
      return
    }

    val context = appContext.reactContext
    if (context == null) {
      playVoiceFallback(generation)
      return
    }

    ttsInitializing = true
    pendingVoiceRequest = generation to mode
    try {
      textToSpeech = TextToSpeech(context.applicationContext) { status ->
        handler.post {
          ttsInitializing = false
          if (destroyed) return@post
          val request = pendingVoiceRequest
          pendingVoiceRequest = null
          val initializedEngine = textToSpeech
          if (status == TextToSpeech.SUCCESS && initializedEngine != null) {
            ttsReady = true
            installUtteranceListener(initializedEngine)
            if (request != null && request.first == playbackGeneration) {
              speakWithOfflineVoice(initializedEngine, request.second, request.first)
            }
          } else {
            ttsReady = false
            initializedEngine?.shutdown()
            textToSpeech = null
            if (request != null && request.first == playbackGeneration) playVoiceFallback(request.first)
          }
        }
      }
    } catch (_: RuntimeException) {
      ttsInitializing = false
      pendingVoiceRequest = null
      textToSpeech?.shutdown()
      textToSpeech = null
      playVoiceFallback(generation)
    }
  }

  private fun installUtteranceListener(engine: TextToSpeech) {
    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(utteranceId: String?) = Unit
      override fun onDone(utteranceId: String?) = Unit
      @Deprecated("Deprecated by Android; retained for older TTS engines")
      override fun onError(utteranceId: String?) {
        onError(utteranceId, TextToSpeech.ERROR)
      }
      override fun onError(utteranceId: String?, errorCode: Int) {
        val generation = utteranceId?.toIntOrNull() ?: return
        handler.post {
          if (!destroyed && generation == playbackGeneration) playVoiceFallback(generation)
        }
      }
    })
  }

  private fun speakWithOfflineVoice(engine: TextToSpeech, mode: String, generation: Int) {
    if (destroyed || generation != playbackGeneration) return
    val voice = findOfflineTraditionalChineseVoice(engine)
    if (voice == null) {
      playVoiceFallback(generation)
      return
    }

    val (phrase, speechRate, pitch) = when (mode) {
      "voice2" -> Triple("來單囉，有新的線上訂單", 1.04f, 1.12f)
      "doorbell" -> Triple("叮咚，您有一筆新的訂單。", 0.92f, 1.08f)
      "kitchen" -> Triple("廚房注意，新訂單請立即處理！", 1.12f, 0.94f)
      else -> Triple("您有新的掃碼訂單，請注意查看", 0.94f, 1.0f)
    }
    try {
      engine.voice = voice
      engine.setSpeechRate(speechRate)
      engine.setPitch(pitch)
      val parameters = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f) }
      val result = engine.speak(phrase, TextToSpeech.QUEUE_FLUSH, parameters, generation.toString())
      if (result == TextToSpeech.ERROR) playVoiceFallback(generation)
    } catch (_: RuntimeException) {
      playVoiceFallback(generation)
    }
  }

  private fun findOfflineTraditionalChineseVoice(engine: TextToSpeech): Voice? {
    return try {
      engine.voices?.firstOrNull { voice ->
        val locale = voice.locale
        val isChinese = locale.language.equals("zh", ignoreCase = true)
        val isTraditional = locale.country.equals("TW", ignoreCase = true) ||
          locale.script.equals("Hant", ignoreCase = true) ||
          locale.toLanguageTag().contains("-Hant", ignoreCase = true)
        isChinese && isTraditional && !voice.isNetworkConnectionRequired
      }
    } catch (_: RuntimeException) {
      null
    }
  }

  private fun playVoiceFallback(generation: Int) {
    if (destroyed || generation != playbackGeneration || fallbackGeneration == generation) return
    fallbackGeneration = generation
    playToneSequence(
      listOf(ToneGenerator.TONE_PROP_BEEP2, ToneGenerator.TONE_PROP_ACK),
      generation,
    )
  }

  private fun playToneSequence(tones: List<Int>, generation: Int) {
    if (destroyed || generation != playbackGeneration) return
    val generator = try {
      toneGenerator ?: ToneGenerator(AudioManager.STREAM_ALARM, 100).also { toneGenerator = it }
    } catch (_: RuntimeException) {
      return
    }

    generator.stopTone()
    val toneDurationMs = 150L
    val gapMs = 55L
    tones.forEachIndexed { index, tone ->
      val delay = index * (toneDurationMs + gapMs)
      handler.postDelayed({
        if (!destroyed && generation == playbackGeneration) generator.startTone(tone, toneDurationMs.toInt())
      }, delay)
    }
    val stopDelay = tones.size * toneDurationMs + (tones.size - 1).coerceAtLeast(0) * gapMs
    handler.postDelayed({
      if (generation == playbackGeneration) generator.stopTone()
    }, stopDelay)
  }

  private fun stopCurrentOutput() {
    toneGenerator?.stopTone()
    try {
      textToSpeech?.stop()
    } catch (_: RuntimeException) {
      // An engine may be shutting down while an alert is being replaced.
    }
  }

  private fun stopPlayback() {
    if (destroyed) return
    handler.post {
      if (destroyed) return@post
      playbackGeneration += 1
      pendingVoiceRequest = null
      stopCurrentOutput()
    }
  }

  private fun releasePlaybackResources() {
    playbackGeneration += 1
    pendingVoiceRequest = null
    handler.removeCallbacksAndMessages(null)
    toneGenerator?.stopTone()
    toneGenerator?.release()
    toneGenerator = null
    try {
      textToSpeech?.stop()
    } catch (_: RuntimeException) {
      // Safe to continue disposal even if the engine has already stopped.
    }
    try {
      textToSpeech?.shutdown()
    } catch (_: RuntimeException) {
      // Safe to continue disposal even if the engine has already stopped.
    }
    textToSpeech = null
    ttsReady = false
    ttsInitializing = false
  }

  override fun definition() = ModuleDefinition {
    Name("OrangePosTone")

    // Kept for APKs and JS callers that still use the original no-argument API.
    Function("playNewOrder") {
      handler.post { startNewOrder("doorbell") }
    }

    Function("playNewOrderWithMode") { mode: String ->
      handler.post { startNewOrder(mode) }
    }

    Function("stopNewOrderAlert") {
      stopPlayback()
    }

    OnDestroy {
      destroyed = true
      if (Looper.myLooper() == Looper.getMainLooper()) {
        releasePlaybackResources()
      } else {
        handler.post { releasePlaybackResources() }
      }
    }
  }
}
