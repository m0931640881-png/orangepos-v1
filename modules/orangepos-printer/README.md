# OrangePOS Android 原生打印傳輸模組

本模組完全獨立於 POSPAL／銀豹 App。它以 Android SDK 實作 USB Host Bulk OUT、Bluetooth Classic SPP，以及 TCP/IP raw socket；不需要 Google Play services，也不包含銀豹反編譯來源。

## TypeScript 介面

從 `lib/pos/native-printer.ts` 呼叫 `nativePrinter`：

- `listUsbDevices()` 列出 Android USB Host 裝置；選定裝置後第一次傳送會請求 Android USB 權限。
- `listBluetoothPairedDevices()` 列出已配對的傳統藍牙裝置。
- `scanBluetooth()` 以 Android Bluetooth Classic discovery 搜尋裝置；呼叫前會申請依 Android 版本所需的權限。Android 12 以下還需開啟系統位置／定位服務（App 不讀取或保存位置）；結果會合併已配對裝置與附近發現的裝置。尚未配對的印表機需進入配對／可被發現狀態。
- `testNetwork(host, port = 9100)` 測試 RFC1918 私有 IPv4 的 TCP 端口是否能連線；這不會識別印表機。
- `printUsb(deviceName, bytes)`、`printBluetooth(address, bytes)`、`printNetwork(host, port, bytes)` 傳送呼叫端產生的原始 bytes。
- `encodeText(text, encoding)` 在 Android 使用 `UTF-8`、`Big5` 或 `GB18030` 字集轉碼，結果為 Base64。

`lib/pos/printer-commands.ts` 提供一般收據／廚房 ESC/POS bytes，以及 35×25／40×30 mm 的 TSPL 標籤命令。印表機字集代碼、中文字型、切紙器、標籤間隙、定位與指令方言依機型而異；呼叫端必須使用實際設備手冊確認相容設定。

## 重要限制

傳輸成功只表示 Android 傳輸層接受或送出了指定 bytes。USB bulk 傳送、Bluetooth SPP 和 raw TCP 9100 通常不會回報紙張是否實際出紙、缺紙或切刀狀態。TCP 端口可連線也不代表對端一定是印表機。UI 不可將這些結果顯示為「列印成功」或「實體已出紙」。

目前只支援 Android，不支援 iOS／Web。USB 裝置需提供可用的 Bulk OUT endpoint；部分複合裝置、廠商私有 USB 協定或需要官方驅動的設備不支援。藍牙僅支援 Bluetooth Classic SPP，不支援 BLE GATT printer。網路僅支援 RFC1918 私有 IPv4 的 raw TCP，不涵蓋 Epson ePOS、AirPrint、IPP 或 TLS。TSPL 命令支援度與內建中文字型依機型而異。

每次傳送上限 4 MB。必須在自訂 Android Development／APK 建置中加入本地 Expo 模組後，才可使用；Expo Go 不含此原生模組。提交上架或設備部署前，須以目標平板和每種實際印表機驗證權限、發現、連線、實體出紙與中文字碼。
