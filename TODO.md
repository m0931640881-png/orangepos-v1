

## 工作台商品設置（2026-11-30）
- [x] 工作台新增「商品設置」入口，內含「客製化設置」、「廚房單設置」及「商品排列」三項功能；設定須保存於本機並在 POS 商品區即時生效。
- [x] 「客製化設置」先讓使用者選擇客製群組，再選商品分類，才載入該分類商品；商品逐項提供勾選，並可全選／取消全選目前分類商品。按保存後將所選客製群組套用到已勾選商品，未勾選商品解除此客製群組關聯；其他客製群組關聯須保留。
- [x] 「廚房單設置」先選商品分類，才載入該分類商品；商品逐項提供勾選，並可全選／取消全選目前分類商品；使用者可選擇一台或多台已設定的廚房機並保存，將機器新增指派至已勾選商品且保留其他機器關聯；未勾選商品及其指派不變，另提供清除所選商品全部廚房機指派的操作。尚無廚房機時須清楚提示先至打印機管理新增；此設定不冒稱已有實際列印／設備回覆。
- [x] 點選「商品排列」後顯示仿 POS 點餐區的排列畫面，商品卡片每列固定四個，與點餐區一致；商品分類可直接拖曳調整先後次序；先點選商品卡片，再按住並拖曳至商品格目標位置，放開後調整該分類內的商品次序；使用者按「保存」後在本機保存並套用至 POS 點餐區；返回或離開未保存的編排不得改變原排列。
- [x] 完成後以 TypeScript 檢查、相關單元測試及完整測試驗證資料保存和排序；未在 Android 平板實際點選操作時，不宣稱已完成實機介面驗收。

## 收銀牌號設定（2026-11-30）
- [x] 收銀視窗上方「牌號／用餐模式／牌號」顯示區放大約 30%；牌號膠囊以 16pt 字體與適度留白呈現，收銀標頭高度維持 64pt。
- [ ] 在 Android 手機／窄版平板實機確認放大後的牌號膠囊不擠壓標頭其他控制項。
- [x] 工作台新增「牌號設定」入口，可輸入 1–999999 的整數作為新牌號起始號；保存時驗證並持久保存，保存後內用、外帶、電話各自從此號開始並分別逐筆遞增，歷史訂單牌號維持不變。
- [x] 舊版本機資料缺少起始號或各模式下一號時，預設起始號為 1，並依既有同模式訂單數推算下一號，以維持原本行為；新增欄位須納入嚴格驗證的本機備份格式並可往返還原。

## 原生多機出單機模組重建（2026-12-01）
- [ ] 移除舊 RawBT/URI 傳輸、舊 ESC/POS／TSPL 列印組裝與佇列、舊模板與圖片列印、`expo-print`／Android `PrintManager` 依賴及舊打印機管理流程；不呼叫 GMS、Google API 或 Android 系統列印服務，POS 結帳儲存仍獨立運作。
- [ ] 新增本機多設備 CRUD 管理：可新增、編輯、刪除多台設備並存入本機 SQLite／POS 備份；欄位包含設備名稱與模式；ESC/POS 連續收據機可設定紙寬 58/80 mm；TSPL 間距貼紙機可設定寬度（預設 40 mm）、高度（預設 30 mm）及間距（預設 2 mm）。沿用既有使用者需求支援 USB Host、Bluetooth Classic SPP 與區網 TCP/IP 端點設定。
- [ ] 建立與 React Native UI 分離的本機 Expo Android 原生傳輸模組：連線方式為網口 TCP/IP（輸入 IP 與 Port，預設 9100）、藍牙（按鍵列出系統已配對 Bluetooth Classic SPP 設備，Android 12+ 自動檢查並請求 Bluetooth Connect／附近裝置權限）及 USB（按鍵掃描連接的 USB Host 設備並逐設備請求授權；Android 12+ USB 授權 PendingIntent 必須包含 `FLAG_MUTABLE`）；USB 使用 Bulk OUT，藍牙使用 RFCOMM SPP UUID，網路使用限制於私有區網的 raw TCP socket；設置 payload 上限、逾時及所有連線資源釋放，不呼叫 GMS 或 `PrintManager`。
- [ ] TypeScript wrapper 清楚回報 Expo Go、Web、iOS 或未安裝模組時不可用；管理設定與傳輸錯誤明確顯示，不把傳輸寫入成功等同印表機實際出紙。
- [ ] 每台出單機旁提供「測試列印」；ESC/POS 測試需送出 `ESC @`、`[出單機名稱] ESC/POS 測試成功\n\n\n\n\n` 的 Big5 bytes 及 `GS V A 3` 切紙；TSPL 測試需依 40×30 mm、GAP 2 mm、DIRECTION 1、CLS、指定 TST24.BF2 TEXT 與 PRINT 1,1 的 CRLF 指令組成 Big5 bytes；測試整個流程必須 try-catch，錯誤以 AlertDialog 顯示完整 `e.toString()`，不得靜默失敗。資料送出不可當成實際出紙保證。
- [ ] 驗證 TypeScript、原生模組 autolinking、Android Manifest 權限、單元測試與全套測試；若環境沒有 Android SDK，清楚記錄 Gradle 編譯阻塞點。硬體探索、權限、紙張輸出與機型相容性須待實機驗收，不得宣稱已驗證。


## 原生多機列印第二階段（2026-12-01）
- [x] 每台已啟用出單機可設定「列印完整結帳總單（含所有品項與金額）」；開啟時忽略分類篩選；未開啟時依指定餐點分類分單；零品項任務略過。分單純邏輯測試已涵蓋分類、完整總單優先、停用設備與空單。
- [x] 結帳完成先保存訂單及列印任務，再由原生批次 API 以獨立 IO coroutine 派送；每台設備隔離結果，不等待列印結果阻塞結帳。失敗任務保存本機，可從補印列表手動重試；成功任務移除。純邏輯成功／失敗／重試單元測試通過。
- [x] TSPL 商品行依數量逐張生成標籤，含 1/總數、2/總數等序號；傳輸成功只表示寫入通道，不能當作實際出紙確認。Kotlin 指令生成尚未由 Android Gradle 編譯或印表機驗證。
- [x] 本機備份格式提升至 v27，納入路由設定與補印任務資料；修正目前版本備份斷言並保留舊版本相容性測試。相關備份、路由、QR 備份測試通過。
- [ ] TypeScript 全專案檢查：`pnpm check` 目前被舊商品標籤模板引用阻塞：`ProductLabelTemplateEditor.tsx`、`lib/pos/printer-commands.ts` 仍匯入 types.ts 已不存在的 `ProductLabelTemplate`／`createDefaultProductLabelTemplate`。需先清理或修復這些舊模板程式碼後重跑。
- [ ] Android Gradle／Kotlin 編譯：目前環境無 `ANDROID_HOME`／`ANDROID_SDK_ROOT` 且專案無 `gradlew`，故尚未進入原生 Kotlin 編譯；不可用 TypeScript 或 Expo autolinking 結果替代 Gradle 成功。
- [ ] 尚待 CK-710、Epson TM-m30、實際 Xprinter／佳博標籤機及 Android 平板確認 USB、Bluetooth Classic SPP、TCP/IP、繁體中文字型、紙張尺寸、逐張標籤、故障 Snackbar 與補印出紙；未完成實機驗收前不得宣稱硬體列印已通過。
- [x] 驗證狀態：Vitest 全套 27 個測試檔通過、196 個測試通過、1 個既有測試跳過；Expo Android autolinking 可解析 `orangepos-printer` 模組。完整 TypeScript 與 Gradle 驗證仍未通過／未執行，見上列阻礙。


## 單據排版與分店出單機設定檔（2026-12-01）
- [x] ESC/POS 總單依店名、單號、訂單日期時間、桌號／用餐模式、明細數量／單價／小計與應收總額排版；58 mm 以 32 欄、80 mm 以 48 欄計算中英文顯示寬度並補空白對齊；資料會帶入商家店名，空白時顯示「橘點 POS」。
- [x] 分類分單的 ESC/POS 製作單使用 `GS ! 0x11` 倍高倍寬列印單號、桌號／牌號、品項數量及客製化群組與選項；隱藏所有金額，打印後還原字型模式。
- [x] TSPL 貼紙依品項數量逐張列印單號與序號、品名、客製備註及列印時間；單張標籤指令以 `PRINT 1,1` 結尾。原生 Kotlin 尚未由 Gradle 編譯且未在標籤機實際確認字型、版面或出紙。
- [x] 出單機管理右上方新增 Excel 匯出／匯入：工作簿保存設備名稱、啟用、總單開關、模式、連線方式、IP／Port、藍牙／USB 資料、紙寬、標籤尺寸與分類綁定；分類名稱亦寫入檔案，匯入時映射至分店本機分類 ID，缺少同名分類時拒絕套用；匯入會以明確確認取代目前設備設定。
- [x] Android 第一次匯出要求使用者指定本機 Download／Downloads 資料夾並保存該資料夾權限；Web 下載 XLSX；其他行動平台透過系統分享選擇儲存位置。匯入使用文件選擇器，只接受符合格式版本與欄位檢查的設定檔。
- [x] 新增 Excel 設定檔 round-trip、欄位驗證、版本拒絕與跨店分類對應測試；本階段新增的設定檔及分單測試通過。
- [ ] 全專案 `pnpm check` 仍受先前存在的標籤模板型別錯誤阻塞（`ProductLabelTemplateEditor.tsx` 與 `lib/pos/printer-commands.ts` 對 `types.ts` 中已不存在的匯出）；新增設定匯入／匯出相關程式未新增 TypeScript 錯誤。
- [ ] 尚待安裝 Android SDK 後 Gradle Kotlin 編譯，並在 58／80 mm ESC/POS 與 40×30 mm TSPL 設備實機驗證排版、Big5 字型相容、裁切、對齊和出紙。工作簿匯出至特定平板 Download Provider 亦待 Android 實機確認。

- [x] 本次更新後全套 Vitest：28 個測試檔通過、199 個測試通過、1 個既有測試跳過；Android 原生 autolinking 已解析出 `orangepos-printer`。`pnpm check` 仍由舊模板的 3 項既有 TS 匯出錯誤阻塞；ANDROID_HOME／ANDROID_SDK_ROOT 與專案 Gradle wrapper 均不存在，原生 Kotlin 尚未編譯。
