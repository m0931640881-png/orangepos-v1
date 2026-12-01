package com.orangepos.printer

import android.app.PendingIntent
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
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.charset.Charset
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

class OrangePosPrinterModule : Module() {
  private val sppUuid = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val usbPermissionAction: String get() = "${appContext.reactContext?.packageName}.ORANGEPOS_USB_PERMISSION"
  private val maxPayload = 4 * 1024 * 1024
  private val big5 = Charset.forName("Big5")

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

    AsyncFunction("send") { target: Map<String, Any>, payloadBase64: String, promise: Promise ->
      if (payloadBase64.length > ((maxPayload + 2) / 3) * 4 + 8) { promise.reject("E_PAYLOAD_TOO_LARGE", "列印資料超過 4 MiB 上限。", null); return@AsyncFunction }
      val bytes = try { Base64.decode(payloadBase64, Base64.DEFAULT) } catch (e: Exception) { promise.reject("E_PAYLOAD_INVALID", "列印資料不是有效 Base64。", e); return@AsyncFunction }
      if (bytes.isEmpty() || bytes.size > maxPayload) { promise.reject("E_PAYLOAD_TOO_LARGE", "列印資料不可為空且不得超過 4 MiB。", null); return@AsyncFunction }
      ioScope.launch {
        try {
          val written = sendToPrinter(target, bytes)
          promise.resolve(mapOf("bytesWritten" to written, "message" to "資料已寫入傳輸通道；不代表印表機已實際出紙。"))
        } catch (e: Exception) { promise.reject("E_PRINT_TRANSPORT", e.message ?: "列印傳輸失敗。", e) }
      }
    }

    AsyncFunction("testPrint") { target: Map<String, Any>, mode: String, printerName: String, promise: Promise ->
      ioScope.launch {
        try {
          val payload = when (mode) {
            "escpos" -> byteArrayOf(0x1B, 0x40) + ("$printerName ESC/POS 測試成功\n\n\n\n\n").toByteArray(big5) + byteArrayOf(0x1D, 0x56, 0x41, 0x03)
            "tspl" -> "SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nTEXT 20,20,\"TST24.BF2\",0,1,1,\"TSPL 貼紙測試成功\"\r\nPRINT 1,1\r\n".toByteArray(big5)
            else -> throw IllegalArgumentException("不支援的測試列印模式：$mode")
          }
          val written = sendToPrinter(target, payload)
          promise.resolve(mapOf("bytesWritten" to written, "message" to "測試資料已寫入傳輸通道；請確認印表機是否實際出紙。"))
        } catch (e: Exception) { promise.reject("E_TEST_PRINT", e.toString(), e) }
      }
    }

    AsyncFunction("printBatch") { jobs: List<Map<String, Any>>, promise: Promise ->
      if (jobs.size > 100) { promise.reject("E_BATCH_TOO_LARGE", "單次最多派送 100 台出單機。", null); return@AsyncFunction }
      ioScope.launch {
        try {
          val results = coroutineScope {
            val channel = Channel<Map<String, Any>>(capacity = jobs.size.coerceAtLeast(1))
            jobs.forEachIndexed { index, job ->
              launch(Dispatchers.IO) {
                val id = job["id"] as? String ?: "unknown-$index"
                val result = try {
                  val bytes = buildOrderPayload(job)
                  if (bytes.isEmpty() || bytes.size > maxPayload) throw IllegalArgumentException("列印資料不可為空且不得超過 4 MiB。")
                  val profile = job["profile"] as? Map<String, Any> ?: throw IllegalArgumentException("列印任務缺少出單機設定。")
                  val written = sendToPrinter(profileToTarget(profile), bytes)
                  mapOf("index" to index, "id" to id, "success" to true, "bytesWritten" to written)
                } catch (e: Exception) {
                  mapOf("index" to index, "id" to id, "success" to false, "error" to e.toString())
                }
                channel.send(result)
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

    OnDestroy { ioScope.cancel() }
  }

  private fun profileToTarget(profile: Map<String, Any>): Map<String, Any> {
    val target = mutableMapOf<String, Any>()
    val connection = profile["connection"] as? String ?: throw IllegalArgumentException("缺少傳輸方式。")
    target["connection"] = connection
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

  private fun buildOrderPayload(job: Map<String, Any>): ByteArray {
    val profile = job["profile"] as? Map<String, Any> ?: throw IllegalArgumentException("列印任務缺少出單機設定。")
    val order = job["order"] as? Map<String, Any> ?: throw IllegalArgumentException("列印任務缺少訂單資料。")
    val lines = job["lines"] as? List<*> ?: throw IllegalArgumentException("列印任務缺少商品明細。")
    if (lines.isEmpty()) throw IllegalArgumentException("分單後沒有商品，已略過空白出單。")
    return when (profile["mode"] as? String) {
      "escpos" -> buildEscPosOrder(profile, order, lines, job["printFullOrder"] == true)
      "tspl" -> buildTsplOrder(profile, order, lines)
      else -> throw IllegalArgumentException("不支援的印表機模式。")
    }
  }

  private fun buildEscPosOrder(profile: Map<String, Any>, order: Map<String, Any>, rawLines: List<*>, fullOrder: Boolean): ByteArray {
    val paperWidth = (profile["paperWidth"] as? Number)?.toInt() ?: 80
    val columns = if (paperWidth == 58) 32 else 48
    val lines = rawLines.mapNotNull { it as? Map<*, *> }
    val output = ByteArrayOutputStream()
    output.write(byteArrayOf(0x1B, 0x40))
    val storeName = safeReceiptText(order["storeName"]?.toString()?.takeIf { it.isNotBlank() } ?: "橘點 POS")
    val number = safeReceiptText(order["number"]?.toString().orEmpty())
    val timestamp = formatReceiptTime(order["createdAt"]?.toString())
    val table = safeReceiptText(order["tableName"]?.toString()?.takeIf { it.isNotBlank() } ?: "")
    val pickup = safeReceiptText(order["pickupNumber"]?.toString()?.takeIf { it.isNotBlank() } ?: "")
    val service = safeReceiptText(order["mode"]?.toString().orEmpty())
    writeReceiptLine(output, centerReceipt(storeName, columns))
    if (fullOrder) {
      writeReceiptLine(output, alignReceipt("單號 $number", "", columns))
      writeReceiptLine(output, alignReceipt("$timestamp", "", columns))
      writeReceiptLine(output, alignReceipt(if (table.isNotBlank()) "$service 桌號 $table" else service + if (pickup.isNotBlank()) " $pickup" else "", "", columns))
      writeReceiptLine(output, "-".repeat(columns))
      writeReceiptLine(output, alignReceipt("品項", "數量/單價/小計", columns))
      lines.forEach { line ->
        val name = safeReceiptText(line["name"]?.toString().orEmpty())
        val quantity = (line["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1
        val choices = (line["choices"] as? List<*>)?.mapNotNull { it as? Map<*, *> }.orEmpty()
        val unit = ((line["unitPrice"] as? Number)?.toDouble() ?: 0.0) + choices.sumOf { c -> ((c["unitPrice"] as? Number)?.toDouble() ?: 0.0) * ((c["quantity"] as? Number)?.toDouble() ?: 1.0) }
        val subtotal = kotlin.math.round(unit * quantity).toLong()
        wrapReceipt(name, columns).forEach { writeReceiptLine(output, it) }
        val amounts = "$quantity x ${unit.toLong()} = $subtotal"
        writeReceiptLine(output, alignReceipt("", amounts, columns))
        choices.forEach { c ->
          val choiceName = safeReceiptText(c["optionName"]?.toString().orEmpty())
          val choiceQty = (c["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1
          writeReceiptLine(output, "  +$choiceName${if (choiceQty > 1) " x$choiceQty" else ""}")
        }
      }
      val note = safeReceiptText(order["note"]?.toString().orEmpty())
      if (note.isNotBlank()) { writeReceiptLine(output, "-".repeat(columns)); wrapReceipt("備註：$note", columns).forEach { writeReceiptLine(output, it) } }
      writeReceiptLine(output, "-".repeat(columns))
      writeReceiptLine(output, alignReceipt("總金額", money(order["totalAmount"]), columns))
      writeReceiptLine(output, alignReceipt("實收", money(order["received"]), columns))
      writeReceiptLine(output, alignReceipt("找零", money(order["change"]), columns))
    } else {
      // Kitchen/bar tickets are deliberately price-free and use the requested double-width/double-height mode.
      writeReceiptLine(output, alignReceipt("單號 $number", timestamp, columns))
      writeReceiptLine(output, alignReceipt(if (table.isNotBlank()) "$service 桌號 $table" else service + if (pickup.isNotBlank()) " $pickup" else "", "", columns))
      writeReceiptLine(output, "-".repeat(columns))
      lines.forEach { line ->
        val name = safeReceiptText(line["name"]?.toString().orEmpty())
        val quantity = (line["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1
        output.write(byteArrayOf(0x1D, 0x21, 0x11))
        wrapReceipt("${name} x$quantity", (columns / 2).coerceAtLeast(8)).forEach { writeReceiptLine(output, it) }
        (line["choices"] as? List<*>)?.mapNotNull { it as? Map<*, *> }?.forEach { c ->
          val groupName = safeReceiptText(c["groupName"]?.toString().orEmpty())
          val choiceName = safeReceiptText(c["optionName"]?.toString().orEmpty())
          val choiceQty = (c["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1
          val choiceText = "  ${if (groupName.isNotBlank()) "$groupName：" else ""}$choiceName${if (choiceQty > 1) " x$choiceQty" else ""}"
          wrapReceipt(choiceText, (columns / 2).coerceAtLeast(8)).forEach { writeReceiptLine(output, it) }
        }
        output.write(byteArrayOf(0x1D, 0x21, 0x00))
      }
      val note = safeReceiptText(order["note"]?.toString().orEmpty())
      if (note.isNotBlank()) { output.write(byteArrayOf(0x1D, 0x21, 0x11)); writeReceiptLine(output, "備註 $note"); output.write(byteArrayOf(0x1D, 0x21, 0x00)) }
    }
    output.write("\n\n\n".toByteArray(big5))
    output.write(byteArrayOf(0x1D, 0x56, 0x41, 0x03))
    return output.toByteArray()
  }

  private fun writeReceiptLine(output: ByteArrayOutputStream, value: String) { output.write(value.toByteArray(big5)); output.write(0x0A) }
  private fun receiptWidth(value: String): Int = value.sumOf { if (it.code <= 0x00FF) 1 else 2 }
  private fun centerReceipt(value: String, columns: Int): String {
    val text = fitReceipt(value, columns)
    return " ".repeat(((columns - receiptWidth(text)).coerceAtLeast(0)) / 2) + text
  }
  private fun alignReceipt(left: String, right: String, columns: Int): String {
    val l = fitReceipt(left, columns)
    val r = fitReceipt(right, columns)
    return l + " ".repeat((columns - receiptWidth(l) - receiptWidth(r)).coerceAtLeast(1)) + r
  }
  private fun fitReceipt(value: String, columns: Int): String {
    val out = StringBuilder(); var width = 0
    for (char in value) { val w = if (char.code <= 0x00FF) 1 else 2; if (width + w > columns) break; out.append(char); width += w }
    return out.toString()
  }
  private fun formatReceiptTime(value: String?): String = try {
    val parsed = java.time.Instant.parse(value)
    SimpleDateFormat("yyyy/MM/dd HH:mm", Locale.TAIWAN).format(Date.from(parsed))
  } catch (_: Exception) { SimpleDateFormat("yyyy/MM/dd HH:mm", Locale.TAIWAN).format(Date()) }

  private fun buildTsplOrder(profile: Map<String, Any>, order: Map<String, Any>, rawLines: List<*>): ByteArray {
    val width = (profile["labelWidthMm"] as? Number)?.toInt() ?: 40
    val height = (profile["labelHeightMm"] as? Number)?.toInt() ?: 30
    val gap = (profile["labelGapMm"] as? Number)?.toInt() ?: 2
    if (width !in 1..250 || height !in 1..500 || gap !in 0..50) throw IllegalArgumentException("TSPL 標籤尺寸或間距設定無效。")
    val lines = rawLines.mapNotNull { it as? Map<*, *> }
    val totalLabels = lines.sumOf { (it["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1 }
    if (totalLabels !in 1..500) throw IllegalArgumentException("單次 TSPL 列印最多 500 張標籤。")
    val orderNumber = safeTsplText(order["number"]?.toString().orEmpty()).take(22)
    val printTime = SimpleDateFormat("MM/dd HH:mm", Locale.TAIWAN).format(Date())
    val output = StringBuilder()
    lines.forEach { line ->
      val name = safeTsplText(line["name"]?.toString().orEmpty()).take(24)
      val quantity = (line["quantity"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1
      val choices = (line["choices"] as? List<*>)?.mapNotNull { it as? Map<*, *> }
        ?.map { safeTsplText((it["groupName"]?.toString()?.takeIf(String::isNotBlank)?.plus("：") ?: "") + it["optionName"]?.toString().orEmpty()) + if (((it["quantity"] as? Number)?.toInt() ?: 1) > 1) "×${it["quantity"]}" else "" }
        ?.joinToString("、")?.take(24).orEmpty()
      for (copy in 1..quantity) {
        output.append("SIZE ${width} mm,${height} mm\r\nGAP ${gap} mm,0 mm\r\nDIRECTION 1\r\nCLS\r\n")
        output.append("TEXT 12,10,\"TST24.BF2\",0,1,1,\"$orderNumber ${copy}/$quantity\"\r\n")
        output.append("TEXT 12,48,\"TST24.BF2\",0,1,1,\"$name\"\r\n")
        if (choices.isNotBlank()) output.append("TEXT 12,90,\"TST24.BF2\",0,1,1,\"${choices}\"\r\n")
        output.append("TEXT 12,136,\"TST24.BF2\",0,1,1,\"列印 $printTime\"\r\nPRINT 1,1\r\n")
      }
    }
    return output.toString().toByteArray(big5)
  }

  private fun safeReceiptText(value: String): String = value.replace(Regex("[\\r\\n\\t]+"), " ").take(500)
  private fun safeTsplText(value: String): String = value.replace(Regex("[\\r\\n\\t]+"), " ").replace('"', '\'').take(160)
  private fun money(value: Any?): String = "NT$ ${((value as? Number)?.toDouble() ?: 0.0).toLong()}"

  private fun wrapReceipt(value: String, maxColumns: Int): List<String> {
    val rows = mutableListOf<String>()
    var row = StringBuilder()
    var width = 0
    for (char in value) {
      val charWidth = if (char.code <= 0x00FF) 1 else 2
      if (row.isNotEmpty() && width + charWidth > maxColumns) { rows.add(row.toString()); row = StringBuilder(); width = 0 }
      row.append(char)
      width += charWidth
    }
    if (row.isNotEmpty()) rows.add(row.toString())
    return rows.ifEmpty { listOf("") }
  }

  private fun sendToPrinter(target: Map<String, Any>, bytes: ByteArray): Int = when (target["connection"] as? String) {
    "network" -> sendTcp(target, bytes)
    "bluetooth-spp" -> sendBluetooth(target, bytes)
    "usb" -> sendUsb(target, bytes)
    else -> throw IllegalArgumentException("不支援的傳輸方式：${target["connection"]}")
  }

  @Suppress("DEPRECATION")
  @Suppress("MissingPermission")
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
      Thread.sleep(300)
      return bytes.size
    } finally { try { socket.close() } catch (_: Exception) {} }
  }

  @Suppress("MissingPermission")
  private fun sendBluetooth(target: Map<String, Any>, bytes: ByteArray): Int {
    val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
    if (Build.VERSION.SDK_INT >= 31 && (context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED || context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_SCAN) != android.content.pm.PackageManager.PERMISSION_GRANTED)) throw SecurityException("缺少 Bluetooth Connect／Scan 權限，請重新掃描已配對裝置並允許附近裝置權限。")
    val address = target["address"] as? String ?: throw IllegalArgumentException("請先選擇已配對藍牙設備。")
    val device = BluetoothAdapter.getDefaultAdapter()?.getRemoteDevice(address) ?: throw IllegalStateException("找不到藍牙設備。")
    var socket: BluetoothSocket? = null
    try {
      BluetoothAdapter.getDefaultAdapter()?.cancelDiscovery()
      socket = device.createInsecureRfcommSocketToServiceRecord(sppUuid)
      socket.connect()
      val output = socket.outputStream
      output.write(bytes)
      output.flush()
      Thread.sleep(300)
      return bytes.size
    } finally { try { socket?.close() } catch (_: Exception) {} }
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
        Thread.sleep(300)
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
