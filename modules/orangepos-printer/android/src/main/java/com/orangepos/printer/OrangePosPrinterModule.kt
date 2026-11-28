package com.orangepos.printer

import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothSocket
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.LocationManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.charset.Charset
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

private const val USB_PERMISSION_ACTION = "com.orangepos.printer.USB_PERMISSION"
private const val USB_BULK_CHUNK_SIZE = 16 * 1024
private const val USB_TIMEOUT_MS = 5_000
private const val BLUETOOTH_OPERATION_TIMEOUT_MS = 15_000L
private const val MAX_PAYLOAD_BYTES = 4 * 1024 * 1024
private const val SPP_UUID = "00001101-0000-1000-8000-00805F9B34FB"

class OrangePosPrinterModule : Module() {
  private val io = Executors.newCachedThreadPool()
  private val mainHandler = Handler(Looper.getMainLooper())
  private val requestCodes = AtomicInteger(1)
  @Volatile private var activeScanReceiver: BroadcastReceiver? = null

  private val context: Context
    get() = appContext.reactContext?.applicationContext
      ?: throw IllegalStateException("React context is not available")

  private val usbManager: UsbManager
    get() = context.getSystemService(Context.USB_SERVICE) as? UsbManager
      ?: throw IllegalStateException("Android USB Host service is not available")

  override fun definition() = ModuleDefinition {
    Name("OrangePosPrinter")

    Function("getCapabilities") {
      mapOf(
        "platform" to "android",
        "transports" to listOf("usb", "bluetooth-spp", "network"),
        "encodings" to listOf("UTF-8", "Big5", "GB18030"),
      )
    }

    Function("listUsbDevices") {
      usbManager.deviceList.values.map { device -> usbDeviceMap(device) }
    }

    AsyncFunction("listBluetoothPairedDevices") { promise: Promise ->
      try {
        promise.resolve(pairedBluetoothDevices())
      } catch (error: Exception) {
        reject(promise, "E_BLUETOOTH_PERMISSION", error)
      }
    }

    AsyncFunction("scanBluetooth") { durationMs: Int, promise: Promise ->
      try {
        startBluetoothScan(durationMs, promise)
      } catch (error: Exception) {
        reject(promise, "E_BLUETOOTH_SCAN", error)
      }
    }

    AsyncFunction("printUsb") { deviceName: String, payloadBase64: String, promise: Promise ->
      io.execute {
        try {
          val payload = decodePayload(payloadBase64)
          val device = usbManager.deviceList.values.firstOrNull { it.deviceName == deviceName }
            ?: throw IOException("找不到指定 USB 裝置；請重新掃描並選擇印表機。")
          val sent = sendUsb(device, payload)
          promise.resolve(sendResult("usb", sent))
        } catch (error: Exception) {
          reject(promise, "E_USB_PRINT", error)
        }
      }
    }

    AsyncFunction("printBluetooth") { address: String, payloadBase64: String, promise: Promise ->
      io.execute {
        try {
          val payload = decodePayload(payloadBase64)
          val sent = sendBluetooth(address, payload)
          promise.resolve(sendResult("bluetooth-spp", sent))
        } catch (error: Exception) {
          reject(promise, "E_BLUETOOTH_PRINT", error)
        }
      }
    }

    AsyncFunction("testNetwork") { host: String, port: Int, timeoutMs: Int, promise: Promise ->
      io.execute {
        try {
          validateNetworkAddress(host, port, timeoutMs)
          Socket().use { socket ->
            socket.connect(InetSocketAddress(host, port), timeoutMs.coerceIn(500, 15_000))
          }
          promise.resolve(mapOf("reachable" to true, "message" to "TCP 連線成功；這只代表端口可連線，不代表印表機已出紙。"))
        } catch (error: Exception) {
          reject(promise, "E_NETWORK_TEST", error)
        }
      }
    }

    AsyncFunction("printNetwork") { host: String, port: Int, payloadBase64: String, timeoutMs: Int, promise: Promise ->
      io.execute {
        try {
          validateNetworkAddress(host, port, timeoutMs)
          val payload = decodePayload(payloadBase64)
          val socket = Socket()
          val operationTimeout = timeoutMs.coerceIn(500, 15_000).toLong()
          val timeout = Runnable { try { socket.close() } catch (_: IOException) { } }
          mainHandler.postDelayed(timeout, operationTimeout)
          try {
            socket.use {
              it.tcpNoDelay = true
              it.connect(InetSocketAddress(host, port), operationTimeout.toInt())
              it.soTimeout = operationTimeout.toInt()
              it.getOutputStream().use { output ->
                output.write(payload)
                output.flush()
              }
            }
          } finally {
            mainHandler.removeCallbacks(timeout)
          }
          promise.resolve(sendResult("network", payload.size))
        } catch (error: Exception) {
          reject(promise, "E_NETWORK_PRINT", error)
        }
      }
    }

    AsyncFunction("encodeText") { text: String, encoding: String, promise: Promise ->
      try {
        if (text.length > 100_000) throw IllegalArgumentException("文字內容超過 100,000 字元限制。")
        val charsetName = when (encoding.uppercase().replace("-", "")) {
          "UTF8" -> "UTF-8"
          "BIG5", "CP950" -> "Big5"
          "GB18030" -> "GB18030"
          else -> throw IllegalArgumentException("不支援的字元編碼：$encoding")
        }
        val bytes = Charset.forName(charsetName).newEncoder().encode(java.nio.CharBuffer.wrap(text))
        val result = ByteArray(bytes.remaining())
        bytes.get(result)
        promise.resolve(Base64.encodeToString(result, Base64.NO_WRAP))
      } catch (error: Exception) {
        reject(promise, "E_TEXT_ENCODING", error)
      }
    }

    OnDestroy {
      stopBluetoothScan()
      io.shutdownNow()
    }
  }

  private fun usbDeviceMap(device: UsbDevice): Map<String, Any?> = mapOf(
    "deviceName" to device.deviceName,
    "manufacturerName" to if (Build.VERSION.SDK_INT >= 21) device.manufacturerName else null,
    "productName" to if (Build.VERSION.SDK_INT >= 21) device.productName else null,
    "vendorId" to device.vendorId,
    "productId" to device.productId,
    "interfaceCount" to device.interfaceCount,
  )

  private fun pairedBluetoothDevices(): List<Map<String, Any>> {
    requireBluetoothPermission(connect = true, scan = false)
    val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IOException("此 Android 裝置沒有藍牙功能。")
    return adapter.bondedDevices.orEmpty().map { bluetoothDeviceMap(it, true) }
  }

  private fun bluetoothDeviceMap(device: BluetoothDevice, bonded: Boolean): Map<String, Any> {
    @Suppress("DEPRECATION")
    val deviceName = try { device.name ?: "未命名裝置" } catch (_: SecurityException) { "藍牙裝置" }
    return mapOf("name" to deviceName, "address" to device.address, "bonded" to bonded)
  }

  private fun startBluetoothScan(durationMs: Int, promise: Promise) {
    requireBluetoothPermission(connect = true, scan = true)
    val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IOException("此 Android 裝置沒有藍牙功能。")
    if (!adapter.isEnabled) throw IOException("請先開啟 Android 藍牙，再搜尋印表機。")
    requireLocationServicesForBluetoothDiscovery()
    stopBluetoothScan()
    val found = linkedMapOf<String, Map<String, Any>>()
    val bondedAddresses = adapter.bondedDevices.orEmpty().map { it.address }.toSet()
    adapter.bondedDevices.orEmpty().forEach { device ->
      found[device.address] = bluetoothDeviceMap(device, true)
    }
    val settled = AtomicBoolean(false)
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) {
          BluetoothDevice.ACTION_FOUND -> {
            val device = if (Build.VERSION.SDK_INT >= 33) {
              intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            } else {
              @Suppress("DEPRECATION")
              intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
            }
            if (device != null) {
              found[device.address] = bluetoothDeviceMap(device, bondedAddresses.contains(device.address))
            }
          }
          BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> finishScan(receiver = this, adapter = adapter, settled = settled, promise = promise, found = found)
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(BluetoothDevice.ACTION_FOUND)
      addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
    }
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
    else @Suppress("DEPRECATION") context.registerReceiver(receiver, filter)
    activeScanReceiver = receiver
    if (!adapter.startDiscovery()) {
      settled.set(true)
      try { context.unregisterReceiver(receiver) } catch (_: Exception) { }
      if (activeScanReceiver === receiver) activeScanReceiver = null
      throw IOException("Android 未能啟動藍牙搜尋；請稍後再試。")
    }
    mainHandler.postDelayed({ finishScan(receiver, adapter, settled, promise, found) }, durationMs.coerceIn(3_000, 30_000).toLong())
  }

  private fun finishScan(
    receiver: BroadcastReceiver,
    adapter: BluetoothAdapter,
    settled: AtomicBoolean,
    promise: Promise,
    found: Map<String, Map<String, Any>>,
  ) {
    if (!settled.compareAndSet(false, true)) return
    try { adapter.cancelDiscovery() } catch (_: SecurityException) { }
    try { context.unregisterReceiver(receiver) } catch (_: IllegalArgumentException) { }
    if (activeScanReceiver === receiver) activeScanReceiver = null
    promise.resolve(found.values.toList())
  }

  private fun stopBluetoothScan() {
    val receiver = activeScanReceiver ?: return
    try {
      val adapter = BluetoothAdapter.getDefaultAdapter()
      if (adapter != null && hasBluetoothPermission("android.permission.BLUETOOTH_SCAN")) adapter.cancelDiscovery()
    } catch (_: Exception) { }
    try { context.unregisterReceiver(receiver) } catch (_: Exception) { }
    activeScanReceiver = null
  }

  private fun sendBluetooth(address: String, payload: ByteArray): Int {
    requireBluetoothPermission(connect = true, scan = false)
    if (!BluetoothAdapter.checkBluetoothAddress(address)) throw IllegalArgumentException("藍牙位址格式無效。")
    val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IOException("此 Android 裝置沒有藍牙功能。")
    if (!adapter.isEnabled) throw IOException("Android 藍牙目前關閉。")
    try { adapter.cancelDiscovery() } catch (_: SecurityException) { }
    val device = adapter.getRemoteDevice(address)
    val socket: BluetoothSocket = device.createRfcommSocketToServiceRecord(UUID.fromString(SPP_UUID))
    val timeout = Runnable { try { socket.close() } catch (_: IOException) { } }
    mainHandler.postDelayed(timeout, BLUETOOTH_OPERATION_TIMEOUT_MS)
    try {
      socket.connect()
      socket.outputStream.use { output ->
        output.write(payload)
        output.flush()
      }
      return payload.size
    } finally {
      mainHandler.removeCallbacks(timeout)
      try { socket.close() } catch (_: IOException) { }
    }
  }

  private fun sendUsb(device: UsbDevice, payload: ByteArray): Int {
    if (!usbManager.hasPermission(device)) requestUsbPermission(device)
    val connection = usbManager.openDevice(device) ?: throw IOException("無法開啟 USB 裝置；請確認授權、線材與 OTG/USB Host 支援。")
    try {
      val target = findBulkOutInterface(device)
      if (!connection.claimInterface(target.first, true)) throw IOException("無法取得 USB 印表機介面。")
      try {
        var offset = 0
        while (offset < payload.size) {
          val count = minOf(USB_BULK_CHUNK_SIZE, payload.size - offset)
          val sent = connection.bulkTransfer(target.second, payload, offset, count, USB_TIMEOUT_MS)
          if (sent <= 0) throw IOException("USB 傳輸中斷（已送出 $offset/${payload.size} bytes）。")
          offset += sent
        }
        return offset
      } finally {
        try { connection.releaseInterface(target.first) } catch (_: Exception) { }
      }
    } finally {
      connection.close()
    }
  }

  private fun findBulkOutInterface(device: UsbDevice): Pair<UsbInterface, android.hardware.usb.UsbEndpoint> {
    for (interfaceIndex in 0 until device.interfaceCount) {
      val usbInterface = device.getInterface(interfaceIndex)
      for (endpointIndex in 0 until usbInterface.endpointCount) {
        val endpoint = usbInterface.getEndpoint(endpointIndex)
        if (endpoint.type == UsbConstants.USB_ENDPOINT_XFER_BULK && endpoint.direction == UsbConstants.USB_DIR_OUT) {
          return usbInterface to endpoint
        }
      }
    }
    throw IOException("USB 裝置沒有可用的 Bulk OUT 端點；此型號可能需要廠商驅動或 SDK。")
  }

  private fun requestUsbPermission(device: UsbDevice) {
    val latch = CountDownLatch(1)
    val granted = AtomicBoolean(false)
    val action = "$USB_PERMISSION_ACTION.${context.packageName}.${requestCodes.incrementAndGet()}"
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action != action) return
        granted.set(intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false))
        latch.countDown()
      }
    }
    val filter = IntentFilter(action)
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
    else @Suppress("DEPRECATION") context.registerReceiver(receiver, filter)
    val intent = Intent(action).setPackage(context.packageName)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    val pendingIntent = PendingIntent.getBroadcast(context, requestCodes.get(), intent, flags)
    try {
      usbManager.requestPermission(device, pendingIntent)
      if (!latch.await(30, TimeUnit.SECONDS)) throw IOException("等待 USB 權限逾時；請重新插拔裝置後再試。")
      if (!granted.get()) throw IOException("使用者未授予此 USB 裝置權限。")
    } finally {
      try { context.unregisterReceiver(receiver) } catch (_: Exception) { }
      pendingIntent.cancel()
    }
  }

  private fun requireBluetoothPermission(connect: Boolean, scan: Boolean) {
    if (Build.VERSION.SDK_INT >= 31) {
      if (connect && !hasBluetoothPermission("android.permission.BLUETOOTH_CONNECT")) {
        throw SecurityException("缺少 BLUETOOTH_CONNECT 權限；請先由 App 申請附近裝置權限。")
      }
      if (scan && !hasBluetoothPermission("android.permission.BLUETOOTH_SCAN")) {
        throw SecurityException("缺少 BLUETOOTH_SCAN 權限；請先由 App 申請附近裝置權限。")
      }
    } else if (scan && !hasBluetoothPermission("android.permission.ACCESS_FINE_LOCATION")) {
      throw SecurityException("Android 12 以下搜尋藍牙需要位置權限。")
    }
  }

  private fun requireLocationServicesForBluetoothDiscovery() {
    if (Build.VERSION.SDK_INT >= 31) return
    val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
      ?: throw IOException("無法讀取 Android 定位服務狀態；請確認系統定位已開啟後重試。")
    val enabled = try {
      if (Build.VERSION.SDK_INT >= 28) {
        locationManager.isLocationEnabled
      } else {
        @Suppress("DEPRECATION")
        val gpsEnabled = locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)
        @Suppress("DEPRECATION")
        val networkEnabled = locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        gpsEnabled || networkEnabled
      }
    } catch (_: IllegalArgumentException) {
      false
    }
    if (!enabled) {
      throw IOException(
        "Android 12 以下搜尋傳統藍牙需開啟系統「位置／定位服務」及位置權限。" +
          "請在快速設定開啟定位後再搜尋；橘點 POS 不會讀取或保存位置。"
      )
    }
  }

  private fun hasBluetoothPermission(permission: String): Boolean =
    Build.VERSION.SDK_INT < 23 || context.checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED

  private fun validateNetworkAddress(host: String, port: Int, timeoutMs: Int) {
    val octets = host.split('.')
    if (octets.size != 4 || octets.any { !it.matches(Regex("0|[1-9][0-9]{0,2}")) }) {
      throw IllegalArgumentException("網路印表機請輸入區域網路的私有 IPv4 位址（10.x、172.16–31.x 或 192.168.x）。")
    }
    val address = octets.map { it.toIntOrNull() ?: -1 }
    if (address.any { it !in 0..255 }) throw IllegalArgumentException("IPv4 位址每段數值必須介於 0–255。")
    val privateAddress = address[0] == 10 ||
      (address[0] == 172 && address[1] in 16..31) ||
      (address[0] == 192 && address[1] == 168)
    if (!privateAddress) throw IllegalArgumentException("為保護 POS 裝置，網路打印只允許 RFC1918 區域網路 IPv4 位址。")
    if (port !in 1..65535) throw IllegalArgumentException("網路埠需介於 1 至 65535。")
    if (timeoutMs !in 100..30_000) throw IllegalArgumentException("連線逾時需介於 100 至 30,000 ms。")
  }

  private fun decodePayload(base64: String): ByteArray {
    if (base64.isBlank() || base64.length > MAX_PAYLOAD_BYTES * 2) throw IllegalArgumentException("列印資料為空或超過 4 MB 限制。")
    val bytes = try { Base64.decode(base64, Base64.DEFAULT) }
      catch (error: IllegalArgumentException) { throw IllegalArgumentException("列印資料不是有效的 Base64。", error) }
    if (bytes.isEmpty() || bytes.size > MAX_PAYLOAD_BYTES) throw IllegalArgumentException("列印資料為空或超過 4 MB 限制。")
    return bytes
  }

  private fun sendResult(transport: String, bytes: Int): Map<String, Any> = mapOf(
    "transport" to transport,
    "bytesWritten" to bytes,
    "message" to "已將資料交給 Android 傳輸層；裝置端未回報實際出紙狀態。",
  )

  private fun reject(promise: Promise, code: String, error: Exception) {
    promise.reject(code, error.message ?: "打印傳輸失敗。", error)
  }
}
