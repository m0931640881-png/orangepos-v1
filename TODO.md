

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
- [x] 本機備份格式提升至 v28，納入路由、版型設定與補印工作聯絡資料；保留舊版相容性，備份測試通過。
- [x] TypeScript 全專案檢查 `pnpm check` 通過。
- [ ] Android Gradle／Kotlin 編譯：專案有 `android/gradlew`，但沒有 Android SDK、`ANDROID_HOME`／`ANDROID_SDK_ROOT` 或 `android/local.properties`，因此無法進入原生 Kotlin 編譯；不可用 TypeScript 或 Expo autolinking 結果替代 Gradle 成功。
- [ ] 尚待 CK-710、Epson TM-m30、實際 Xprinter／佳博標籤機及 Android 平板確認 USB、Bluetooth Classic SPP、TCP/IP、繁體中文字型、紙張尺寸、逐張標籤、故障 Snackbar 與補印出紙；未完成實機驗收前不得宣稱硬體列印已通過。
- [x] 驗證狀態：`pnpm check` 通過；Vitest 全套 30 個測試檔通過、211 個測試通過、1 個既有測試跳過；Expo Android autolinking 可解析 `orangepos-printer` 模組。Android Gradle/Kotlin 編譯受缺少 Android SDK 阻塞，見上列說明。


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


## 電子發票結帳模式與 57mm Web 列印版面（2026-12-01）
- [x] 在既有收款視窗整合四種觸控可選模式：「一般列印（無載具）」、「手機條碼載具」、「愛心碼捐贈」、「開立統編」；模式選擇與文字輸入使用大型觸控熱區，並沿用既有付款與訂單保存流程。
- [x] 手機條碼欄即時驗證必須以 `/` 開頭且總長 8 碼，文字欄接受外接掃描槍直接輸入；愛心碼可從店家設定的常用碼清單選取或手動輸入；買方統編只接受 8 碼數字，驗證不通過時不得確認收款；一般列印及開立統編模式清楚顯示必須列印紙本證明聯。
- [x] 建立獨立 57mm 電子發票證明聯列印視圖，`@page` 紙寬為精確 57mm、邊距 0，列印區亦為 57mm；欄位包含營業人名稱、「電子發票證明聯」、民國年月期別、字軌發票號碼、開立時間、4 碼隨機碼、總計金額、賣方統編、有值才顯示買方統編、Code39 一維條碼、左右並排 QR Code 字串及明細資訊。設定頁上的假資料預覽明確標為非正式發票。
- [x] Web 列印元件只在非預覽模式、呼叫端要求自動列印且發票號碼非空時執行 `window.print()`，並提供手動列印；React Native 原生替代元件不呼叫 Web 專用 `window.print()`。目前只提供示意預覽，不宣稱已取得發票資料。
- [ ] 仍需完成真正的 ECPay／加值中心多租戶 API、簽章／加解密、開立／作廢／折讓／補印及正式環境驗證；收到服務商成功回應後再保存正式發票資料並呼叫列印元件。此工作不在本次 UI 範圍內。
- [x] 保留既有 Expo Router／React Native Mobile 專案與 Web 列印邊界；`pnpm check` 通過、Vitest 29 個測試檔通過（206 passed、1 skipped），Expo Web 與 Android JS bundle 匯出成功。
- [ ] Android 平板／RawBT 或其他 57mm 橋接列印實際出紙、紙張裁切及條碼／QR 掃描仍待實機驗收；Expo Android JS bundle 匯出不等同 Gradle APK 編譯或真實出紙驗證。


## 視覺化排版與參數可調列印系統（2026-12-02）
- [x] 櫃檯 ESC/POS 收據使用 58 mm／80 mm（32／48 欄）計算 CJK 寬度並對齊；置中店名、模式／桌號或牌號、電話與時間、品項數量／小計、加料縮排、應收／總數、實收／找零及備註均由共用 formatter 產生。
- [x] 廚房／吧台 ESC/POS 製作單隱藏金額，顯示出單機名稱、單號、用餐資訊、電話、時間、品項數量、縮排客製內容及備註；共用 formatter 已涵蓋標準／倍高／倍高倍寬字級命令。
- [x] TSPL 標籤依 35×25 mm 預設（尺寸可調）分區輸出店名、牌號、品名、客製內容、單價、店家電話／地址及杯數序號；行尾 CRLF、原生 Big5 傳輸、安全清理內容，並依數量拆成獨立標籤。標籤牌號預設倍高，保留 2x2 選項以改善窄標籤上店名與牌號的版面空間。
- [x] 每台出單機編輯器分成「打印機設定」與「打印版模設定」兩區；第二區可折疊並預覽 ESC/POS／TSPL。預覽直接呼叫共用 formatter，再依相同 payload 的文字、字級及 TSPL 座標繪製；ESC/POS 標題／品項可選小字／中字／大字與粗體／細體，舊資料預設粗體以保持原版效果；TSPL 各區可調字級倍率。
- [x] 同一 formatter 已供即時預覽、測試列印、結帳多機列印與手動補印；原生層只接收共用 formatter payload 後編碼／傳送，已移除獨立 Kotlin 測試排版入口。USB Host、Bluetooth Classic SPP、TCP/IP 傳輸保持；通道寫入不等於實際出紙。
- [x] 本次版型修正：設定外層以 NativeWind／React Native 等效滿寬、最大寬、水平裁切及左右 padding；手機上的 ESC/POS 58／80 mm 預覽維持比例差，畫布使用約 220／300 px 上限，標題／品項依設定字級與粗細呈現，左邊距與上方進紙分別轉成畫布內距；TSPL 預覽以 1 mm = 8 dots、各倍率與 formatter 座標繪製，顯示紅色虛線安全邊界。IP／Port 列在窄螢幕可換行，X/Y 負值欄位可輸入；店名／電話／地址預覽讀取商家資料。
- [x] TSPL formatter 依字級高度配置標頭、品項、客製及底部兩行，右下序號與地址分欄避免碰撞；區塊高度不足時明確提示，且逐段檢查套用 X/Y 偏移後全部文字外框未超出紙張。新增紙寬、字級、margin/feed、offset×8、CRLF／逐張序號與高度限制回歸測試。
- [x] PrinterProfile 有安全預設與範圍正規化；JSON 本機備份 v28 保存版型及粗細參數；Excel 設定檔 v3 保存字級與粗細，並相容匯入 v1/v2；新增 formatter、參數正規化、備份 round-trip 與 Excel 相容測試。
- [x] 最新驗證結果：`pnpm check` 通過；`pnpm test` 全套 31 個測試檔通過、225 個測試通過、1 個既有測試跳過；formatter／profile／backup／types 聚焦套件共 69 個測試通過，涵蓋粗細字體輸出、Excel v1/v2 舊檔相容及本機備份；`CI=1 pnpm exec expo export --platform web` 成功，只有既有 `@noble/hashes/crypto.js` exports 與 web push listener 提示；`git diff --check` 無錯誤。此回合未重新執行 Android Gradle/Kotlin 編譯。
- [ ] 實際 Android 平板與實體 58／80 mm ESC/POS 及 TSPL 標籤機之 Big5 字形、定位、進紙／切紙、間距與實際出紙仍待實機驗收，不得以模擬預覽或傳輸成功替代。


## 手動／結帳後開錢箱（2026-12-02）
- [x] POS 工作台標頭提供「開錢箱」入口；呼叫現有原生 printer wrapper 的 `sendPrinterBytes`，向設定的櫃檯 ESC/POS 收據機傳送標準脈衝 `1B 70 00 19 FA`；成功／失敗寫入稽核事件，畫面顯示成功派送累計次數，並保留舊本機資料中的歷史累計值。
- [x] 收銀標頭牌號旁提供持續保存的「自動列印收據」開關；變更寫入稽核紀錄。關閉時只略過完整 ESC/POS 收據工作，不影響廚房單與 TSPL 標籤；舊 v1–v28 備份缺省時預設開啟，當前 JSON 備份為 v29。
- [x] 自動開箱僅在指定櫃檯機的 ESC/POS 完整收據工作回報成功派送後發送；派送失敗、未啟用收據列印及手動補印均不會自動開箱。傳輸層成功只表示資料已送出，不是硬體回報抽屜實際彈開。
- [x] 驗證結果：`pnpm check` 通過；`pnpm test` 全套 31 個測試檔通過、219 個測試通過、1 個既有測試跳過；`git diff --check` 無錯誤。
- [ ] 尚未在 Android 平板與實體櫃檯 ESC/POS 印表機／錢箱驗證手動開箱、收據成功後自動開箱，以及失敗提示與稽核記錄；需以實機驗收後才能確認硬體實際開啟。


## 同一實體出單機序列化派送（2026-12-02）
- [x] 原生批次派送依 TCP 正規化後的 IP＋Port、藍牙 MAC 或 USB 裝置 ID 分組；同組任務依本次批次原順序逐張送出，不同實體端點各自並行。單筆原生 `send` 也使用同一端點互斥鎖，避免與批次工作同時開連線。
- [x] 每次傳輸在 TCP／Bluetooth SPP／USB 傳輸函式完成清理並關閉連線後，記錄 600ms 冷卻時間；下一個同端點任務須等滿 600ms 才能建立連線。此為傳輸派送節流，不代表印表機回報已完成出紙。
- [x] 驗證：`pnpm check` 通過；`pnpm test` 全套 31 個測試檔通過、225 個測試通過、1 個既有測試跳過；`git diff --check` 通過。
- [ ] Android Gradle/Kotlin 編譯尚未完成：`./gradlew :app:compileDebugKotlin` 在 Kotlin 編譯前因 wrapper 為 Gradle 9.3.1、Android Gradle Plugin 要求至少 9.4.1 而失敗；環境亦未設定 `ANDROID_HOME`／`ANDROID_SDK_ROOT`。需修正建置環境後重跑原生編譯。
- [ ] 尚未在 Android 平板與共用端點的真實 TCP／Bluetooth／USB 印表機驗證雙單實際出紙、600ms 切刀／Port 釋放效果；不能宣稱 100% 出紙保證。


## Android 原生編譯環境（2026-12-02）
- [x] Gradle wrapper 更新為 9.4.1；Android 官方 Command-line Tools 安裝於 `/home/ubuntu/Android/Sdk`，並已建立 `android/local.properties`、設定 `ANDROID_HOME` 與 `ANDROID_SDK_ROOT`。安裝 Android SDK platform `android-37.0`、Build Tools `37.0.0`、NDK `27.1.12297006` 與 Platform Tools；下載 archive SHA-256 已依官方頁面核對。
- [x] 安裝 OpenJDK 17 JDK，設定 `JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64`，補齊 `javac`。
- [x] 為 AGP 9 相容性移除 app 層外部 `org.jetbrains.kotlin.android` 套用及根層 KGP classpath；為 Expo SDK 58 舊 `libraryVariants` API 暫設 `android.newDsl=false`。另在 Next Storage 未啟用時，於 AGP 9 Kotlin source set 排除 AsyncStorage 2.2.0 內可選的 `next/**` Room backend 原始碼，保留原本預設儲存 backend。
- [x] JDK 17 下執行 `./gradlew :app:compileDebugKotlin --console=plain` 成功（BUILD SUCCESSFUL）；日誌確認 `:orangepos-printer:compileDebugKotlin` 與 `:app:compileDebugKotlin` 均實際執行並通過。這是 Kotlin 編譯驗收，不等同 APK `assembleDebug` 或平板／印表機實機驗收。注意：repo `.gitignore` 忽略整個 `/android`，本次 Gradle wrapper／AGP 相容設定與 `local.properties` 僅存在目前工作環境；乾淨 EAS／Git checkout 若要重現，需將相容設定改由 Expo config plugin 產生或納入原生目錄追蹤。
- 官方依據：Gradle wrapper 9.4.1 更新說明 https://docs.gradle.org/9.4.1/release-notes.html；Android SDK command-line tools / sdkmanager https://developer.android.com/studio 與 https://developer.android.com/tools/sdkmanager；AGP 9 built-in Kotlin 與舊 DSL 相容 https://developer.android.com/build/migrate-to-built-in-kotlin。


## 多機列印錯峰、臨時代印與 TCP 健康檢查（2026-12-03）
- [x] 原生 `printBatch` 對每個不同 TCP IP＋Port 端點群組依首次出現順序套用 `delay(80L * index)`，延遲發生在建立 Socket 前；第 7 個不同端點最多等待 480ms。相同實體端點仍由原 Mutex 排隊與傳輸結束後 600ms 冷卻處理，組內第二張不再額外累加錯峰。
- [x] 每台 profile 新增可保存的 `temporaryDelegateToId`，管理頁列表可選同列印模式且啟用中的代印機，並可選「不轉派」復原。分單仍使用原站分類與版型，只把實體連線欄位換成目標設備；補印 job 快照保留轉派目標與原站名稱。ESC/POS 代印單最上方使用粗體倍高 `【代印：原站名稱】`；TSPL 使用標頭下方緊湊標記。
- [x] 管理頁新增「一鍵檢測全部出單機狀態」：同時對已啟用網路設備呼叫 Android 原生 TCP connect，2 秒 timeout、不寫入任何列印資料、關閉 socket；正常顯示綠燈「正常」及耗時，連線失敗顯示紅燈「斷線」及原因；未檢查／檢查中以中性／橘色區分，USB／Bluetooth 顯示 TCP 不適用。UI 文案明示 TCP 埠可連不代表印表機有紙或確實出紙。
- [x] 本機狀態、嚴格 POS 備份 schema 及印表機 Excel 設定檔 v4 已保存轉派欄位，仍可讀 v1／v2／v3 Excel 舊檔；新增分單、代印 formatter 與 Excel round-trip 測試。
- [x] 驗證：`pnpm check` 通過；全套 `pnpm test` 為 31 個測試檔通過、228 個測試通過、1 個既有測試跳過；JDK 17 執行 `./gradlew :app:compileDebugKotlin --console=plain` 成功（包含 `:orangepos-printer:compileDebugKotlin`）；`git diff --check` 通過。
- [x] 狀態燈呈現回歸測試涵蓋綠燈正常、紅燈斷線、檢查中、尚未檢查及 USB／藍牙不適用；本次 `pnpm check` 通過、全套 `pnpm test` 為 34 個測試檔通過、243 passed／1 個既有測試 skipped，`git diff --check` 通過。
- [ ] 尚未用真實七台網路印表機量測發送／出紙時序，也未在 Android 平板實測 2 秒連線檢查、斷線回報、臨時代印與 TSPL 版面；TCP 握手成功不表示有紙、機械可用或實際列印成功。開店檢查目前由管理頁按鈕手動啟動，沒有背景自動排程。


## Bluetooth Classic SPP 保活與可靠傳輸（2026-12-03）
- [x] ESC/POS Bluetooth SPP 列印成功後保留 socket，原生 IO coroutine 每 30 秒傳送 `10 04 01`（DLE EOT 1）即時狀態查詢，不包含可列印文字；模組銷毀時取消心跳並關閉 socket。TSPL 藍牙單據不送 ESC/POS 心跳，列印後關閉連線。
- [x] 新連線依序嘗試標準 RFCOMM、Insecure RFCOMM、反射 `createRfcommSocket(1)`，每輪三種方式皆失敗後最多重跑三輪，輪間等待 800ms；失效 socket 會關閉，失敗回傳明確訊息。若傳輸中途已部分寫入，不自動重送同一張，避免可能重複出單。
- [x] Bluetooth payload 以 256 bytes 分包，每包 flush 後等待 20ms，最後仍保留 300ms 傳輸收尾；同實體端點 Mutex 與 600ms 冷卻維持。
- [x] JDK 17 `./gradlew :app:compileDebugKotlin --console=plain` 通過；本回合 TypeScript 型別檢查通過、全套 31 個測試檔 228 通過／1 個既有跳過，`git diff --check` 通過。
- [ ] 尚未在 Xprinter／佳博等實際 Bluetooth Classic SPP 機型驗證 RFCOMM 安全回退、30 秒狀態查詢是否被設備接受且不出紙，以及 256-byte 分包對長單／中文字輸出的穩定度。心跳由應用原生模組 CoroutineScope 管理，Android 強制停止或回收整個 app process 時會中斷，未宣稱為系統級前景服務常駐。


## Bluetooth Classic SPP 單元測試與自動化驗收案例（2026-12-03）
- [x] 抽出 `BluetoothReliabilityPolicy` 並由 Android 模組實際共用，將 RFCOMM 方法順序、最多 3 輪／每輪失敗後 800ms、256-byte 分包／每包 flush 與 20ms pacing、30 秒心跳排程與 `10 04 01` payload 做成可注入策略；失敗 connector 候選由清理 hook 關閉。
- [x] 新增 9 個 Kotlin/JVM 測試：安全連線成功即停止、非安全連線成功即停止、三策略順序、失敗 socket 關閉／成功 socket 保留、全部失敗總計 9 次嘗試和兩次 800ms 間隔、600-byte 分包與 flush／20ms、部分寫入錯誤不自動重送、30 秒心跳精確 bytes、等待期間連線結束即停止心跳。執行方式：`cd android && ./gradlew :orangepos-printer:testDebugUnitTest --console=plain`。
- [x] 新增端到端測試矩陣 `modules/orangepos-printer/BLUETOOTH_TEST_PLAN.md`，包含已配對／未配對、fallback、長單繁中、30／60 秒心跳無可見出紙、模組 teardown、部分寫入斷線、TSPL 不送 ESC/POS 心跳及 Android 背景／process 回收情境，並區分 fake 可驗證與須實機驗收的項目。
- [x] 驗證：JUnit XML 顯示 9 tests、0 failures／errors／skipped；`pnpm check` 通過；`pnpm test` 為 31 個測試檔通過、228 passed、1 個既有測試 skipped；`./gradlew :orangepos-printer:testDebugUnitTest :app:compileDebugKotlin --console=plain` BUILD SUCCESSFUL；`git diff --check` 通過。
- [ ] Android 平板與實體 Bluetooth Classic SPP 印表機尚未執行 BT-E01 至 BT-E10 實機矩陣；尤其須確認特定機型接受 `10 04 01` 而不出紙、不干擾長單，以及 secure／insecure／reflection 實際相容性。JVM fake 成功不等同印表機硬體驗收；app process 被強制停止或系統回收時，CoroutineScope 心跳會中止。


## Android `printBatch` bridge 與 ESC/POS 字級行距修正（2026-12-03）
- [x] `printBatch` 不再將完整 `PrinterProfile` 與其可能含 `undefined` 的選用欄位交給 Expo Modules；改為只傳 ID、共用 formatter payload，以及 Kotlin `profileToTarget` 所需的原始連線模式與 TCP／SPP／USB 端點欄位。
- [x] 新增網路、Bluetooth Classic SPP 與 USB 橋接 payload 測試，確認原生輸入物件不含 undefined；ESC/POS 字級重設改到換行後執行，放大字級行先依實際高度進紙，後續列的 Y 位置隨之推移。新增行距命令順序回歸測試。
- [x] `pnpm check` 通過；Vitest 32 個測試檔通過、231 passed、1 個既有測試 skipped。Expo 設定解析為 version 1.0.10／Android versionCode 10，EAS `tablet-apk` profile 解析成功。
- [ ] 本次修正未執行 Android Gradle／Kotlin 編譯（改動限於 TypeScript 與 bridge payload）；本 Session 的 `ANDROID_HOME`／`ANDROID_SDK_ROOT` 未設定，雖存在根目錄 Gradle wrapper 與 SDK 目錄，仍不以此宣稱原生編譯通過。修正版仍需以 Dashboard 建置 APK 並在平板與實體印表機測試；單元測試不等同原生模組執行或真實出紙驗收。


## 照片版型與牌號輸出修正（2026-12-03）
- [x] ESC/POS 內用收據與廚房單保留桌號並加印牌號；外帶／電話單原有牌號輸出維持不變；標籤右上仍顯示牌號，使用牌號欄位，無牌號時回退至訂單號。
- [x] TSPL 標籤依實物照片排列：左上店名、右上牌號；商品名稱與客製內容置左、純數字中字單價置右；以 TSPL `BAR` 分段繪製上下虛線；底部電話與杯數序號同列，窄版改用「電話」短標籤以免完整電話號碼被截斷；版型預覽同步繪出相同分隔線。
- [x] 新增 formatter 回歸測試涵蓋內用收據／廚房單牌號、外帶既有牌號、TSPL 標籤牌號／純數字價格／虛線／電話完整性及每杯序號。
- [x] 驗證：`pnpm check` 通過；`pnpm test` 為 32 個測試檔通過、232 passed、1 個既有測試 skipped；`git diff --check` 通過；Expo config 為 version 1.0.11／Android versionCode 11。
- [ ] Android 平板及實體 ESC/POS／TSPL 印表機實際出紙、牌號可讀性、分隔線與標籤內容定位仍待實機驗收；自動化 formatter 測試不等同實際出紙驗收。


## 照片版型文字與金額修正（2026-12-03）
- [x] ESC/POS 收據品項小計、應收、實收與找零移除貨幣符號；品項金額欄與結算金額列以中字（ESC/POS 倍高）粗體輸出，品項名稱仍依原本字級設定。預覽解析同一行的不同 ESC/POS 字級，避免把商品名稱一併放大。
- [x] ESC/POS 收據／廚房單與 TSPL 標籤的客製內容只輸出選項名稱及份數，不再輸出任何客製群組名稱（包含甜度、冰量、辣度等）；標籤單價以純數字中字顯示。
- [x] ESC/POS 收據與廚房單只在訂單模式為「電話」時列印訂單電話；TSPL 標籤只在「電話」單顯示店家電話，其餘模式隱藏電話欄。
- [x] Formatter 回歸測試涵蓋收據金額與中字 ESC/POS 指令、各客製群組名稱略過、電話／非電話單條件，以及 TSPL 純數字中字價格與客製內容；專屬測試 14/14 通過，`pnpm check` 通過，`pnpm test` 全套 32 個測試檔通過、234 passed／1 個既有測試 skipped，`git diff --check` 通過。
- [ ] Android 平板及實體 58／80 mm ESC/POS 與 TSPL 標籤機實際出紙、字級／對齊／中文相容性仍待實機驗收；單元測試及版型預覽不等同硬體實際出紙。


## 出單機類型選擇（2026-12-03）
- [x] 出單機設定以「收據機／廚房機／標籤機」取代可見的「印表機模式」選項；清單亦顯示用途類型。
- [x] 收據機／廚房機分別自動設定 ESC/POS 與既有完整總單／分類列印開關；標籤機自動設定 TSPL，保留現有總單路由值。切換用途不清除分類綁定；原有紙寬、標籤尺寸及分類設定流程保留。
- [x] 不新增持久化欄位：舊設定依既有 `mode` 與 `printFullOrder` 推導用途，避免改動 SQLite、JSON 備份與 Excel 設定檔 schema；新增角色對應單元測試 4 項。
- [x] 驗證：`pnpm check` 通過；`pnpm test` 為 33 個測試檔通過、238 passed、1 個既有測試 skipped；`git diff --check` 通過。
- [ ] Android 平板與實體 ESC/POS／TSPL 印表機上的觸控選擇、舊設定顯示及實際出紙仍待實機驗收。


## ESC/POS Big5 收據／廚房單與雙聯沙盒預覽（2026-12-04）
- [x] 收據與廚房／吧台單由共用 ESC/POS formatter 產生 Big5 bytes；初始化 `ESC @` 後立即送出繁體中文模式 `1C 26`。80 mm 每行 48 格，依中文字／全形 2 格、半形 1 格計寬；倍寬字級將可用格數減半，品名超寬安全截斷且不切半中文字，右側數量與小計固定同列。
- [x] 收據置中粗體店名，列印用餐／牌號、來源、時間、滿版分隔線、數量與小計；口味先精簡空格與標點，超過限制保留完整項目並以 `...+N項` 收尾；結算使用 2x2 應收／總數與實收／找零，有整單備註才輸出；結尾走紙 3 行並切紙。
- [x] 廚房／吧台單置中印表機名稱與放大來源，輸出訂單資訊、時間、品名及數量，不含金額；客製內容移除價格後以 1x2 完整折行、每行縮排兩格；只在有整單備註時列印備註，結尾走紙 3 行並切紙。
- [x] 印表機管理頁加入收據／廚房雙聯沙盒預覽、來源／標題字級／品項字級控制及 Android `window.AndroidPrintBridge.printRawBytes(base64)` 原始 bytes 介面；預覽從 formatter 實際輸出的 Big5 `Uint8Array` 解碼呈現。四個超長客製測試值涵蓋收據單行精簡 `...+2項` 及廚房完整折行與縮排。
- [x] 印表機刪除時，以交易清除該設備的待補印工作並保留其他設備工作；銷售單據提供收據、廚房單及標籤三類補印，任務先保存佇列再派送。
- [x] 驗證：`pnpm check` 通過；完整 `pnpm test` 為 34 個測試檔通過、246 passed、1 個既有測試 skipped；`git diff --check` 通過。互動瀏覽器已進入「打印機管理」並檢視雙聯預覽及四口味測試資料。
- [ ] 尚未在 Android 平板與實體 58／80 mm 印表機驗證 Big5 字形、紙寬／字級／行距、切紙及實際出紙；瀏覽器沙盒預覽與自動化測試不能替代硬體驗收。
