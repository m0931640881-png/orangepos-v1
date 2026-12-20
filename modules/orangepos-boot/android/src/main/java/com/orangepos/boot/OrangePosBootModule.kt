package com.orangepos.boot

import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OrangePosBootModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OrangePosBoot")

    Function("getBootLaunchEnabled") {
      val context = appContext.reactContext?.applicationContext
        ?: throw IllegalStateException("Android context unavailable")
      context.getSharedPreferences(OrangePosBootReceiver.PREFERENCES_NAME, 0)
        .getBoolean(OrangePosBootReceiver.PREFERENCE_ENABLED, false)
    }

    Function("setBootLaunchEnabled") { enabled: Boolean ->
      val context = appContext.reactContext?.applicationContext
        ?: throw IllegalStateException("Android context unavailable")
      val saved = context.getSharedPreferences(OrangePosBootReceiver.PREFERENCES_NAME, 0)
        .edit()
        .putBoolean(OrangePosBootReceiver.PREFERENCE_ENABLED, enabled)
        .commit()
      if (!saved) throw IllegalStateException("無法保存開機啟動設定，請稍後重試。")
      enabled
    }

    Function("openHomeAppSettings") {
      val context = appContext.currentActivity ?: appContext.reactContext
        ?: throw IllegalStateException("Android activity unavailable")
      val candidates = listOf(
        Intent(Settings.ACTION_HOME_SETTINGS),
        Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
      )
      val settingsIntent = candidates.firstOrNull { it.resolveActivity(context.packageManager) != null }
        ?: throw IllegalStateException("此 Android 系統未提供可開啟的預設主畫面設定頁。")
      context.startActivity(settingsIntent)
      true
    }
  }
}
