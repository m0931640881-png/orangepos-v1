package com.orangepos.usbprinter

import android.content.Context
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import net.posprinter.IConnectListener
import net.posprinter.IDeviceConnection
import net.posprinter.POSConnect
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

private data class XprinterConnectionSpec(val deviceType: Int, val info: String)

private object XprinterSdkRuntime {
  @Volatile private var initialized = false

  @Synchronized
  fun initialize(context: Context) {
    if (initialized) return
    POSConnect.init(context.applicationContext)
    initialized = true
  }
}

class OrangePosXprinterSdkModule : Module() {
  private val sdkExecutor = Executors.newSingleThreadExecutor { task ->
    Thread(task, "orangepos-xprinter-sdk").apply { isDaemon = true }
  }

  override fun definition() = ModuleDefinition {
    Name("OrangePosXprinterSdk")

    AsyncFunction("sendRaw") {
        connectionType: String,
        address: String,
        port: Int,
        baudRate: String,
        base64Data: String,
        promise: Promise,
      ->
      val spec = try {
        createConnectionSpec(connectionType, address, port, baudRate)
      } catch (error: Exception) {
        promise.reject("E_XPRINTER_SDK_CONFIG", error.message ?: "Invalid Xprinter connection settings", error)
        return@AsyncFunction
      }
      val data = try {
        Base64.decode(base64Data, Base64.DEFAULT).also {
          if (it.isEmpty()) throw IllegalArgumentException("Print data is empty")
        }
      } catch (error: Exception) {
        promise.reject("E_XPRINTER_SDK_DATA", "Invalid or empty Base64 print data", error)
        return@AsyncFunction
      }
      val applicationContext = appContext.reactContext?.applicationContext
      if (applicationContext == null) {
        promise.reject("E_XPRINTER_SDK_CONTEXT", "Android application context is unavailable", null)
        return@AsyncFunction
      }

      try {
        sdkExecutor.execute {
          var connection: IDeviceConnection? = null
          try {
            XprinterSdkRuntime.initialize(applicationContext)
            connection = POSConnect.createDevice(spec.deviceType)
            val callbackError = AtomicReference("")
            val connected = connection.connectSync(spec.info, IConnectListener { code, _, message ->
              if (code == POSConnect.CONNECT_FAIL ||
                code == POSConnect.CONNECT_INTERRUPT ||
                code == POSConnect.SEND_FAIL
              ) {
                callbackError.set(message?.takeIf { it.isNotBlank() } ?: "Xprinter SDK connection or send callback failed")
              }
            })
            if (!connected) {
              val detail = callbackError.get().ifBlank { "SDK could not connect; check printer power, pairing, USB permission, IP and port." }
              throw IOException(detail)
            }

            val written = connection.sendSync(data)
            if (written != data.size) {
              val callbackDetail = callbackError.get().takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
              throw IOException("Xprinter SDK sent $written/${data.size} bytes$callbackDetail")
            }
            promise.resolve(written)
          } catch (error: Exception) {
            val message = if (error is SecurityException) {
              "Android has not granted USB or Bluetooth access to this printer. Reconnect/select it and allow access."
            } else {
              error.message ?: "Xprinter SDK connection or data transfer failed"
            }
            promise.reject("E_XPRINTER_SDK_TRANSPORT", message, error)
          } finally {
            try {
              connection?.closeSync()
            } catch (_: Exception) {
              // Keep the connect/send result; close errors do not prove that printing failed.
            }
          }
        }
      } catch (error: Exception) {
        promise.reject("E_XPRINTER_SDK_QUEUE", error.message ?: "Xprinter SDK worker is unavailable", error)
      }
    }

    OnDestroy {
      sdkExecutor.shutdownNow()
    }
  }

  private fun createConnectionSpec(
    connectionType: String,
    address: String,
    port: Int,
    baudRate: String,
  ): XprinterConnectionSpec {
    val trimmedAddress = address.trim()
    return when (connectionType) {
      "usb" -> {
        require(trimmedAddress.isNotEmpty()) { "USB device path or VID,PID is required" }
        XprinterConnectionSpec(POSConnect.DEVICE_TYPE_USB, trimmedAddress)
      }
      "network" -> {
        require(trimmedAddress.isNotEmpty()) { "Printer IP address is required" }
        require(port in 1..65535) { "Network port must be between 1 and 65535" }
        XprinterConnectionSpec(POSConnect.DEVICE_TYPE_ETHERNET, "$trimmedAddress,$port")
      }
      "bluetooth" -> {
        require(trimmedAddress.isNotEmpty()) { "Bluetooth Classic MAC address is required" }
        XprinterConnectionSpec(POSConnect.DEVICE_TYPE_BLUETOOTH, trimmedAddress)
      }
      "serial" -> {
        require(trimmedAddress.isNotEmpty()) { "Serial device path is required" }
        require(baudRate.matches(Regex("\\d{1,9}")) && baudRate.toLongOrNull()?.let { it > 0 } == true) {
          "Serial baud rate must be a positive integer"
        }
        XprinterConnectionSpec(POSConnect.DEVICE_TYPE_SERIAL, "$trimmedAddress,$baudRate")
      }
      else -> throw IllegalArgumentException("Unsupported Xprinter SDK connection type: $connectionType")
    }
  }
}
