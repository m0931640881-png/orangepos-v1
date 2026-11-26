package com.orangepos.usbprinter

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

private const val USB_PRINTER_CLASS = 7
private const val USB_VENDOR_CLASS = 0xFF
private const val BULK_TRANSFER_CHUNK_SIZE = 16 * 1024
private const val BULK_TRANSFER_TIMEOUT_MS = 5_000

class OrangePosUsbPrinterModule : Module() {
  private data class PendingPermission(
    val context: Context,
    val receiver: BroadcastReceiver,
    val promise: Promise,
  )

  private val permissionLock = Any()
  private val pendingPermissions = mutableMapOf<String, PendingPermission>()
  private val requestCode = AtomicInteger(1)

  private val context: Context
    get() = appContext.reactContext?.applicationContext
      ?: throw IllegalStateException("React context is not available")

  private val usbManager: UsbManager
    get() = context.getSystemService(Context.USB_SERVICE) as? UsbManager
      ?: throw IllegalStateException("USB service is not available")

  override fun definition() = ModuleDefinition {
    Name("OrangePosUsbPrinter")

    AsyncFunction("getDevices") {
      listUsbDeviceCandidates()
    }

    AsyncFunction("requestPermission") { deviceName: String, promise: Promise ->
      requestUsbPermission(deviceName, promise)
    }

    AsyncFunction("writeRaw") {
        deviceName: String,
        interfaceId: Int,
        endpointAddress: Int,
        base64Data: String,
      ->
      writeRawBytes(deviceName, interfaceId, endpointAddress, base64Data)
    }

    OnDestroy {
      val pending = synchronized(permissionLock) {
        pendingPermissions.values.toList().also { pendingPermissions.clear() }
      }
      pending.forEach { request ->
        unregisterReceiverSafely(request.context, request.receiver)
        request.promise.reject(
          "E_MODULE_DESTROYED",
          "USB permission request was interrupted because the module was destroyed",
          null,
        )
      }
    }
  }

  private fun listUsbDeviceCandidates(): List<Map<String, Any?>> {
    val manager = usbManager
    return manager.deviceList.values.mapNotNull { device ->
      val interfaces = (0 until device.interfaceCount).map(device::getInterface)
      val bulkOutEndpoints = interfaces.flatMap { usbInterface ->
        (0 until usbInterface.endpointCount)
          .map(usbInterface::getEndpoint)
          .filter { endpoint ->
            endpoint.type == UsbConstants.USB_ENDPOINT_XFER_BULK &&
              endpoint.direction == UsbConstants.USB_DIR_OUT
          }
          .map { endpoint ->
            mapOf(
              "interfaceId" to usbInterface.id,
              "endpointAddress" to endpoint.address,
              "maxPacketSize" to endpoint.maxPacketSize,
            )
          }
      }

      val isPrinterClass = device.deviceClass == USB_PRINTER_CLASS ||
        interfaces.any { it.interfaceClass == USB_PRINTER_CLASS }
      val isVendorClass = device.deviceClass == USB_VENDOR_CLASS ||
        interfaces.any { it.interfaceClass == USB_VENDOR_CLASS }

      // USB descriptors alone cannot prove that a device is a printer. Keep
      // printer-class devices visible, and include vendor-class devices only
      // when they expose a Bulk OUT endpoint useful for raw printing.
      if (!isPrinterClass && !(isVendorClass && bulkOutEndpoints.isNotEmpty())) {
        return@mapNotNull null
      }

      val printerClass = when {
        device.deviceClass == USB_PRINTER_CLASS -> USB_PRINTER_CLASS
        interfaces.any { it.interfaceClass == USB_PRINTER_CLASS } -> USB_PRINTER_CLASS
        device.deviceClass == USB_VENDOR_CLASS -> USB_VENDOR_CLASS
        interfaces.any { it.interfaceClass == USB_VENDOR_CLASS } -> USB_VENDOR_CLASS
        else -> device.deviceClass
      }
      val serialNumber = if (manager.hasPermission(device)) {
        try {
          device.serialNumber
        } catch (_: SecurityException) {
          null
        } catch (_: UnsupportedOperationException) {
          null
        }
      } else {
        null
      }
      val manufacturerName = try {
        device.manufacturerName
      } catch (_: SecurityException) {
        null
      }
      val productName = try {
        device.productName
      } catch (_: SecurityException) {
        null
      }

      buildMap<String, Any?> {
        put("deviceName", device.deviceName)
        put("vendorId", device.vendorId)
        put("productId", device.productId)
        put("manufacturerName", manufacturerName)
        put("productName", productName)
        if (serialNumber != null) put("serialNumber", serialNumber)
        put("printerClass", printerClass)
        put("bulkOutEndpoints", bulkOutEndpoints)
      }
    }
  }

  private fun requestUsbPermission(deviceName: String, promise: Promise) {
    val manager = usbManager
    val device = manager.deviceList[deviceName]
    if (device == null) {
      promise.reject("E_USB_DEVICE_NOT_FOUND", "USB device '$deviceName' is not connected", null)
      return
    }
    if (manager.hasPermission(device)) {
      promise.resolve(true)
      return
    }

    val appContext = context
    val action = "${appContext.packageName}.ORANGEPOS_USB_PERMISSION.${UUID.randomUUID()}"
    val filter = IntentFilter(action)
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receivedContext: Context, intent: Intent) {
        if (intent.action != action) return
        val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
        completePermissionRequest(action, granted)
      }
    }
    val pending = PendingPermission(appContext, receiver, promise)

    synchronized(permissionLock) {
      pendingPermissions[action] = pending
    }

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        appContext.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        @Suppress("DEPRECATION")
        appContext.registerReceiver(receiver, filter)
      }

      val permissionIntent = Intent(action).setPackage(appContext.packageName)
      val pendingIntent = PendingIntent.getBroadcast(
        appContext,
        requestCode.getAndIncrement(),
        permissionIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      manager.requestPermission(device, pendingIntent)
    } catch (error: Exception) {
      val removed = synchronized(permissionLock) { pendingPermissions.remove(action) }
      if (removed != null) {
        unregisterReceiverSafely(removed.context, removed.receiver)
        promise.reject("E_USB_PERMISSION_REQUEST", error.message ?: "Could not request USB permission", error)
      }
    }
  }

  private fun completePermissionRequest(action: String, granted: Boolean) {
    val pending = synchronized(permissionLock) { pendingPermissions.remove(action) } ?: return
    unregisterReceiverSafely(pending.context, pending.receiver)
    pending.promise.resolve(granted)
  }

  private fun unregisterReceiverSafely(context: Context, receiver: BroadcastReceiver) {
    try {
      context.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
      // It may already have been unregistered while handling a racing result.
    }
  }

  private fun writeRawBytes(
    deviceName: String,
    interfaceId: Int,
    endpointAddress: Int,
    base64Data: String,
  ): Int {
    val manager = usbManager
    val device = manager.deviceList[deviceName]
      ?: throw IllegalArgumentException("USB device '$deviceName' is not connected")
    if (!manager.hasPermission(device)) {
      throw SecurityException("USB permission has not been granted for '$deviceName'")
    }

    val usbInterface: UsbInterface = (0 until device.interfaceCount)
      .map(device::getInterface)
      .firstOrNull { it.id == interfaceId }
      ?: throw IllegalArgumentException("USB interface $interfaceId does not exist on '$deviceName'")
    val endpoint: UsbEndpoint = (0 until usbInterface.endpointCount)
      .map(usbInterface::getEndpoint)
      .firstOrNull { it.address == endpointAddress }
      ?: throw IllegalArgumentException(
        "USB endpoint $endpointAddress does not exist on interface $interfaceId",
      )

    if (endpoint.type != UsbConstants.USB_ENDPOINT_XFER_BULK ||
      endpoint.direction != UsbConstants.USB_DIR_OUT
    ) {
      throw IllegalArgumentException("Selected USB endpoint is not a Bulk OUT endpoint")
    }

    val bytes = try {
      Base64.decode(base64Data, Base64.DEFAULT)
    } catch (error: IllegalArgumentException) {
      throw IllegalArgumentException("base64Data is not valid Base64", error)
    }

    val connection: UsbDeviceConnection = manager.openDevice(device)
      ?: throw IOException("Could not open USB device '$deviceName'")
    var claimed = false
    var written = 0
    try {
      if (!connection.claimInterface(usbInterface, true)) {
        throw IOException("Could not claim USB interface $interfaceId")
      }
      claimed = true

      var offset = 0
      while (offset < bytes.size) {
        val chunkEnd = minOf(offset + BULK_TRANSFER_CHUNK_SIZE, bytes.size)
        while (offset < chunkEnd) {
          val transferred = connection.bulkTransfer(
            endpoint,
            bytes,
            offset,
            chunkEnd - offset,
            BULK_TRANSFER_TIMEOUT_MS,
          )
          if (transferred <= 0) {
            throw IOException("USB bulk transfer failed after writing $written bytes")
          }
          offset += transferred
          written += transferred
        }
      }
    } finally {
      try {
        if (claimed && !connection.releaseInterface(usbInterface)) {
          throw IOException("Could not release USB interface $interfaceId")
        }
      } finally {
        connection.close()
      }
    }

    return written
  }
}
