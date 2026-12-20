package com.orangepos.boot

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log

class OrangePosBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return

    val enabled = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
      .getBoolean(PREFERENCE_ENABLED, false)
    if (!enabled) return

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      // Before Android 10, a direct launch is generally permitted, but OEM policy can still differ.
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
      launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
      try {
        context.startActivity(launchIntent)
      } catch (error: Exception) {
        Log.w(TAG, "Direct launch after boot was blocked by the device", error)
        postLaunchNotification(context)
      }
      return
    }

    // Android 10+ restricts background activity starts. Notify the user instead of claiming
    // that the app can reliably wake its UI from the background.
    postLaunchNotification(context)
  }

  private fun postLaunchNotification(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      Log.i(TAG, "Boot launch enabled, but notification permission is not granted")
      return
    }

    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "開機啟動提示", NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = "開機後提醒您開啟橘點 POS"
        },
      )
    }

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
    val pendingIntent = PendingIntent.getActivity(context, 0, launchIntent, pendingFlags)
    val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
      .setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle("橘點 POS 已準備就緒")
      .setContentText("點選此通知以開啟橘點 POS。若設為預設主畫面，亦可按 Home 開啟。")
      .setContentIntent(pendingIntent)
      .setAutoCancel(true)
      .setCategory(Notification.CATEGORY_STATUS)
      .build()
    manager.notify(NOTIFICATION_ID, notification)
  }

  companion object {
    const val PREFERENCES_NAME = "orangepos_boot_settings"
    const val PREFERENCE_ENABLED = "boot_launch_enabled"
    private const val CHANNEL_ID = "orangepos_boot_launch"
    private const val NOTIFICATION_ID = 74076
    private const val TAG = "OrangePosBoot"
  }
}
