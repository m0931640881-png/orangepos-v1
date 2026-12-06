package com.orangepos.printer

import android.app.PendingIntent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothSocket
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.SystemClock
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.charset.Charset
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.ConcurrentHashMap

class OrangePosPrinterModule : Module() {
  private val sppUuid = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val usbPermissionAction: String get() = "${appContext.reactContext?.packageName}.ORANGEPOS_USB_PERMISSION"
  private val maxPayload = 4 * 1024 * 1024
  private val big5 = Charset.forName("Big5")
  private val endpointLocks = ConcurrentHashMap<String, Mutex>()
  private val endpointNextSendAt = ConcurrentHashMap<String, Long>()
  private val endpointCooldownMs = 600L
  private val bluetoothPolicy = BluetoothReliabilityPolicy()
  private val bluetoothSockets = ConcurrentHashMap<String, BluetoothSocket>()
  private val bluetoothHeartbeatJobs = ConcurrentHashMap<String, Job>()
  private val bluetoothSessionLocks = ConcurrentHashMap<String, Any>()

  override fun definition() = ModuleDefinition {
    Name("OrangePosPrinter")

    AsyncFunction("getPairedBluetoothDevices") { promise: Promise ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
      if (Build.VERSION.SDK_INT >= 31 && context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
        val permissions = appContext.permissions
        if (permissions == null) { promise.reject("E_BT_PERMISSION", "無法請求藍牙權限；請至 Android 應用程式權限設定允許附近裝置。", null); return@AsyncFunction }
        permissions.askForPermissions({ result ->
          val granted = result[android.Manifest.permission.BLUETOOTH_CONNECT]?.status?.name == "GRANTED" && result[android.Manifest.permission.BLUETOOTH_SCAN]?.status?.name == "GRANTED"
          if (granted) resolvePairedBluetooth(promise)
          else promise.reject("E_BT_PERMISSION_DENIED", "未允許附近裝置／Bluetooth Connect 與 Scan 權限。", null)
        }, android.Manifest.permission.BLUETOOTH_CONNECT, android.Manifest.permission.BLUETOOTH_SCAN)
        return@AsyncFunction
      }
      resolvePairedBluetooth(promise)
    }

    AsyncFunction("scanUsbDevices") { promise: Promise ->
      ioScope.launch {
        try {
          val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
          val manager = context.getSystemService(Context.USB_SERVICE) as UsbManager
          val devices = manager.deviceList.values.map { usb -> mapOf("id" to usb.deviceName, "name" to usb.productName?.toString().orEmpty().ifBlank { "USB printer" }, "vendorId" to usb.vendorId, "productId" to usb.productId) }
          promise.resolve(mapOf("devices" to devices))
        } catch (e: Exception) { promise.reject("E_USB_SCAN", e.message ?: "USB 掃描失敗。", e) }
      }
    }

    AsyncFunction("requestUsbPermission") { deviceId: String, promise: Promise ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
      val manager = context.getSystemService(Context.USB_SERVICE) as UsbManager
      val device = manager.deviceList[deviceId] ?: run { promise.reject("E_USB_DEVICE", "USB 裝置已拔除，請重新掃描。", null); return@AsyncFunction }
      if (manager.hasPermission(device)) { promise.resolve(true); return@AsyncFunction }
      val intent = Intent(usbPermissionAction).setPackage(context.packageName)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      val pending = PendingIntent.getBroadcast(context, device.deviceId, intent, flags)
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, result: Intent) {
          try { context.unregisterReceiver(this) } catch (_: Exception) {}
          val granted = result.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
          if (granted) promise.resolve(true) else promise.reject("E_USB_PERMISSION_DENIED", "使用者未授權此 USB 裝置。", null)
        }
      }
      if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, IntentFilter(usbPermissionAction), Context.RECEIVER_NOT_EXPORTED)
      else context.registerReceiver(receiver, IntentFilter(usbPermissionAction))
      manager.requestPermission(device, pending)
    }

    AsyncFunction("checkTcp") { host: String, port: Int, promise: Promise ->
      ioScope.launch {
        val startedAt = SystemClock.elapsedRealtime()
        try {
          if (!isPrivateAddress(host)) throw IllegalArgumentException("僅允許私有區網 IPv4 位址。")
          if (port !in 1..65535) throw IllegalArgumentException("TCP Port 必須介於 1–65535。")
          val socket = Socket()
          try { socket.connect(InetSocketAddress(host, port), 2000) } finally { try { socket.close() } catch (_: Exception) {} }
          promise.resolve(mapOf("success" to true, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt)))
        } catch (e: Exception) {
          promise.resolve(mapOf("success" to false, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt), "error" to (e.message ?: e.toString())))
        }
      }
    }

    AsyncFunction("checkUsb") { deviceId: String, promise: Promise ->
      ioScope.launch {
        val startedAt = SystemClock.elapsedRealtime()
        try {
          val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
          val manager = context.getSystemService(Context.USB_SERVICE) as UsbManager
          val device = manager.deviceList[deviceId] ?: throw IOException("USB 設備未連接或已拔除。")
          if (!manager.hasPermission(device)) throw SecurityException("USB 設備尚未授權；請重新選擇設備並允許 USB 存取。")
          var usable = false
          for (interfaceIndex in 0 until device.interfaceCount) {
            val intf = device.getInterface(interfaceIndex)
            val hasBulkOut = (0 until intf.endpointCount).map { intf.getEndpoint(it) }
              .any { it.direction == UsbConstants.USB_DIR_OUT && it.type == UsbConstants.USB_ENDPOINT_XFER_BULK }
            if (!hasBulkOut) continue
            val connection = manager.openDevice(device) ?: throw IOException("無法開啟 USB 設備。")
            var claimed = false
            try {
              claimed = connection.claimInterface(intf, true)
              if (!claimed) throw IOException("無法取得 USB 列印介面。")
              usable = true
            } finally {
              if (claimed) try { connection.releaseInterface(intf) } catch (_: Exception) {}
              connection.close()
            }
            if (usable) break
          }
          if (!usable) throw IOException("USB 設備沒有可用的 Bulk OUT 列印端點。")
          promise.resolve(mapOf("success" to true, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt)))
        } catch (e: Exception) {
          promise.resolve(mapOf("success" to false, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt), "error" to (e.message ?: e.toString())))
        }
      }
    }

    @Suppress("MissingPermission", "DEPRECATION")
    AsyncFunction("checkBluetooth") { address: String, promise: Promise ->
      ioScope.launch {
        val startedAt = SystemClock.elapsedRealtime()
        var probeSocket: BluetoothSocket? = null
        try {
          val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
          if (Build.VERSION.SDK_INT >= 31 && (
            context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_SCAN) != android.content.pm.PackageManager.PERMISSION_GRANTED
          )) throw SecurityException("缺少藍牙權限；請重新列出已配對設備並允許附近裝置權限。")
          val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IllegalStateException("此 Android 裝置沒有 Bluetooth Adapter。")
          if (!adapter.isEnabled) throw IOException("Android 藍牙目前已關閉。")
          val normalizedAddress = address.trim()
          val device = adapter.getRemoteDevice(normalizedAddress)
          if (device.bondState != BluetoothDevice.BOND_BONDED) throw IOException("藍牙設備尚未配對。")
          val key = normalizedAddress.replace('-', ':').uppercase()
          val existing = bluetoothSockets[key]?.takeIf { it.isConnected }
          if (existing == null) {
            adapter.cancelDiscovery()
            val candidate = device.createInsecureRfcommSocketToServiceRecord(sppUuid)
            probeSocket = candidate
            val timedOut = AtomicBoolean(false)
            val timeoutJob = ioScope.launch {
              delay(2000)
              if (!candidate.isConnected) {
                timedOut.set(true)
                try { candidate.close() } catch (_: Exception) {}
              }
            }
            try {
              candidate.connect()
              if (timedOut.get()) throw IOException("Bluetooth SPP 連線逾時（2 秒）。")
            } finally {
              timeoutJob.cancel()
            }
          }
          promise.resolve(mapOf("success" to true, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt)))
        } catch (e: Exception) {
          promise.resolve(mapOf("success" to false, "elapsedMs" to (SystemClock.elapsedRealtime() - startedAt), "error" to (e.message ?: e.toString())))
        } finally {
          try { probeSocket?.close() } catch (_: Exception) {}
        }
      }
    }

    AsyncFunction("send") { target: Map<String, Any>, payloadBase64: String, promise: Promise ->
      if (payloadBase64.length > ((maxPayload + 2) / 3) * 4 + 8) { promise.reject("E_PAYLOAD_TOO_LARGE", "列印資料超過 4 MiB 上限。", null); return@AsyncFunction }
      val bytes = try { Base64.decode(payloadBase64, Base64.DEFAULT) } catch (e: Exception) { promise.reject("E_PAYLOAD_INVALID", "列印資料不是有效 Base64。", e); return@AsyncFunction }
      if (bytes.isEmpty() || bytes.size > maxPayload) { promise.reject("E_PAYLOAD_TOO_LARGE", "列印資料不可為空且不得超過 4 MiB。", null); return@AsyncFunction }
      ioScope.launch {
        try {
          val written = sendQueued(target, bytes)
          promise.resolve(mapOf("bytesWritten" to written, "message" to "資料已寫入傳輸通道；不代表印表機已實際出紙。"))
        } catch (e: Exception) { promise.reject("E_PRINT_TRANSPORT", e.message ?: "列印傳輸失敗。", e) }
      }
    }

    AsyncFunction("previewEscPosRaster") { payload: String, paperWidth: Int ->
      Base64.encodeToString(rasterizeEscPos(payload, paperWidth), Base64.NO_WRAP)
    }

    AsyncFunction("printBatch") { jobs: List<Map<String, Any>>, promise: Promise ->
      if (jobs.size > 100) { promise.reject("E_BATCH_TOO_LARGE", "單次最多派送 100 台出單機。", null); return@AsyncFunction }
      ioScope.launch {
        try {
          val results = coroutineScope {
            val channel = Channel<Map<String, Any>>(capacity = jobs.size.coerceAtLeast(1))
            val endpointGroups = jobs.withIndex().groupBy { indexedJob ->
              try {
                val profile = indexedJob.value["profile"] as? Map<String, Any> ?: throw IllegalArgumentException("列印任務缺少出單機設定。")
                printerTargetKey(profileToTarget(profile))
              } catch (_: Exception) {
                "invalid-job-${indexedJob.index}"
              }
            }
            val networkSkewIndexes = endpointGroups.keys.filter { it.startsWith("network:") }.withIndex().associate { it.value to it.index }
            endpointGroups.forEach { (endpointKey, endpointJobs) ->
              launch(Dispatchers.IO) {
                networkSkewIndexes[endpointKey]?.let { index -> if (index > 0) delay(80L * index) }
                for ((index, job) in endpointJobs) {
                  val id = job["id"] as? String ?: "unknown-$index"
                  val result = try {
                    val profile = job["profile"] as? Map<String, Any> ?: throw IllegalArgumentException("列印任務缺少出單機設定。")
                    val mode = profile["mode"] as? String
                    val fontMode = profile["fontMode"] as? String ?: "traditional-big5"
                    val payloadBase64 = job["payloadBase64"] as? String
                    val formattedPayload = job["payload"] as? String
                    val bytes = when {
                      mode != "tspl" && fontMode == "raster" -> rasterizeEscPos(
                        formattedPayload ?: throw IllegalArgumentException("點陣列印缺少 formatter 產生的文字 payload。"),
                        (profile["paperWidth"] as? Number)?.toInt() ?: 80,
                      )
                      payloadBase64 != null -> decodePrinterPayload(payloadBase64)
                      else -> {
                        // Compatibility fallback for older JS bundles; current batches pass exact encoded bytes.
                        val legacyPayload = formattedPayload ?: throw IllegalArgumentException("列印任務缺少 formatter 產生的 payload bytes。")
                        when (mode) {
                          "tspl" -> legacyPayload.toByteArray(big5)
                          else -> when (fontMode) {
                            "traditional-big5" -> legacyPayload.toByteArray(big5)
                            "simplified-gbk" -> legacyPayload.toByteArray(Charset.forName("GBK"))
                            "raster" -> rasterizeEscPos(legacyPayload, (profile["paperWidth"] as? Number)?.toInt() ?: 80)
                            else -> throw IllegalArgumentException("不支援的字體模式：$fontMode")
                          }
                        }
                      }
                    }
                    if (bytes.isEmpty() || bytes.size > maxPayload) throw IllegalArgumentException("列印資料不可為空且不得超過 4 MiB。")
                    val written = sendQueued(profileToTarget(profile), bytes)
                    mapOf("index" to index, "id" to id, "success" to true, "bytesWritten" to written)
                  } catch (e: Exception) {
                    mapOf("index" to index, "id" to id, "success" to false, "error" to e.toString())
                  }
                  channel.send(result)
                }
              }
            }
            (jobs.indices).map { channel.receive() }.sortedBy { (it["index"] as Number).toInt() }
          }
          promise.resolve(results)
        } catch (e: Exception) {
          promise.reject("E_PRINT_BATCH", e.toString(), e)
        }
      }
    }

    OnDestroy {
      bluetoothHeartbeatJobs.values.forEach { it.cancel() }
      bluetoothHeartbeatJobs.clear()
      bluetoothSockets.values.forEach { try { it.close() } catch (_: Exception) {} }
      bluetoothSockets.clear()
      ioScope.cancel()
    }
  }

  private fun rasterizeEscPos(payload: String, paperWidth: Int): ByteArray {
    require(paperWidth == 58 || paperWidth == 80) { "紙寬必須是 58 或 80 mm。" }
    val widthDots = if (paperWidth == 58) 384 else 576
    val rowBytes = widthDots / 8
    val output = java.io.ByteArrayOutputStream()
    val text = StringBuilder()
    var alignment = 0
    var bold = false
    var widthScale = 1
    var heightScale = 1
    var lineSpacingDots = 36

    fun appendBytes(bytes: ByteArray) {
      if (output.size() + bytes.size > maxPayload) throw IllegalArgumentException("光柵列印資料超過 4 MiB 上限。")
      output.write(bytes)
    }

    fun renderLine() {
      val lineText = text.toString()
      val lineHeight = maxOf(lineSpacingDots, 36 * heightScale).coerceAtLeast(1)
      val bitmap = Bitmap.createBitmap(widthDots, lineHeight, Bitmap.Config.ARGB_8888)
      try {
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.WHITE)
        if (lineText.isNotEmpty()) {
          val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            color = Color.BLACK
            textSize = 24f * heightScale
            textScaleX = widthScale.toFloat()
            typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
          }
          val metrics = paint.fontMetrics
          val baseline = (lineHeight - metrics.ascent - metrics.descent) / 2f
          val measured = paint.measureText(lineText)
          val x = when (alignment) {
            1 -> (widthDots - measured) / 2f
            2 -> widthDots - measured
            else -> 0f
          }
          canvas.drawText(lineText, x, baseline, paint)
        }

        val pixels = IntArray(widthDots * lineHeight)
        bitmap.getPixels(pixels, 0, widthDots, 0, 0, widthDots, lineHeight)
        val raster = ByteArray(rowBytes * lineHeight)
        for (y in 0 until lineHeight) {
          for (x in 0 until widthDots) {
            val pixel = pixels[y * widthDots + x]
            val luminance = (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
            if (luminance < 160) {
              val offset = y * rowBytes + x / 8
              raster[offset] = (raster[offset].toInt() or (0x80 ushr (x and 7))).toByte()
            }
          }
        }
        val header = byteArrayOf(
          0x1d, 0x76, 0x30, 0,
          (rowBytes and 0xff).toByte(), ((rowBytes ushr 8) and 0xff).toByte(),
          (lineHeight and 0xff).toByte(), ((lineHeight ushr 8) and 0xff).toByte(),
        )
        appendBytes(header)
        appendBytes(raster)
      } finally {
        bitmap.recycle()
      }
      text.setLength(0)
    }

    var index = 0
    while (index < payload.length) {
      when (val character = payload[index]) {
        '\u001b' -> {
          if (index + 1 >= payload.length) { index++; continue }
          when (payload[index + 1]) {
            '@' -> {
              if (text.isNotEmpty()) renderLine()
              appendBytes(byteArrayOf(0x1b.toByte(), '@'.code.toByte()))
              alignment = 0
              bold = false
              widthScale = 1
              heightScale = 1
              lineSpacingDots = 36
              index += 2
            }
            '!' -> index = minOf(payload.length, index + 3)
            '3' -> {
              if (index + 2 < payload.length) lineSpacingDots = payload[index + 2].code
              index = minOf(payload.length, index + 3)
            }
            '2' -> { lineSpacingDots = 36; index += 2 }
            'a' -> {
              alignment = if (index + 2 < payload.length) payload[index + 2].code.coerceIn(0, 2) else 0
              index = minOf(payload.length, index + 3)
            }
            'E' -> {
              bold = index + 2 < payload.length && payload[index + 2].code != 0
              index = minOf(payload.length, index + 3)
            }
            'd' -> {
              if (text.isNotEmpty()) renderLine()
              if (index + 2 < payload.length) {
                appendBytes(byteArrayOf(0x1b.toByte(), 'd'.code.toByte(), payload[index + 2].code.toByte()))
              }
              index = minOf(payload.length, index + 3)
            }
            else -> index += 2
          }
        }
        '\u001d' -> {
          if (index + 1 >= payload.length) { index++; continue }
          when (payload[index + 1]) {
            '!' -> {
              if (index + 2 < payload.length) {
                val size = payload[index + 2].code
                widthScale = ((size ushr 4) and 0x0f) + 1
                heightScale = (size and 0x0f) + 1
              }
              index = minOf(payload.length, index + 3)
            }
            'V' -> {
              if (text.isNotEmpty()) renderLine()
              val mode = payload.getOrNull(index + 2)
              val hasCutLength = mode == 'A' || mode == 'B'
              val end = minOf(payload.length, index + if (hasCutLength) 4 else 3)
              appendBytes(payload.substring(index, end).map { it.code.toByte() }.toByteArray())
              index = end
            }
            else -> index += 2
          }
        }
        '\u001c' -> index += if (payload.getOrNull(index + 1) == '&') 2 else 1
        '\n' -> { renderLine(); index++ }
        '\r' -> index++
        else -> {
          if (character.code >= 0x20 || character == '\t') text.append(character)
          index++
        }
      }
    }
    if (text.isNotEmpty()) renderLine()
    return output.toByteArray()
  }

  private fun profileToTarget(profile: Map<String, Any>): Map<String, Any> {
    val target = mutableMapOf<String, Any>()
    val connection = profile["connection"] as? String ?: throw IllegalArgumentException("缺少傳輸方式。")
    target["connection"] = connection
    (profile["mode"] as? String)?.let { target["mode"] = it }
    when (connection) {
      "network" -> {
        (profile["host"] as? String)?.let { target["host"] = it } ?: throw IllegalArgumentException("缺少印表機 IP。")
        (profile["port"] as? Number)?.let { target["port"] = it.toInt() }
      }
      "bluetooth-spp" -> (profile["bluetoothAddress"] as? String)?.let { target["address"] = it } ?: throw IllegalArgumentException("請先選擇已配對藍牙設備。")
      "usb" -> (profile["usbDeviceId"] as? String)?.let { target["deviceId"] = it } ?: throw IllegalArgumentException("請先選擇 USB 設備。")
      else -> throw IllegalArgumentException("不支援的傳輸方式：$connection")
    }
    return target
  }

  private fun sendToPrinter(target: Map<String, Any>, bytes: ByteArray): Int = when (target["connection"] as? String) {
    "network" -> sendTcp(target, bytes)
    "bluetooth-spp" -> sendBluetooth(target, bytes)
    "usb" -> sendUsb(target, bytes)
    else -> throw IllegalArgumentException("不支援的傳輸方式：${target["connection"]}")
  }

  private fun decodePrinterPayload(payloadBase64: String): ByteArray {
    if (payloadBase64.length > ((maxPayload + 2) / 3) * 4 + 8)
      throw IllegalArgumentException("列印資料超過 4 MiB 上限。")
    val bytes = try {
      Base64.decode(payloadBase64, Base64.DEFAULT)
    } catch (error: IllegalArgumentException) {
      throw IllegalArgumentException("列印資料不是有效 Base64。", error)
    }
    if (bytes.isEmpty() || bytes.size > maxPayload)
      throw IllegalArgumentException("列印資料不可為空且不得超過 4 MiB。")
    return bytes
  }

  private fun printerTargetKey(target: Map<String, Any>): String = when (target["connection"] as? String) {
    "network" -> {
      val host = target["host"] as? String ?: throw IllegalArgumentException("缺少印表機 IP。")
      val normalizedHost = host.trim().split(".").joinToString(".") { it.toIntOrNull()?.toString() ?: it.lowercase() }
      "network:$normalizedHost:${(target["port"] as? Number)?.toInt() ?: 9100}"
    }
    "bluetooth-spp" -> {
      val address = target["address"] as? String ?: throw IllegalArgumentException("請先選擇已配對藍牙設備。")
      "bluetooth:${address.trim().replace('-', ':').uppercase()}"
    }
    "usb" -> {
      val deviceId = target["deviceId"] as? String ?: throw IllegalArgumentException("請先選擇 USB 設備。")
      "usb:${deviceId.trim()}"
    }
    else -> throw IllegalArgumentException("不支援的傳輸方式：${target["connection"]}")
  }

  private suspend fun sendQueued(target: Map<String, Any>, bytes: ByteArray): Int {
    val key = printerTargetKey(target)
    val lock = endpointLocks.computeIfAbsent(key) { Mutex() }
    return lock.withLock {
      val remaining = (endpointNextSendAt[key] ?: 0L) - SystemClock.elapsedRealtime()
      if (remaining > 0) delay(remaining)
      try {
        sendToPrinter(target, bytes)
      } finally {
        // TCP/USB transports close in their own finally blocks; Bluetooth SPP remains connected for 30s status-query heartbeats until disconnect/module teardown.
        endpointNextSendAt[key] = SystemClock.elapsedRealtime() + endpointCooldownMs
      }
    }
  }

  @Suppress("DEPRECATION", "MissingPermission")
  private fun resolvePairedBluetooth(promise: Promise) {
    ioScope.launch {
      try {
        val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IllegalStateException("此 Android 裝置沒有 Bluetooth Adapter。")
        val devices = adapter.bondedDevices.map { mapOf("id" to it.address, "address" to it.address, "name" to (it.name ?: "Bluetooth device")) }
        promise.resolve(mapOf("devices" to devices))
      } catch (e: SecurityException) { promise.reject("E_BT_PERMISSION", "藍牙權限不足；請允許附近裝置後重試。", e) }
    }
  }

  private fun sendTcp(target: Map<String, Any>, bytes: ByteArray): Int {
    val host = target["host"] as? String ?: throw IllegalArgumentException("缺少印表機 IP。")
    if (!isPrivateAddress(host)) throw IllegalArgumentException("僅允許私有區網 IPv4 位址。")
    val port = (target["port"] as? Number)?.toInt() ?: 9100
    if (port !in 1..65535) throw IllegalArgumentException("TCP Port 必須介於 1–65535。")
    val socket = Socket()
    try {
      socket.connect(InetSocketAddress(host, port), 3000)
      socket.soTimeout = 3000
      val output = socket.getOutputStream()
      output.write(bytes)
      output.flush()
      Thread.sleep(400)
      return bytes.size
    } finally { try { socket.close() } catch (_: Exception) {} }
  }

  @Suppress("MissingPermission")
  private fun sendBluetooth(target: Map<String, Any>, bytes: ByteArray): Int {
    val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
    if (Build.VERSION.SDK_INT >= 31 && (context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED || context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_SCAN) != android.content.pm.PackageManager.PERMISSION_GRANTED)) throw SecurityException("缺少 Bluetooth Connect／Scan 權限，請重新掃描已配對裝置並允許附近裝置權限。")
    val address = target["address"] as? String ?: throw IllegalArgumentException("請先選擇已配對藍牙設備。")
    val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IllegalStateException("此 Android 裝置沒有 Bluetooth Adapter。")
    val device = adapter.getRemoteDevice(address)
    val key = address.trim().replace('-', ':').uppercase()
    val lock = bluetoothSessionLocks.computeIfAbsent(key) { Any() }
    synchronized(lock) {
      var socket = bluetoothSockets[key]?.takeIf { it.isConnected }
      if (socket == null) {
        bluetoothSockets.remove(key)?.let { try { it.close() } catch (_: Exception) {} }
        socket = connectBluetoothWithFallback(adapter, device)
        bluetoothSockets[key] = socket
      }
      try {
        writeBluetoothChunks(socket, bytes)
        socket.outputStream.flush()
        Thread.sleep(400)
        bluetoothHeartbeatJobs.remove(key)?.cancel()
        bluetoothSockets.remove(key, socket)
        try { socket.close() } catch (_: Exception) {}
        return bytes.size
      } catch (e: Exception) {
        if (bluetoothSockets.remove(key, socket)) try { socket.close() } catch (_: Exception) {}
        bluetoothHeartbeatJobs.remove(key)?.cancel()
        throw IOException("Bluetooth SPP 傳輸失敗；此筆工作不會自動重送，避免部分寫入後整筆重送造成重複列印。", e)
      }
    }
  }

  @Suppress("MissingPermission", "DEPRECATION")
  private fun connectBluetoothWithFallback(adapter: BluetoothAdapter, device: BluetoothDevice): BluetoothSocket {
    adapter.cancelDiscovery()
    var connected: BluetoothSocket? = null
    var candidate: BluetoothSocket? = null
    bluetoothPolicy.connectWithFallback(
      connect = { strategy ->
        candidate = when (strategy) {
          BluetoothReliabilityPolicy.ConnectStrategy.SECURE -> device.createRfcommSocketToServiceRecord(sppUuid)
          BluetoothReliabilityPolicy.ConnectStrategy.INSECURE -> device.createInsecureRfcommSocketToServiceRecord(sppUuid)
          BluetoothReliabilityPolicy.ConnectStrategy.REFLECTION -> BluetoothDevice::class.java
            .getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
            .invoke(device, 1) as BluetoothSocket
        }
        candidate!!.connect()
        connected = candidate
      },
      onAttemptFailure = { _, _ ->
        try { candidate?.close() } catch (_: Exception) {}
        candidate = null
      },
      pause = { milliseconds -> Thread.sleep(milliseconds) },
    )
    return connected ?: throw IOException("Bluetooth SPP 連線策略未回傳有效 socket。")
  }

  private fun writeBluetoothChunks(socket: BluetoothSocket, bytes: ByteArray) {
    bluetoothPolicy.writeInChunks(
      payload = bytes,
      write = { payload, offset, count -> socket.outputStream.write(payload, offset, count) },
      flush = { socket.outputStream.flush() },
      pause = { milliseconds -> Thread.sleep(milliseconds) },
    )
  }

  private fun startBluetoothHeartbeat(key: String, socket: BluetoothSocket) {
    if (bluetoothHeartbeatJobs[key]?.isActive == true) return
    bluetoothHeartbeatJobs[key] = ioScope.launch {
      try {
        bluetoothPolicy.runHeartbeats(
          shouldContinue = { bluetoothSockets[key] === socket },
          wait = { milliseconds -> delay(milliseconds) },
          sendQuery = { query ->
            val lock = bluetoothSessionLocks.computeIfAbsent(key) { Any() }
            synchronized(lock) {
              if (!socket.isConnected) throw IOException("Bluetooth socket 已關閉。")
              // DLE EOT 1 is an ESC/POS real-time status query. It contains no printable text.
              socket.outputStream.write(query)
              socket.outputStream.flush()
            }
          },
        )
      } catch (_: Exception) {
        if (bluetoothSockets.remove(key, socket)) try { socket.close() } catch (_: Exception) {}
        bluetoothHeartbeatJobs.remove(key)
      }
    }
  }

  private fun sendUsb(target: Map<String, Any>, bytes: ByteArray): Int {
    val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
    val manager = context.getSystemService(Context.USB_SERVICE) as UsbManager
    val id = target["deviceId"] as? String ?: throw IllegalArgumentException("請先選擇 USB 設備。")
    val device = manager.deviceList[id] ?: throw IllegalStateException("USB 設備已拔除。")
    if (!manager.hasPermission(device)) throw SecurityException("尚未取得 USB 權限，請先選擇設備並允許 USB 存取。")
    for (i in 0 until device.interfaceCount) {
      val intf = device.getInterface(i)
      val out = (0 until intf.endpointCount).map { intf.getEndpoint(it) }.firstOrNull { it.direction == UsbConstants.USB_DIR_OUT && it.type == UsbConstants.USB_ENDPOINT_XFER_BULK } ?: continue
      val connection = manager.openDevice(device) ?: throw IOException("無法開啟 USB 設備。")
      try {
        if (!connection.claimInterface(intf, true)) throw IOException("無法取得 USB Bulk OUT 介面。")
        var offset = 0
        while (offset < bytes.size) {
          val count = minOf(1024, bytes.size - offset)
          val chunk = bytes.copyOfRange(offset, offset + count)
          val sent = connection.bulkTransfer(out, chunk, chunk.size, 5000)
          if (sent <= 0) throw IOException("USB Bulk OUT 傳輸失敗（$sent）。")
          offset += sent
        }
        // bulkTransfer is synchronous; allow the printer to consume feed/cut commands before releasing USB.
        Thread.sleep(400)
        return bytes.size
      } finally { try { connection.releaseInterface(intf) } catch (_: Exception) {}; connection.close() }
    }
    throw IOException("USB 裝置沒有可用的 Bulk OUT 端點。")
  }

  private fun isPrivateAddress(host: String): Boolean {
    val p = host.split(".")
    if (p.size != 4 || p.any { (it.toIntOrNull() ?: -1) !in 0..255 }) return false
    val n = p.map { it.toInt() }
    return n[0] == 10 || (n[0] == 172 && n[1] in 16..31) || (n[0] == 192 && n[1] == 168)
  }
}
