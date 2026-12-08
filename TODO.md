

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
- [x] 已移除舊 RawBT/URI 傳輸與佇列、舊 ESC/POS／TSPL 組裝器、孤立標籤編輯器及 PNG 圖片測試／helper；`expo-print` 保留供現行 QR 標籤匯出使用。這項程式碼清理不代表已完成硬體實機驗證。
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
- [x] 舊標籤模板編輯器與 `printer-commands.ts` 已清理；本次 `npx tsc --noEmit` 通過。
- [ ] 尚待安裝 Android SDK 後 Gradle Kotlin 編譯，並在 58／80 mm ESC/POS 與 40×30 mm TSPL 設備實機驗證排版、Big5 字型相容、裁切、對齊和出紙。工作簿匯出至特定平板 Download Provider 亦待 Android 實機確認。

- [x] 歷史驗證紀錄：先前全套 Vitest 28 個測試檔通過、199 個測試通過、1 個既有測試跳過，Android 原生 autolinking 已解析 `orangepos-printer`；當時舊模板造成的 TypeScript 阻塞已由本次清理解除，並以 `npx tsc --noEmit` 通過複核。本次未執行 Android Gradle/Kotlin 編譯或硬體驗收。


## 電子發票結帳模式與 57mm Web 列印版面（2026-12-01）
- [x] 在既有收款視窗整合四種觸控可選模式：「一般列印（無載具）」、「手機條碼載具」、「愛心碼捐贈」、「開立統編」；模式選擇與文字輸入使用大型觸控熱區，並沿用既有付款與訂單保存流程。
- [x] 手機條碼欄即時驗證必須以 `/` 開頭且總長 8 碼，文字欄接受外接掃描槍直接輸入；愛心碼可從店家設定的常用碼清單選取或手動輸入；買方統編只接受 8 碼數字，驗證不通過時不得確認收款；一般列印及開立統編模式清楚顯示必須列印紙本證明聯。
- [x] 建立獨立 57mm 電子發票證明聯列印視圖，`@page` 紙寬為精確 57mm、邊距 0，列印區亦為 57mm；欄位包含營業人名稱、「電子發票證明聯」、民國年月期別、字軌發票號碼、開立時間、4 碼隨機碼、總計金額、賣方統編、有值才顯示買方統編、Code39 一維條碼、左右並排 QR Code 字串及明細資訊。設定頁上的假資料預覽明確標為非正式發票。
- [x] Web 列印元件只在非預覽模式、呼叫端要求自動列印且發票號碼非空時執行 `window.print()`，並提供手動列印；React Native 原生替代元件不呼叫 Web 專用 `window.print()`。目前只提供示意預覽，不宣稱已取得發票資料。
- [ ] 仍需完成真正的 ECPay／加值中心多租戶 API、簽章／加解密、開立／作廢／折讓／補印及正式環境驗證；收到服務商成功回應後再保存正式發票資料並呼叫列印元件。此工作不在本次 UI 範圍內。
- [x] 保留既有 Expo Router／React Native Mobile 專案與 Web 列印邊界；`pnpm check` 通過、Vitest 29 個測試檔通過（206 passed、1 skipped），Expo Web 與 Android JS bundle 匯出成功。
- [ ] Android 平板與目標 57mm 列印設備的實際出紙、紙張裁切及條碼／QR 掃描仍待實機驗收；Expo Android JS bundle 匯出不等同 Gradle APK 編譯或真實出紙驗證。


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


## ESC/POS Big5 收據／廚房單照片版型與雙聯沙盒預覽（2026-12-04）
- [x] 收據與廚房／吧台單由共用 ESC/POS formatter 產生 Big5 bytes；初始化 `ESC @` 後立即送出繁體中文模式 `1C 26`。80 mm 每行 48 格，依中文字／全形 2 格、半形 1 格計寬；倍寬字級將可用格數減半，品名超寬安全截斷且不切半中文字，右側數量與小計固定同列。
- [x] 收據依照片呈現置中粗體店名、用餐／桌號、來源、時間、滿版分隔線、數量／小計、應收／總數與實收／找零；超過兩項的客製只顯示前兩項及 `...+N項`，依可用寬度安全折行並保留完整中文字；有整單備註才輸出，結尾走紙 3 行並切紙。
- [x] 廚房／吧台單依照片呈現置中機名、放大來源、桌號／牌號及時間；品項採大字粗體、隱藏全部金額；客製移除金額、每列縮排兩格並顯示前兩項及 `...+N項`；只在有整單備註時列印備註，結尾走紙 3 行並切紙。
- [x] 印表機管理頁加入收據／廚房雙聯沙盒預覽、來源／標題字級／品項字級控制及 Android `window.AndroidPrintBridge.printRawBytes(base64)` 原始 bytes 介面；預覽直接解析 formatter 產生的 Big5 `Uint8Array`，跳過 `1C 26` 與走紙命令，解析對齊及字級；依紙寬縮放字格，使「大字」反映在實際預覽。固定樣本使用照片中的桌號、牌號、餐點、金額、時間及備註。
- [x] 印表機刪除時，以交易清除該設備的待補印工作並保留其他設備工作；銷售單據提供收據、廚房單及標籤三類補印，任務先保存佇列再派送。
- [x] 驗證：`pnpm check` 通過；完整 `pnpm test` 為 34 個測試檔通過、250 passed、1 個既有測試 skipped；`git diff --check` 通過。
- [ ] 瀏覽器目前停在本機 POS 授權啟動畫面，尚未進入「打印機管理」設定頁完成照片版型截圖驗收；不得略過授權閘門。需由使用者在瀏覽器完成本機啟用後再截圖。
- [ ] 尚未在 Android 平板與實體 58／80 mm 印表機驗證 Big5 字形、紙寬／字級／行距、切紙及實際出紙；瀏覽器沙盒預覽與自動化測試不能替代硬體驗收。


## ESC/POS 逐列字級與交接班結算報表（2026-12-05）
- [x] 收據時間使用置中指令；新增可保存的逐列小／中／大字級，並保留逐行可列印開關與收據／廚房分開設定；資料持久化、JSON 備份及 Excel 設定檔 round-trip 保留新欄位與舊設定預設。
- [x] 從出單機編輯器移除舊版重複的「標題字級／標題字型／品項字級／品項字型／左邊距／上方進紙」控制區，避免和逐列設定重複；保留逐列字級設定、TSPL 標籤尺寸／偏移／各區字級及真實 formatter 預覽。
- [x] 新增交班結算 ESC/POS formatter：80mm／48 格、Big5 bytes，`ESC @` 後立即 `1C 26`；店名、標題、班次資訊、營業總覽、付款方式、訂單來源、現金盤點、雙人簽名、走紙 3 行及切紙依指定次序輸出。中文字／全形 2 格、半形 1 格；左欄安全截斷而右欄維持行尾對齊，未持久化的折扣／現金備用金等欄位以「—」呈現，不虛構即時班帳。
- [x] 交班頁提供 80mm 報表列印入口；使用者要求移除交接班頁的「交接班報表沙盒預覽（範例數據）」區塊，已移除，保留實際報表、交班列印與出單機設定中的測試預覽。安卓傳輸成功只表示資料送進傳輸通道，不代表實際出紙。
- [x] 點「交接班」先顯示「繼續營業／交接並登出」選擇；繼續營業僅關閉彈窗；交接並登出先保存交班，之後列印（失敗有明確提示）、可選擇準備 Email 通知，最後由父層登出。Email 空白不再阻擋保存交班，無記錄欄位不會當成 0 金額。
- [x] 已新增交班 formatter 7 項單元測試；聚焦收據與交班 formatter 測試通過 25/25，`pnpm check` 通過，`git diff --check` 通過。
- [x] 完整 `pnpm test`：35 個測試檔通過、259 passed、1 個既有測試 skipped；`pnpm check` 通過；`git diff --check` 通過。
- [ ] 已啟動並確認 Web 預覽伺服器回應 HTTP 200，已擷取首頁畫面；但畫面停在 POS 首次啟用授權閘門，未進入交班或印表機設定頁，因此尚未完成報表視覺截圖驗收。不得略過授權；需使用者在 Preview 親自完成啟用後再擷取。
- [ ] Android 平板與實體 80mm ESC/POS 印表機的 Big5 字形、右欄對齊、進紙／切紙與實際出紙尚未實機驗收。


## ESC/POS 小字／中字差異修正（2026-12-05）
- [x] 逐列字級 UI 映射與草稿保存已確認正確；formatter 對中字輸出 `ESC ! 0x10` 與 `GS ! 0x10` 雙重倍高命令、行後重置回標準字，降低相容印表機忽略單一尺寸命令的風險；大字同樣輸出 2×2 尺寸命令。
- [x] 修正雙聯預覽：將倍高比例套用至區塊容器而非巢狀 inline Text，令「中字」字形高度可見增加、字寬維持原比例，且預留雙倍行高；新增預覽度量回歸測試。
- [x] 驗證：`pnpm check` 通過；全套 `pnpm test` 為 36 個測試檔通過、261 passed、1 個既有測試 skipped；收據 formatter 與預覽字級專項測試 20/20 通過；`git diff --check` 通過。
- [ ] Preview 目前仍停在本機 POS 授權啟動畫面，尚未進入設定頁完成視覺截圖驗收；未略過授權閘門。Android 平板與實體 ESC/POS 印表機尚未驗證中字實際出紙差異，formatter bytes／模擬預覽不等同硬體驗收。


## 雙聯 ESC/POS 沙盒與實際出單機設定隔離（2026-12-05）
- [x] 保留「雙聯 ESC/POS 沙盒預覽（實際 Big5 bytes）」及來源／標題字級／品項字級控制；這些控制只建立停用中的固定樣張，不會修改或保存實際印表機設定。
- [x] 沙盒樣張不再複製任何已設定出單機的 IP、Port、藍牙、USB 或臨時轉派資訊；實際字級／逐行開關仍由上方單台「打印版模設定」控制並依既有流程保存。
- [x] 新增沙盒 profile 隔離測試；`pnpm check`、`git diff --check` 通過，完整 `pnpm test` 為 37 個測試檔通過、262 passed／1 個既有測試 skipped。
- [ ] Preview 截圖仍待使用者完成本機 POS 授權後進入設定頁驗收；實際 ESC/POS 硬體出紙仍待實機測試。


## 登入與員工自助打卡訂單懶載入（2026-12-05）
- [x] Android SQLite 與 Web localStorage 拆分員工／考勤 access snapshot、輕量訂單索引及逐筆訂單明細；登入與員工自助打卡讀取 access snapshot，不載入全量歷史訂單。一般訂單保存採逐筆 upsert，避免未載入的歷史單據被刪除；備份還原明確使用 `replaceOrders`。
- [x] 舊版 Android／Web 資料遷移只讀員工與考勤欄位；Android 使用 `json_extract`，Web 選擇性掃描舊版 JSON 欄位，避免解析／反序列化大型訂單陣列。
- [x] 銷售單據依日期、狀態分頁讀取，每頁 50 筆；Excel 匯出依相同篩選條件分批取得完整結果。歷史單據退貨／反結帳先依 ID 讀取完整單據再保存，保留原明細。
- [x] 交接班報表只查詢所選日期區間及本班區間；查詢載入中／失敗時不把未載入資料當作零營收，並停止列印與交班，提供重試。
- [x] Android／Web 考勤合併保護較新的下班紀錄；日期區間查詢拒絕無效範圍。PIN 憑證只有確實不存在才視為未設定，損毀或儲存讀取錯誤採 fail-closed，不開放店主 PIN 重設；同時不連帶阻擋可獨立驗證的店長／員工登入。
- [x] 更新懶載入／打卡測試斷言，新增憑證錯誤路徑測試；完整 `pnpm test`：41 個測試檔通過、304 passed、1 個既有測試 skipped。`pnpm check`、`git diff --check` 均通過。
- [ ] 尚未在實際 Android POS 平板或 Web 瀏覽器進行首次資料升級及大量歷史訂單效能實測；目前驗證為型別檢查與自動化測試，不宣稱實機登入耗時已量測。


## 開發／QA 工程師隔離自我測試中心（2026-12-05）
- [x] 僅於既有 POS 啟用與員工登入後，且 `POS_QA_MODE_ENABLED` 為 true 時，於工作台側欄顯示工程師自我測試中心；未新增共用密碼、未繞過授權閘門、未變更功能授權狀態。
- [x] 建立 10 項固定記憶體純邏輯樣本測試：新增／編輯商品與分類、商品分類排列、客製加價與應收、掛單並單／分單、退貨／反結帳狀態、列印分類分單規則、考勤紀錄查找、電子發票輸入與授權規則、交接班報表 formatter、樣本狀態隔離；結果頁逐項顯示成功／失敗及說明。
- [x] POS 商品與分類 UI 與自測共用不可變 `upsertProduct`／`upsertCategory` helper；測試不呼叫資料庫、營業資料儲存、授權儲存、網路、金流或印表機傳輸。
- [x] 新增獨立 EAS 內部 APK profile `qa-tablet-apk`，以 `EXPO_PUBLIC_POS_QA_MODE=1` 啟用 QA 入口；原 `tablet-apk` profile 保持不變。
- [x] 驗證：`pnpm check`、完整 `pnpm test`（43 個測試檔通過、309 passed、1 個既有測試 skipped）、`git diff --check` 與 EAS JSON/profile 檢查均通過；新增 QA 模式測試 3 項及 10-case 自測彙總測試。
- [ ] 本次未建置 APK、未啟動 Preview／截圖、未提交／推送／發布；自測僅覆蓋列示的純邏輯，不代表完整 UI、外部服務、POS 授權或實機列印驗收。

## 獨立 PeerJS P2P 客人點餐（Android Chrome Web；2026-12-05）
- [x] 保留既有 POS、SQLite／Web localStorage、LAN 點餐及原生列印流程；新增 PeerJS host 管理模組與客人 Web route，Android Chrome 可使用客人端頁面；原生 Android PeerJS host 正在以隱藏 WebView bridge 實作，尚待原生建置與真機驗證。
- [x] Host 同步目前分類／商品／客製群組；客人可選規格、即時計價並在購物車查看明細；Host 以現有 POS 菜單重算價格、驗證客製／桌號、去重並將有效訂單寫入同一份本機 POS 狀態；P2P 與同 Wi‑Fi QR 未收款單共用掃碼訂單列表，並由店員明確接單。
- [x] 付款設定支援現場收款、銀行轉帳（銀行代碼／帳號／戶名）、LINE Pay QR 圖與金額門檻；上傳時以瀏覽器 canvas 壓縮至最大 300×300 px。
- [x] 客人端驗證轉帳末五碼、LINE Pay 完成付款勾選及外帶稱呼／電話／取餐時間；Host 顯示紅色現場待收、黃色待核帳及綠色已收款狀態，並以核帳 callback 更新本機訂單／付款資料。
- [x] 日結可選日期，統計已收款訂單金額與付款方式、待收／待核帳摘要及熱銷排行；CSV 使用 UTF-8 BOM 並匯出訂單、取餐、規格、付款／核帳及金額欄位；完整 JSON 匯入／匯出沿用嚴格備份流程，schema 升至 v34 並保留 v1–v33 相容。
- [x] Android Chrome Web 提供 HTTPS／瀏覽器能力檢查後的 Web Serial（9600 baud）與 WebUSB Printer Class Bulk OUT adapter，另提供瀏覽器列印；不改動原生 Android 列印流程，且明示傳輸成功不等於實際出紙。
- [x] PeerJS 公開 signaling、NAT／TURN 與 Android Chrome Serial／USB 限制已記錄於 `plan.md` 及 UI；不宣稱完全無伺服器、免費商用 SLA 或所有網路／印表機皆可用。
- [x] 同 Wi‑Fi QR 與 PeerJS 顧客訂單僅在本機保存成功後自動開啟「掃碼訂單」列表；新單仍保持「待接單」，不自動接單或載入收銀車。PeerJS host 在掃碼列表期間隱藏但保持掛載，避免切頁中斷客人收到送單成功回覆。
- [ ] 本次掃碼列表顯示 PeerJS 訂單與細節補齊後，尚待本輪全部功能完成時重跑 `pnpm check`、完整測試與 diff 驗證；不啟動 Preview／截圖、不建置 APK，亦不發布。
- [x] 專項 Vitest 4 個檔案／29 項通過；完整 `pnpm test` 46 個檔案通過、335 passed／1 個既有 skipped；`pnpm check` 與 `git diff --check` 通過。未啟動 Preview／截圖、未建置 APK、未提交／推送／發布；Android Chrome 真機、PeerJS 公網連線及實體列印仍待現場驗收。


## 多分店 PeerJS 身分與網址模式路由（2026-12-05）
- [x] Android Chrome Web 首次進入 POS 主機前可設定本機分店帳號 ID 與分店顯示名稱；分店 ID 使用小寫英數／連字號（支援 `op-a-001`、`op-b-001`），並同時作固定 PeerJS ID，供 `/?host=分店ID` 直連。此 ID 是本機分店標籤而非登入或防冒用憑證；固定 ID 被占用時以 `unavailable-id` 明確回報，不退回隨機 ID。
- [x] Web POS 的 localStorage 主狀態、員工／考勤、訂單索引、逐筆訂單與 operational orders 依分店 ID 隔離；第一次設定 ID 時將既有未命名空間的舊資料遷入第一個分店並保留來源資料；不同分店 ID 的商品、價格、客製、付款設定與訂單不互相顯示。Web 員工 PIN 憑證舊 key 只遷移至第一家設定分店，之後分店不共用；原生 SQLite／既有 POS 流程不變。
- [x] 路由 `?mode=hq` 優先進總部巡店看板，`?host=分店ID` 進客人遠端點餐，其餘進既有店家 POS 主機流程；客人／總部網頁模式不被 POS 授權碼或員工登入攔截，既有 `/customer-order?peer=...` 連結仍可用。客人頁醒目顯示主機傳來的分店顯示名稱，並沿用主機最新菜單、既有客製與重新驗價流程。
- [x] 主機依分店帳號固定 Peer ID 產生專屬點餐 QR、可一鍵複製的 `/?host=分店ID` 網址及含分店 ID、固定 Peer ID、顯示名稱與 HQ 配對金鑰的綁定碼；總部看板可匯入／管理多店綁定碼並透過 PeerJS 只讀巡店連線，顯示在線狀態、點餐啟用、可售商品數、未完成 P2P 訂單數與待核帳數，不傳顧客個資、不提供跨店寫入或收款操作。
- [x] UI 與方案明確揭露 PeerJS signaling、部分 NAT 可能需要 TURN，以及分店 ID／綁定碼不是雲端帳號或登入密碼；未宣稱完全無伺服器、具雲端身份驗證或保證永遠連線。
- [x] 驗證：身份／PeerJS／登入聚焦測試 3 個檔案、26 項通過；完整 `pnpm test` 為 48 個測試檔中 47 個通過、340 passed／1 個既有 skipped；`pnpm check` 與 `git diff --check` 通過。未啟動 Preview／截圖、未建置 APK、未提交／推送／發布。
- [ ] Android Chrome 真機首次設定／分店資料遷移、PeerJS 公網註冊衝突、跨網路 HQ 巡店、不同 NAT／TURN 環境及實際店內操作仍待現場驗收；自動化測試與程式碼檢查不等同真機或公網連線驗證。


## 橘點 POS 正式 Web 容器 runtime（2026-12-05）
- [x] 根目錄 Dockerfile 使用 Node.js 22.23.4、pnpm 9.12.0 與 frozen lockfile，建置 Express API 與 Expo Metro Web static export，再以 production Express 同源供應前端、靜態資產及既有 `/api` 路由；build 明確清空 `EXPO_PUBLIC_API_BASE_URL`，正式前端 tRPC／OAuth callback 走同源相對路徑，保留匿名 `GET /api/health`。
- [x] Express 按 export HTML route 提供 `/`、`/customer-order`、`/oauth/callback` 等頁面，未知 App route 使用 Expo not-found 輸出；缺少資產維持 404、`/api/*` 不回傳前端 HTML，路由解析具 path-traversal 防護。伺服器遵循平台 `PORT`，預設 3000；不固定 deploy port。
- [x] 本機 POS 菜單／訂單／設定與各分店 localStorage namespace 流程保持不變；部署容器檔案系統不作持久化資料用途。未改網域、`auto_publish`、資料流程或 APK 設定。
- [x] `pnpm check`、完整 `pnpm test`（48 個測試檔通過、344 passed／1 個既有 skipped）、`git diff --check` 通過；API bundle 與 `pnpm run build:web` Expo 靜態匯出成功，輸出含 7 個 route HTML；新增 4 項 Web route resolver 測試。未啟動 Preview／伺服器、未截圖、未建置 APK；Sandbox 沒有 Docker CLI，因此實際容器建置及正式 hosted publish 結果以平台回報為準。
- 部署限制：deploy contract 採既有匿名健康路徑 `/api/health`；本次僅一次性發布，不啟用自動發布、不修改網域。


## PeerJS Android Chrome 履約、提醒與出單擴充（2026-12-05）
- [ ] 主機模式在支援的 HTTPS Android Chrome 嘗試 Screen Wake Lock；頁面可見時自動重取、顯示已持有／不支援／拒絕／已釋放狀態，不宣稱系統休眠一定可阻止。客人端 PeerJS 連線失敗或中斷時指數退避自動重連，顯示清楚連線燈號與狀態。
- [ ] 將「營業中／暫停外帶」獨立於 PeerJS 主機啟用開關保存；暫停時 host 繼續在線並向客人顯示「目前暫停外帶接單」、鎖定送單，且接單服務端再次拒絕新單；恢復營業即更新客人菜單及狀態。
- [ ] PeerJS 新單只在 POS 本機資料保存成功後顯示於共用「掃碼訂單」列表，仍須店員按「確認接單並載入收銀」；待確認新單卡片閃爍並循環嘗試播放提示音，接單保存成功才停止。阻擋自動播放時仍保持可見閃爍並揭露瀏覽器限制，不把失敗音效當成未保存。
- [ ] 手動接單成功才回傳 host 保存的取餐號（如 `#001`）及「製作中」狀態；不因送單或接單把付款標記為已收款。
- [x] P2P 履約欄位與銷售／付款狀態分離，支援「待接單 → 製作中 → 已完成（通知取餐） → 已結案」並持久化／納入嚴格 JSON 備份。店員可由掃碼訂單與 PeerJS 訂單卡推進狀態，完成時只通知映射的該筆客人連線；客人重開時可查詢，完成畫面嘗試綠色提醒、震動／提示音與 Service Worker 系統通知。仍需實機／多瀏覽器通知權限驗收。
- [x] Android Chrome 出單區顯示 Web Serial／WebUSB 能力與連線狀態、接單自動列印開關、58／80mm、Big5／UTF-8 選擇；使用現有 Web Serial RFCOMM/SPP 與 WebUSB adapter。自動列印預設關閉，PeerJS 訂單逐筆可手動補印。收據包含取餐號、分店名稱、取餐人與電話、預計取餐時間、品項及客製內容、總金額、付款方式與轉帳末五碼，依 ESC/POS formatter 產生 bytes；傳輸成功只表示 bytes 已交給 API，不代表實際出紙。瀏覽器仍需使用者手勢配對裝置，故只有已連線的工作階段可自動列印，需實機驗收。
- [x] 單店 PeerJS 日結報表頁、日期選擇、有效已收款訂單統計、付款方式分類、熱銷排行、UTF-8 BOM CSV 與完整 POS JSON 匯入／匯出沿用原本 PeerOrderingPanel 功能，不另建重複資料系統。

## HQ 巡店看板本機管理與狀態偵測擴充（2026-12-05）
- [x] HQ 模式首次建立自訂管理密碼並在重開後要求解鎖；使用 Web Crypto PBKDF2 salt/hash，不保存明文。畫面揭露此密碼只鎖住此瀏覽器的 HQ UI，不能替代伺服器身份驗證或防止裝置持有人清除／修改本機資料。
- [x] HQ 看板支援貼上或掃描綁定碼新增分店；本機保存清單並提供完整清單 JSON 匯出／匯入（格式、版本、配對金鑰、重複 ID、1 MB／500 家限制均驗證）；匯入依 ID 合併而不清空現存清單。HQ 配對金鑰匯出檔提示按機密資料保存。
- [x] HQ 看板依 `op-<前綴>-` 自動分組並提供全部／各業務篩選，以及全部狀態／僅看未營業異常篩選；顯示營業中、暫停接單、未營業／離線統計，並將離線紅燈分店置頂、暫停接單黃燈其次。
- [x] HQ 狀態偵測使用已由 host 接受的 `PING_STATUS`，以每批最多 5 家依序查詢、單店 5 秒逾時；綠燈營業中並顯示今日接單數、黃燈暫停、紅燈未營業／離線。回覆沿用只含分店辨識、營業狀態及今日 P2P 訂單數的摘要，不含顧客個資或訂單明細。
- [x] `pnpm check`、全套 `pnpm test`（49 個測試檔通過、353 passed／1 skipped）及 `git diff --check` 通過。未啟動 Preview／截圖、未建置 APK、未發布正式網站；Android Chrome／PeerJS 公網巡店仍待真機與不同網路環境驗收。


## Android APK 權限與客人端 P2P QR 網址（2026-12-05）
- [x] `withOrangePosPrinter` config plugin 在 Expo／EAS 原生預建置明確保留／加入 `INTERNET`、`ACCESS_NETWORK_STATE`、`MODIFY_AUDIO_SETTINGS`、`BLUETOOTH`、`BLUETOOTH_ADMIN`、`BLUETOOTH_CONNECT`、`BLUETOOTH_SCAN` 及 Android 12 以下的 `ACCESS_FINE_LOCATION`；藍牙掃描／連線執行時權限流程沿用既有原生模組。
- [x] Expo config introspection 確認上述 Manifest 權限均會輸出；`pnpm check`、完整 `pnpm test`（49 個檔案通過、353 passed／1 skipped）及 `git diff --check` 通過。
- [ ] 原生 Android host 需使用 `react-native-peer`／`react-native-webrtc` 建立與 PeerJS 1.5.5 相容的 DataConnection，並設置 WebRTC Expo config plugin；SDK 58.1.0／RN 0.88.1 不在官方相容矩陣列出的 Expo SDK 範圍，需用 Dashboard build 與實機驗收確認，不可只憑 config 或 Web export 宣稱 APK 原生可用。
- [x] 客人點餐 QR URL 基底已由使用者最新指定為 `https://orangepos.m0931640881.workers.dev`；共用 URL helper 產生 `https://orangepos.m0931640881.workers.dev/?host=<分店ID>`，Web 主機 QR 已改用此 helper。Android 原生 host 仍未完成，不能宣稱 APK 內已能產生此 QR。
- [ ] Android APK 須由 Manus Dashboard 的 Mobile build UI 啟動；Sandbox 不執行 EAS／Android release build。新 APK build 尚未啟動，不能提供 APK 檔或宣稱已完成實機驗收。


## HQ P2P 遠端讀取、編輯與推送分店菜單（2026-12-05）
- [ ] HQ 卡片只在該分店目前 PeerJS 連線狀態為 online 時開放「遠端改菜單」；透過已驗證連線的 `GET_MENU` 讀取完整分類、商品與客製群組／選項 JSON，包含停用商品，不傳訂單或付款資料。HQ 視窗可新增／刪除商品、調整商品名稱／價格／分類／啟用狀態／客製群組關聯，並新增／刪除或修改客製群組與選項及價格。
- [ ] `GET_MENU`／`UPDATE_MENU` 必須驗證協定版本、分店 ID、HQ 配對金鑰、request ID、JSON 形狀與 1 MB 訊息上限；商品、分類、群組與選項 ID 唯一，所有分類及群組關聯必須存在，價格為有限非負金額，欄位長度與陣列數量有界。拒絕錯誤 payload、未授權連線、超限資料和不相容版本，回傳對應成功 ACK／錯誤，不部分套用。
- [ ] Web 與 Android host 僅接受先通過 `HQ_HELLO` 配對驗證之 PeerJS DataConnection。分店完整驗證並成功保存後，只替換 POS 最新狀態內的 categories／products／groups；其他設定、分店付款資訊及既有訂單快照保持不變。保存成功才更新 `dataRef`／POS React 狀態，立即刷新商品畫面並顯示「總部已更新本店菜單」；保存失敗不得改變畫面或持久化資料。
- [ ] Android host 使用原生 PeerJS/WebRTC adapter，QR 預設網址為 `https://orangepos.m0931640881.workers.dev/?host=<分店ID>`；Web QR 亦使用該正式基底。HQ Web dashboard 可使用瀏覽器 PeerJS 連入 APK host。Expo config 需包含 WebRTC plugin 與依賴；官方 Expo plugin 版本矩陣未列 SDK 58，需把 Dashboard APK build／實機連線列為尚未驗證限制，不得在 Sandbox 執行 APK release build。
- [ ] 為 schema validator、訊息大小／協定版本／配對金鑰拒絕、讀取回覆、保存成功／失敗 ACK、其他 state 欄位及訂單快照不變等新增測試；執行 `pnpm check`、`pnpm test`、`git diff --check`、Expo Web export，重建 Web 靜態 ZIP。不得發布正式網站。


## HQ 遠端菜單 Excel／CSV 批次匯入（2026-12-05）
- [x] HQ「遠端改菜單」支援下載含 UTF-8 BOM、兩筆範例資料的 CSV 範本；SheetJS 讀取 `.xlsx`、`.xls`、`.csv`，以分類、商品名稱、價格、客製化規格欄位解析商品與客製群組／選項。
- [x] 顯示匯入列預覽、新增／更新數量及紅字列號錯誤；格式錯誤或重複商品列時不套用部分菜單。支援覆蓋整份菜單與保留並追加／更新兩種模式；確認套用後沿用既有「推送更新至分店」與 `UPDATE_MENU`／`PeerEditableMenu` payload，沒有變更協定版本或需重裝 APK 的資料結構。
- [x] 客人 QR 預設網域改為 `https://orangepos.m0931640881.workers.dev`，Web 主機 QR 確實使用共用 URL helper 產生連結。
- [x] 已完成 TypeScript 檢查、全套測試（364 passed、1 skipped）、`git diff --check` 與 Expo Web export；靜態網站 ZIP 已重建為 `/home/ubuntu/orangepos-cloudflare-web-2026-12-05.zip`（42 個檔案、`index.html` 位於 ZIP 根目錄，bundle 含完整指定網域），供使用者自行更新 Cloudflare。此工作僅產生可下載檔案，並未部署正式網站。

## 總部建立分店帳號與首次開通（2026-12-05）
- [ ] HQ 看板新增帳號建立：輸入有效唯一分店 ID 與店名，按固定共享密鑰雜湊為 ID 產生確定性的 6 位英數碼及含 ID／店名／開通碼的 QR；卡片顯示帳號、開通碼及複製控制，線上掃碼點餐授權預設關閉；帳號與授權設定保存於 HQ 本機清單並可匯出／匯入。
- [ ] HQ 授權開關以版本號保存最新意圖；PeerJS PING_STATUS 成功回覆時，以已配對通道即時送 UPDATE_AUTH，離線變更不可丟失，下一次巡店／PING 時補送最新 revision；分店拒絕錯誤身分、錯誤 HQ key、無效欄位及過期 revision，先安全保存授權再回 ACK。
- [ ] 新裝置首次啟動全螢幕封鎖所有 POS 畫面，提供分店 ID、開通碼、掃描總部 QR、驗證並開通；ID／碼錯誤時顯示「帳號或開通驗證碼錯誤，請向總部確認」；成功後永久保存 identity／開通狀態並解鎖。已持有舊日期碼啟用標記的升級裝置不得被意外鎖住；成功的新開通需略過舊日期碼 LicenseGate。
- [ ] 原生 Android 相機 QR 掃描採 Expo SDK 相容相機／掃碼模組及必要權限，手動輸入仍可用；Web 靜態版與 Android APK 各自按平台保存身分，開通 QR 只自動填入表單，不繞過相同驗證。
- [ ] 完成演算法、QR parse、Gate/遷移、HQ 持久化授權、PeerJS UPDATE_AUTH 與重連補發測試；執行 `pnpm check`、`pnpm test`、`git diff --check`、`CI=1 pnpm build:web`，確認靜態 ZIP 根目錄有 `index.html` 且客人網址基底仍為 `https://orangepos.m0931640881.workers.dev`。
- [ ] Android APK 由 Dashboard Mobile → Android → APK → `tablet-apk` 實際建置後才提供；未有建置結果不得聲稱 APK 已產生。Native QR/身分保存須實機驗收。Native PeerJS host/remote auth transport 目前未整合：未完成前不得聲稱 APK 接收 UPDATE_AUTH；不得部署正式網站。
- [ ] 固定共享密鑰置於客戶端可被抽取或 patch；六位碼只是低強度防誤用門檻，不能宣稱防反編譯、防偽造或防篡改授權。

## PeerJS 閒置保活與斷線重連
- [ ] Peer 初始化明確設定 signaling pingInterval 10000；HQ 與分店建立的開啟中 PeerJS 資料通道兩端每 15 秒互送 `{ type: 'HEARTBEAT' }`，接收端忽略該控制封包不視為非法訂單。
- [ ] 分店 host 每 5 秒檢查 peer disconnected/destroyed；disconnected 時 peer.reconnect，三次仍失敗或 destroyed 時清理舊 peer、以原 branch ID 重建並重新註冊；component 卸載時清除 watchdog/heartbeat timers、連線及 listeners。
- [ ] 原生分店 APK 目前沒有 PeerJS host，前景服務現有用途是 LAN 訂單；須把此限制列入交付，除非完成 Native PeerJS host、通知服務整合及 Android 真機背景驗收，不可稱 APK 已具 WebRTC 背景保活。


## 原生 Android PeerJS WebView host 與總部授權同步（2026-12-05）
- [x] 新增 1×1 隱藏 `react-native-webview` PeerJS 1.5.5 host bridge，採固定開通 branch ID；包含菜單／授權同步、訂單交回既有 POS 驗證儲存流程、HQ `PING_STATUS`／`UPDATE_AUTH`／`GET_MENU`／`UPDATE_MENU` 訊息處理，以及 PeerJS server reconnect 與資料通道心跳 watchdog。Android 已登入後面板常駐掛載，Web 版本採可見時才掛載。
- [x] HQ 授權開關在線時送 `UPDATE_AUTH`；離線狀態保存在 HQ browser，下一次掃店先補送當前授權再查詢狀態。Android branch 身分／授權使用 SecureStore 非同步保存；客人 QR／複製連結採正式 workers.dev 網域並帶店名。
- [x] 驗證：`pnpm check` 通過；`pnpm test` 50 個測試檔通過、366 passed、1 skipped；`pnpm build:web` 靜態匯出成功；`git diff --check` 通過。
- [ ] 原生 `./gradlew :app:assembleDebug` 未通過：`react-native-webview` Gradle plugin 套用 `kotlin-android` 時與 AGP 9 built-in Kotlin extension 衝突，並報告 module 未設定 `compileSdk`；尚未取得可安裝 APK。需修正相容設定並於 Dashboard Mobile workflow 建置 APK。
- [ ] 隱藏 WebView PeerJS CDN／WebRTC host、真實 HQ 授權交換、Android 背景存活、連線狀態、QR、收單提醒與實際 POS 訂單處理均未在實體 Android 平板驗收；Web export 成功不代表原生連線或背景服務驗收。沒有量測登入端到端用時，不宣稱達成 0.1 秒登入目標。

## Firebase 分店同步、分店本機薪資與列印卡單修正（2026-12-05）
- [x] Firebase Realtime Database 只同步分店帳號／狀態及分類、商品、客製群組；在線狀態依各自 `connections` 子節點計算，`onDisconnect` 僅移除本連線；共用菜單透過交易初始化空白／無效資料，POS 投影白名單不含員工薪資、訂單明細或營業額。
- [x] 員工時薪／月薪、每班固定扣休、正常工時 8 小時上限、月薪換算、兩級加班倍率、時薪加班開關／自訂加班時薪均只存分店 POS 本機；報表與工作簿同時列出單班有效工時、正常／加班、薪資、每日總工時與月總工時。
- [x] ESC/POS 收據及廚房單仍以 formatter 組成完整選定編碼 bytes；大字後重置字級、每行 LF、櫃檯客製顯示加價、廚房隱藏金額。結尾改為 `ESC d 5` 走紙再送 `GS V 66 0` 切刀；Android TCP／SPP 皆 flush、USB 使用同步 Bulk OUT，送完後等待 400ms 才關閉 socket／釋放 USB；同設備工作維持 mutex 序列化，單筆失敗不以新單觸發延遲送出。
- [ ] 實體 Android 平板與 USB／Bluetooth Classic SPP／TCP 80mm 印表機仍待現場驗證牌號 014 單筆即時出紙、字形、走紙／切刀與實際連線釋放；資料寫入通道或自動化測試不能代替實機出紙確認。
- [x] 修復交接班報表列印：不再要求 `printFullOrder` 訂單列印旗標才可列印報表；優先選啟用的 80mm 收據 ESC/POS 機，無 80mm 時回退至其他啟用 ESC/POS 機，並依實際紙寬格式化；報表單獨列印與交班列印失敗都會顯示錯誤。路由測試覆蓋停用機、收據／廚房機及 58mm 回退。
- [x] 驗證 `pnpm check` 與 `git diff --check` 通過；`pnpm test` 為 53 個測試檔通過、1 個略過，381 passed、1 skipped；`CI=1 pnpm build:web` 完成；Cloudflare Pages ZIP 64 個檔案、根目錄有 `index.html`、CRC 檢查通過（`/home/ubuntu/orangepos-cloudflare-pages-2026-12-05.zip`）。僅產生手動上傳檔，未部署網站。
- [ ] Android `:app:compileReleaseKotlin` 因 `react-native-webview` Gradle plugin／AGP 9 Kotlin extension 衝突及模組 `compileSdk` 設定問題失敗，未產生 APK；需修復原生建置設定並由官方 Mobile build 成功回傳後才可提供 APK。實體 Android 與 USB／SPP／TCP 列印亦尚未驗收。


## HQ Firebase 菜單管理與總店狀態介面（2026-12-05）
- [x] HQ Firebase 分店卡以高對比大尺寸 Badge 分開顯示「設備在線／設備離線」及「營業中／已打烊」，保留帳號啟用與掃碼權限開關。
- [x] 共用菜單載入明確區分載入中、同步完成與錯誤；Firebase 菜單不存在／空白時使用交易寫入系統預設菜單，交易成功後以回傳快照更新畫面，不依賴 listener 額外觸發；讀取／寫入錯誤、15 秒逾時會顯示原因並可重試，不永久停留初始化。
- [x] 共用菜單提供完整分類、商品、價格、客製群組／選項 JSON 匯出；匯入可選本機 JSON 檔或貼上 JSON，驗證必要欄位、唯一 ID 及分類／客製群組關聯並只寫入分類／商品／客製群組白名單，成功後覆蓋 Firebase 菜單供分店即時同步；直接新增／修改／刪除分類與商品的操作保留。
- [x] HQ 畫面移除舊「加入分店／匯出或匯入分店清單」、「建立 PeerJS 綁定資料」及舊 PeerJS「分店狀態」區塊，只保留既有 HQ 本機密碼保護與 Firebase 即時分店／共用菜單管理；未修改分店本機員工薪資／打卡與 Android 80mm 列印程式。
- [x] 驗證：`pnpm check` 通過；完整 `pnpm test` 為 53 個測試檔通過、384 passed／1 個既有 skipped；`git diff --check` 通過；`CI=1 pnpm build:web` 匯出成功。Cloudflare Pages ZIP `/home/ubuntu/orangepos-cloudflare-pages-2026-12-05.zip` 共 64 個檔案，ZIP 根目錄含 `index.html`、CRC 正常且已驗證 HQ 功能字串；僅產生手動上傳檔，未正式部署網站。
- [ ] Android APK 尚未產生：release APK 需由 Dashboard Mobile build 操作，Sandbox 不執行 release build；目前已有的原生建置 blocker 為 `react-native-webview` Gradle plugin 與 AGP 9 Kotlin extension 衝突，以及模組 `compileSdk` 設定問題。需在 Dashboard build 成功後才能提供 APK。


## HQ 共用菜單重設與 JSON 操作列（2026-12-05）
- [x] 「共用菜單同步」標題列固定顯示「匯出菜單 JSON」、「匯入菜單 JSON」與「重試同步」；匯出直接讀取 Firebase `menu` 原始節點，因此菜單錯誤時仍可下載備份；匯入使用檔案選擇器，解析驗證後明確覆蓋。
- [x] 菜單錯誤提示區與正常菜單管理區均提供「一鍵寫入系統預設菜單」，執行前明確確認覆蓋 Firebase `menu`；成功重設或 JSON 匯入後切回已同步狀態並顯示分類／商品編輯器。
- [x] 驗證：`pnpm check` 通過；完整 `pnpm test` 為 53 個測試檔通過、385 passed／1 skipped；`CI=1 pnpm build:web` 成功；ZIP 共 64 個檔案、根目錄含 `index.html` 且 CRC 有效。
- [x] 未正式部署網站；已產生 Cloudflare Pages ZIP 供手動上傳。


## Firebase 共用菜單精簡 XLSX 與圖片本機保留（2026-12-06）
- [x] HQ 與分店 Excel 共用同一精簡 `.xlsx` 結構：商品清單工作表含分類、品項名稱、售價與客製群組；客製選項工作表含群組、選項、加價、必選／多選及適用商品；不匯出圖片、成本或庫存。保留舊版「分類／商品／金額」三欄匯入相容。
- [x] HQ 提供 XLSX 匯入／匯出及空白 Excel 菜單範本下載；Firebase 菜單投影不再寫入 `imageUri`。分店同步依商品 ID 優先、分類名稱＋品項名稱後備，合併本機圖片。
- [x] 驗證：`pnpm check`、`pnpm test -- --run`（54 passed、389 passed、1 skipped）與 `git diff --check` 通過；`pnpm build:web` 與 Cloudflare Pages 靜態 ZIP 產生成功。僅 Web 靜態匯出警告既有 `@noble/hashes/crypto.js` exports 與 Web push listener 支援訊息。
- [ ] 本輪尚未完成多裝置上限／裝置管理面板、HQ 雲端 Master Password 管理／授權換機流程、雲端狀態燈號及手動同步按鈕；前版單一裝置欄位不代表多裝置需求完成。本專案不再提供授權到期日功能。
- [ ] 本輪未建置 Android APK、未部署網站；原生 APK build／實機驗收與獨立需求待後續處理。


## 商家帳號刪除／停用即時撤銷與操作前檢查（2026-12-06）
- [x] 前台持續監聽 Firebase `stores/{storeId}`；節點刪除（快照 `null`）、`isActive === false` 或 `enabled === false` 都視為帳號撤銷，立即清除登入 key 與本機商家摘要、清空 Gate session 並返回「商家系統登入」。提示為「此商家帳號已被刪除或停用，系統已自動登出，無法繼續作業。」；原生使用 `Alert.alert`，Web 使用 `window.alert`。
- [x] 結帳保存訂單之前、Firebase 每店菜單套用及 Peer 菜單同步之前，即時重新讀取商家帳號；不存在／停用／裝置授權撤銷時阻擋操作並登出，Firebase 狀態讀取失敗時採 fail-closed，不保存交易或菜單更新。營業狀態更新亦走同一檢查。Firebase 讀取前後與 SQLite transaction 開始／提交邊界均比對 session 世代；presence listener 也綁定建立時的世代，登出或切換登入後，舊查詢或舊 listener 不得復活 Gate，失效中的結帳／菜單交易會回滾。
- [x] 全面移除授權到期日：HQ 新增商家表單、商家卡片、商家型別、本機 session、建立／台數更新及登入／綁定／操作前驗證均不再顯示或檢查到期日；舊 Firebase 日期值會被忽略，帳號啟用且存在即可繼續登入與作業。台數按鈕顯示「儲存綁定台數」。
- [x] HQ 商家卡片在解除裝置綁定旁提供醒目紅色「刪除帳號」按鈕，依指定文字二次確認；以單次多路徑更新永久刪除 Firebase `stores/{ID}` 與 `store_menus/{ID}`，並讀回確認兩個節點均不存在。Presence listener 使用商家節點交易，避免刪除競態時把已刪帳號重新建立。
- [x] 每張 HQ 商家卡在名稱下方顯示「商家 ID、商家名稱、登入帳號、登入密碼」，密碼預設明文；「複製帳密」可複製四欄完整資訊，成功提示不回顯密碼值。
- [x] 新增撤銷與商家卡片欄位／複製帳密回歸測試；完整 `pnpm test` 為 58 個測試檔通過、405 passed／1 個既有 skipped，`pnpm check` 與 `git diff --check` 通過。
- [x] 最新 `pnpm build:web` 成功並打包 Cloudflare 靜態 ZIP；`unzip -t` 通過且 `index.html` 位於 ZIP 根目錄。僅有既有 `@noble/hashes/crypto.js` exports fallback 與 Web push listener 支援提示。
- [ ] Android APK 未在 Sandbox 建置：Expo 專案的 APK 發佈建置須由使用者透過 Manus Dashboard 的 Android APK build action 執行；目前只完成原生 TypeScript 程式修改，尚無新 APK／實機 1–2 秒撤銷延遲驗收。本輪未部署網站。


## v4.0 離線優先商家註冊、session 快取與雲端萬用密碼移除（2026-12-06）
- [x] 前台首次使用預設顯示「建立商家帳號」，並可切換「已有帳號登入」。建立表單包含商家名稱、限英數字商家帳號、至少 4 碼設定密碼與本機授權碼。授權碼只使用裝置本機每日授權邏輯核對，不送 Firebase、不讀雲端、不以雲端萬用密碼驗證；程式中已移除 `config/master_password` 讀取、萬用密碼輸入或雲端授權換機流程，且依要求只刪除 Firebase `config/master_password` 節點。已達裝置台數上限時提示聯絡總管解除裝置綁定。
- [x] 按「建立帳號並進入 POS」後先將非密碼商家 session 與待同步註冊工作保存於本機並快速進入 POS；背景寫入或排隊補傳至固定 Firebase `stores/{商家帳號}`，欄位 `id/storeId/username/account` 均等於正規化商家帳號，並含 `storeName/password/isActive:true/isOpen:false/online:true/enableScan:false/max_devices:1` 及首台設備綁定。離線時本機立即可用，恢復連線後補傳；佇列使用交易避免覆蓋同 ID 或相同登入識別已存在的商家資料。
- [x] 移除總管後台「新增帳號」介面與其 handler，保留既有商家資料、啟用／掃碼權限、台數、解除綁定、刪除帳號與菜單管理。
- [x] 在線上登入／註冊成功後保存不含密碼的本機 session 與 `store_menus/{storeId}` 專屬菜單；後續啟動先用本機 session 及最後有效菜單進 POS，斷網時仍可點餐、結帳、保存本機訂單及印單。薪資、打卡、訂單與營業額留在分店本機；菜單同步保留本機商品圖片。
- [x] 以 Firebase `.info/connected`／伺服器確認區分刪除停用與一般斷線；只有確認在線讀到 `stores/{storeId}` 明確不存在或 `isActive === false` 才清 session 並強制登出。離線、逾時、Firebase 讀取錯誤或不確定快照不登出、不阻擋本機收銀；顯示低調「離線模式（本機作業中）」，恢復網路後背景同步狀態、最新菜單及待註冊佇列。空菜單／錯誤菜單不清除最後有效快取。
- [x] 入口／商家登入及本機設定頁底部顯示 `版本：v4.0` 和 `https://orange-pos-1b2e5-default-rtdb.firebaseio.com`；已更新撤銷、離線、session／菜單快取、註冊不覆寫、授權碼本機驗證、後台新增 UI 移除等測試。
- [x] 執行 `pnpm check`、`pnpm test -- --run`（414 passed、1 skipped）、`pnpm build:web`；Cloudflare Pages 靜態 ZIP 根目錄含 `index.html`，CRC 與 v4.0／固定資料庫 URL／註冊與離線文字已驗證。Android APK 不在 Sandbox 建置。
- [ ] Android APK 僅在實際 Dashboard build 成功後交付；尚未執行 Mobile Dashboard build，也未產生或驗收 APK。


## 刪除商家後可重用相同帳號（2026-12-06）
- [x] Firebase 明確確認 `stores/{storeId}` 不存在時，前台強制登出、清除該商家的本機登入與菜單快取，切換至「建立商家帳號」模式並預填原商家 ID，提示可使用相同帳號重新建立。
- [x] Firebase 確認商家仍存在但 `isActive !== true` 時仍阻擋登入並提示聯絡總管，不切換為註冊模式；既有註冊交易只在目標節點不存在時建立，不覆蓋任何仍存在的商家資料（包含停用帳號）。
- [x] 新增刪除後原帳號重建流程回歸測試；`pnpm check` 通過，完整測試 59 個檔案通過、415 passed／1 個既有 skipped，`pnpm build:web` 成功；Cloudflare ZIP 已重建，根目錄含 `index.html` 且 `unzip -t` 通過。
- [ ] Android APK 未在此工作階段建置；仍須透過 Manus Dashboard Android APK build action 產生並實際驗收。


## v4.1 Firebase 商家登入、POS 直通與線上點餐 QR 對齊（2026-12-06）
- [x] 未登入預設顯示「商家系統登入」，提供商家帳號／商家密碼與「登入商家 POS」；登入按鈕下方「初次使用？點此進行 商家註冊」開啟可由右上角 `✕` 關閉的註冊 Modal，欄位保留商家名稱、商家帳號、設定密碼、本機授權碼及「建立帳號並進入 POS」。
- [x] Firebase 商家登入後以同一 session 的 `storeId` 設定本機 POS namespace，繞過舊分店身份快取；將 loading 文案改為「正在載入商家 POS 系統...」，Web gate 最多 2 秒 fallback。
- [x] 初次使用本機 POS 菜單預設 10 個品項，保留五個分類與客製群組；在線讀到空雲端菜單時顯示「目前尚無菜單資料，請至總管後台匯入 Excel 菜單」，但不清除本機快取。
- [x] 登入／POS 工具列的 Firebase 在線狀態僅顯示綠／紅狀態燈（具無障礙標籤），Android 與 Web 共用；燈號依 Firebase `.info/connected`，不受營業開關控制。
- [x] PeerJS 線上點餐主機與客人 QR URL 改採當前 Firebase `storeId/storeName`；只有舊本機配對 ID 與目前商家 ID 完全相同才沿用其配對金鑰，掃碼點餐權限改依當前 Firebase 商家 `enableScan`，不再使用跨商家舊授權快取。
- [x] `pnpm check` 通過；完整 Vitest：60 個測試檔通過、420 passed／1 skipped；`pnpm build:web` 成功；`OrangePOS-v4.1-cloudflare.zip` 已建好，根目錄含 `index.html` 且 ZIP CRC 測試通過。
- [ ] Android APK 未在 Sandbox 建置；需由 Dashboard 執行 Android APK build 並以實際成功結果確認，不能以 Web build 或 TypeScript／Vitest 通過宣稱已產生 APK。

## v4.2 首位店主本機權限保存修復與版本更新（2026-12-06）
- [x] Web `database.web.ts` 匯出與 Android 對齊的 `LocalAccessState`、`saveLocalAccessState`；店主與員工 access snapshot 寫入商家自己的 LocalStorage namespace，並可重新讀取，不改寫訂單／POS 狀態資料。
- [x] 店主與員工四位數 PIN 可包含 `0000`；新增測試驗證全零 PIN 可保存及成功核對。
- [x] 登入／POS footer 與設定頁顯示 `v4.2`，app version 更新為 `1.0.15`、Android `versionCode` 更新為 `15`；Web 版及設定頁增加手機瀏覽器底部留白，避免版本文字與按鈕／瀏覽器底欄重疊。
- [x] `pnpm check` 通過；Vitest 61 個測試檔通過、422 passed／1 skipped；`pnpm build:web` 成功；`OrangePOS-v4.2-cloudflare.zip` 根目錄含 `index.html`，`unzip -t` CRC 全數通過。
- [ ] Android APK 本輪尚未建置，工作目錄也沒有 APK 成品；依 Expo 專案流程須由 Dashboard 實際執行 Android APK build 後再交付，不能以 Web build 代替。

## v4.3 修復總管 Excel 菜單匯入與範本（2026-12-06）
- [x] 保留 Web／Android `saveLocalAccessState` 平台 API 對齊修復；`0000` 店主／員工 PIN 可保存與驗證。
- [x] 總管 Web 菜單匯入以 `<input type="file">` 取得 `File.arrayBuffer()`，支援 `uri` 時 `fetch(uri).arrayBuffer()` 與瀏覽器 `FileReader` 後備，並在手機可用的 DOM 掛載檔案選擇器。
- [x] 匯入時在管理彈窗顯示「正在匯入菜單，請稍候...」；成功後顯示分類與商品數，解析／Firebase 失敗時直接顯示具體錯誤；寫入 `store_menus/{storeId}` 並由前台即時 listener 更新本機菜單快取。
- [x] 菜單範本包含 15 個示範商品、3 個分類、甜度／冰塊／加料客製群組；範本與匯出使用 `Blob`／`URL.createObjectURL` 觸發下載。
- [x] 入口／設定頁版本顯示 `v4.3`，Expo app version 為 `1.0.16`、Android `versionCode` 為 `16`；`pnpm check` 通過，61 個測試檔通過、423 passed／1 skipped，`pnpm build:web` 成功；ZIP 根目錄含 `index.html` 且 `unzip -t` 通過。
- [ ] Android APK 本輪未在工作目錄產生；依 Expo 專案建置流程需由 Dashboard 執行 Android APK build，須以實際成功結果交付。


## v4.4 多商家本機資料隔離與員工登入導引（2026-12-06）
- [x] 只有「商家註冊」在授權碼通過後可將新商家資料寫入 Firebase `stores/{商家帳號}`；節點 Key 與 `storeId`、`id`、`username`、`account`、`loginAccount` 均須保留為輸入帳號純字串（保留前導 `0`）。「商家登入」僅讀取完整 `stores` 清單逐筆比對上述識別欄位、密碼與 `isActive === true`，不得在登入驗證中新增、覆蓋商家帳號或寫入裝置綁定資料；新增回歸測試涵蓋登入唯讀。
- [x] 員工／店主姓名、工號、PIN 憑證、員工清單、打卡與訂單僅留在該商家本機資料空間；移除店主建立後的 Firebase 摘要寫入，PIN 憑證 key 依目前 `storeId` 命名，新增相同工號跨商家互不讀取測試。
- [x] 員工清單、打卡紀錄、POS 狀態與訂單依商家 `storeId` 隔離；Web 使用商家專屬 LocalStorage namespace，Android 使用商家專屬 SQLite 資料庫名稱並於切換商家時重開資料庫。本機 namespace 行為以 Web 回歸測試及 TypeScript 檢查驗證；本輪未在 Android 平板實機驗證。
- [x] 新註冊商家只重置該 `storeId` 的本機資料，使新帳號從空白員工／營業資料開始；不得把未能識別商家歸屬的舊共用資料自動指派給新商家。
- [x] POS 按商家 session `storeId` 重新載入 access snapshot；建立店主前重新讀取目前商家本機員工狀態，避免舊 snapshot 導致「本機已有員工資料」卡住；該商家有員工時沿既有員工 PIN 登入流程，無員工時才建立第一位員工／店主。
- [x] 更新顯示版本為 `v4.4`、Expo version 為 `1.0.17`、Android `versionCode` 為 `17`；`pnpm build:web` 成功並產生根目錄含 `index.html`、`unzip -t` 通過的 Web ZIP。
- [x] `pnpm check` 通過；`pnpm test` 全套 61 個測試檔通過、426 passed／1 skipped；`git diff --check` 通過。
- [ ] Android APK 本輪未在工作目錄產生；依 Expo 專案規定須由 Dashboard 使用者執行 Android APK build，只能在取得實際成功結果後提供 APK，不能以 Web bundle、TypeScript 檢查或 Kotlin compile 冒稱。


## v4.5 前台菜單與總管 Excel 雙向 Firebase 同步
- [x] 前台 Web 與 Android 共用菜單管理同步路徑，分類、商品與客製群組的新增、修改、刪除均更新本機並投影成總管 Excel 相同的完整 `FirebaseSharedMenu` 寫入 `store_menus/{storeId}`，包含 `updatedAt`；遠端 `active` 商品上下架欄位同步。分類與客製群組目前沒有獨立 `active` 欄位或上下架控制，故不宣稱其上下架開關已實作；員工／店主姓名、工號、PIN 與登入憑證不經菜單同步上傳。
- [x] 離線編輯以商家專屬 `pendingMenuSync` outbox 持久化完整菜單；重連優先 flush 待同步本機 revision，僅相同 revision 成功上傳後才清除；等待網路佇列期間亦先啟動 outbox 寫入，listener 遇 pending 不套用舊雲端菜單；Web revision 比對與刪除在同步 LocalStorage 操作中完成。
- [x] Web 與 Android 共用前台持續監聽 `store_menus/{storeId}`，套用雲端快照並更新本機快取與 POS、抑制遠端 echo；菜單上傳前後檢查商家狀態，帳號刪除後的在途菜單上傳完成時補做孤兒節點清理。全套自動化測試通過；延遲未以多設備實機量測。
- [x] 更新標記 `v4.5`、Expo version `1.0.18`、Android `versionCode` `18`；`pnpm check` 通過、全套測試 61 檔 429 passed／1 skipped、`git diff --check` 通過，`CI=1 pnpm build:web` 成功，ZIP 根目錄含 `index.html` 且 `unzip -t` CRC 通過。
- [ ] Android APK 未在工作目錄產生；Expo 專案規範要求由 Dashboard 實際啟動 Android APK build，只能在取得成功結果後提供 APK，不能以 Web bundle 或 Sandbox 檢查冒稱。

## v4.6 店主建立／覆寫與 POS 導向修復
- [x] 「建立第一位員工／店主」輸入姓名與四位 PIN 後，不因目前 `${storeId}` 已有員工資料而拒絕；更新既有 owner 或工號 `0000` 員工，否則新增 owner，儲存該商家本機 PIN 與 access state，成功後立即設為登入員工並載入 POS；既有員工與打卡資料須保留。以 upsert 單元測試、TypeScript 及 POS 登入流程測試驗證。
- [x] 若 `${storeId}` 已有店主設定，不把登入者卡在建立表單；顯示員工 PIN 登入／店主 PIN 驗證流程，店主記錄與 PIN 依商家資料隔離；既有 employee gate 的員工／owner credential 狀態分流保留。
- [x] 版本標記升至 `v4.6`、Expo version `1.0.19`、Android `versionCode` `19`；`pnpm check` 通過，全套測試 61 檔 431 passed／1 skipped，Web build 成功，ZIP 根目錄含 `index.html` 且 CRC 驗證通過。
- [ ] Android APK 需 Dashboard Android build 實際成功後才提供；未實際產生時明確回報未產生，不可冒稱成功。


## v4.7 樂觀登入與空菜單提示修正
- [x] 點擊「登入商家 POS」時不等待 Firebase／fetch：先用輸入帳號建立本機暫時 session、立即顯示 POS，讀取該帳號本機菜單快取；待驗證憑證在 Android SecureStore／Web 本機儲存暫存，成功或確定錯誤後清除。Web 待驗證憑證暫存於本機儲存，需注意該裝置瀏覽器資料的保護。
- [x] 進入 POS 後背景逐筆驗證 Firebase `stores` 帳密及 `isActive === true`；成功才原子更新設備綁定與 `online: true`，並啟用 `stores/{storeId}` 帳號監控及 `store_menus/{storeId}` 菜單監聽／同步。快速重複點擊登入亦由本機閘門避免重複提交。
- [x] 僅在雲端讀取已確認帳號不存在、密碼錯誤或商家停用時清除 session 並回到登入頁顯示具體紅字；網路斷線、讀取錯誤或逾時不得登出，保留本機點餐並在連線恢復後重試。
- [x] 空菜單提示僅於本機 `products.length === 0` 時顯示；有商品時不得顯示「目前尚無菜單資料，請至總管後台匯入 Excel 菜單」。
- [x] 版本標記升至 `v4.7`、Expo version `1.0.20`、Android `versionCode` `20`；最終 `pnpm check` 通過、全套測試 61 檔 434 passed／1 skipped、`CI=1 pnpm build:web` 成功、Web ZIP 根目錄含 `index.html` 且 CRC 有效、`git diff --check` 通過。
- [ ] v4.7 APK 尚未由 Dashboard 實際建置或取得；工作區只找到舊 `1.0.4`（`versionCode 10004`）APK，不能作為本輪交付。需 Dashboard Android build 成功後再提供；不可用 Web bundle 代替 APK。


## PeerJS 商家身份自動帶入與 Firebase 掃碼權限（沿用 v4.7；2026-12-06）
- [x] Web／Android「PeerJS 顧客自助點餐」設定頁標示「商家本機帳號」，登入 POS 後直接使用目前 session 的 `storeId` 與 `storeName`，顯示「已綁定：{storeName} ({storeId})」；不讀舊分店身份作商家 ID，不顯示「尚未設定本機分店帳號；請先完成安裝後設定」或要求額外安裝開通設定。只有目前商家 ID 與既有 HQ 配對身分相同時可沿用其配對金鑰。
- [x] Web／Android 前台依 Firebase `stores/{storeId}.enableScan` 決定顧客掃碼點餐授權；HQ 開啟時可切換「啟用顧客菜單與線上送單」，HQ 關閉時鎖定該開關並提示「總部尚未開通掃碼點餐權限」，不得受理顧客新單。商家狀態 listener 應令 HQ 權限切換即時反映。
- [x] 保留 v4.7 樂觀登入、背景 Firebase 驗證／監控及商品數為零才顯示空菜單提示；版本仍標示 v4.7，不改變驗證及離線點餐行為。
- [x] TypeScript、PeerJS／登入權限聚焦與完整測試通過；Web export 成功；Cloudflare ZIP 根目錄含 `index.html` 且 CRC 驗證有效；`git diff --check` 通過。
- [ ] Android APK 只在 Dashboard 實際 build 成功後提供；Web bundle 或舊版 APK 不可冒充本輪 APK。


## 工作台商品區與交接班收據列印修正（2026-12-06）
- [x] 工作台側欄僅保留「商品區」入口；「畫面大小」與「商品設置」移入商品區；移除「稽核紀錄」工作台入口與管理視圖（既有備份欄位保留以相容舊資料）。
- [x] 商品、分類與客製化管理列提供可見勾選框與選中勾號／底色；商品、分類及客製群組旁可逐筆刪除，沿用刪除確認及相關關聯清理。
- [x] 廚房單設置移除重複的分類選擇提示。商品新增／編輯與刪除完成後顯示成功回饋；商品設置、打印機設定與交接班操作維持成功／錯誤提示。
- [x] 打印機管理中，ESC/POS 收據機可設定「打印交接班報表」；此欄位包含在 POS 備份正規化／schema 與印表機 Excel v7 匯入匯出，並相容 v1–v6 舊設定。交班只會使用啟用中的 ESC/POS 收據機、已勾選此功能的設備，不會退回至廚房機／標籤機；未設定時顯示具體設定提示。
- [x] Web 交接班報表以 58／80 mm 版面呼叫瀏覽器系統列印視窗，可選作業系統已安裝的收據機；Android 仍使用原生 ESC/POS bytes bridge。Android 傳輸成功僅表示 bytes 寫入傳輸通道，不代表實際出紙。
- [x] 驗證：`pnpm check` 通過；完整 `pnpm test` 為 61 個測試檔通過、435 passed、1 skipped；印表機 routing／role／Excel／backup 聚焦測試 60/60 通過；`CI=1 pnpm build:web` 成功，靜態匯出根目錄包含 `index.html`。
- [ ] 未執行 Android APK release build：Managed Expo 專案的 Android Personal Use APK 需由 Dashboard 使用者建置；不可在 Sandbox 產出 APK。尚未以 Android 平板／實體 58／80 mm 收據機驗證原生 ESC/POS 實際出紙；Web 系統列印亦待目標瀏覽器與收據機實測。


## v4.8 Firebase 跨網路顧客點餐取代 PeerJS＋Web 58／80mm 收據（2026-12-06）
- [ ] PeerJS 顧客掃碼點餐完整改用固定入口 `https://orangepos.m0931640881.workers.dev/?storeId={storeId}`，可附 `&table=1`；總部 `stores/{storeId}/enableScan === true` 且 POS「啟用顧客菜單與線上送單」開啟時才可送單。Android APK／Web 關閉 QR 視窗後，POS 登入 session 仍於背景監聽線上訂單。
- [ ] 顧客手機跨 4G／5G 或 Wi‑Fi 開啟網址後，讀取 `stores/{storeId}` 與 `store_menus/{storeId}`，確認店家營業中及線上點餐已啟用；提交寫入 `online_orders/{storeId}/{orderId}` 並設 `pending`。POS 依本機最新菜單重驗商品／客製與價格。
- [ ] Web／Android POS 登入後即時監聽 `online_orders/{storeId}`；有效新單提示並冪等匯入本機待處理／出單列表。接單、履約、付款後同步更新 Firebase 狀態；離線 POS、訂單與 `store_menus` 快取／pendingMenuSync 保留。
- [ ] 完整移除 PeerJS、WebRTC host/bridge/plugin/套件、Peer UI、HQ PeerJS 路由／協定／報表及 Peer 專屬死碼／測試；舊同 Wi‑Fi QR 不再生成。先確認 LAN background service 其他用途並保留所需程式。版本標記 v4.8。
- [ ] 系統列印設定增加 Web 58／80mm、「結帳自動列印」及「列印測試單」；使用專用黑白收據 HTML、`@media print` 與 `@page`；不更動 Android 原生 ESC/POS／TSPL；列印失敗不回滾已保存訂單。
- [ ] 保留離線優先登入、每商家本機資料隔離、Firebase 菜單同步與 `saveLocalAccessState` 修復；更新計畫中的過時雲端／Peer 假設及 Android app version／versionCode，執行型別檢查、相關／完整測試、Web build、Peer 引用盤點及 ZIP 根目錄／CRC 檢查。
- [ ] 交付 Web 靜態 ZIP（由使用者自行上傳 Cloudflare，不能稱已部署）。Android APK 只有 Dashboard Android APK build 成功後交付，否則明確回報未產生。RTDB 規則、跨網路真實收單及實體熱感應出紙須分開驗收，不以程式檢查代替。

## Cloudflare Worker + D1 POS 全端架構（2026-12-06；覆寫舊 Firebase／PeerJS 顧客點餐方案）
- [ ] 新增完整 Cloudflare Worker entry point，D1 `DB` binding 名稱固定，使用 `database_name = "pos-db"`；`wrangler.toml` 中 `database_id` 因目前無法查到使用者資料庫 ID 而保留清楚 placeholder，不宣稱已綁定或已部署。Workers Static Assets 指向最新 `web-dist`，`/api/*` 先交 Worker，其餘路由支援 SPA fallback。
- [ ] 提供完整 D1 SQL schema，涵蓋商家帳號／設定、設備 presence、每店完整菜單、線上訂單及索引；密碼只儲存 PBKDF2 雜湊；Bearer token 由 `SESSION_SECRET` 簽章，token／訂單查詢限制商家範圍。
- [ ] Worker 提供登入與商家註冊 API、商家狀態／設備 API、`GET/PUT /api/menu`、`GET/POST /api/orders` 與狀態更新端點。顧客公開菜單不得洩露密碼／訂單；只接受已啟用掃碼及營業狀態的商家菜單；顧客送單在 Worker 端依 D1 最新菜單重新驗證商品、價格、客製群組／選項及數量後寫入 `pending` 訂單，價格由伺服器計算，不信任客戶端價格。
- [ ] `/order`、`?host=`、`?store=`、`?storeId=` 入口優先於員工、店主、分店身份與登入 gate；顧客頁讀 D1 菜單並送出 Worker 訂單，不碰 POS 私人本機資料。
- [ ] 商家登入／註冊背景驗證與狀態監控改呼叫 Worker，登入只讀取／驗證；D1 菜單依店家更新、離線 outbox 先行同步；Web／Android 前台菜單輪詢可在 1–2 秒內更新，線上訂單每 3 秒輪詢後匯入既有掃碼訂單區並沿用提示音、通知、接單／結帳／列印流程。
- [ ] 徹底移除 PeerJS／WebRTC／原生橋接、Peer UI／HQ 路由／協定／專屬報表與套件；保留與 Peer 無關的 LAN、Android 熱感應列印、本機員工／打卡／POS 訂單資料。
- [ ] 驗證型別、Worker API tests、現有 POS tests、Web export、部署 ZIP 結構及 CRC。ZIP 含 Worker、schema、Wrangler 設定、部署說明與最新 `web-dist`；由使用者填入 D1 `database_id`、設定 `SESSION_SECRET` 並自行 Wrangler deploy，不能在缺少 Cloudflare credentials 時宣稱已部署。
- [ ] Android APK 由 Dashboard Android APK build 實際成功後才交付；Sandbox Web export／ZIP 不可替代 APK，未有成功 build result 時明確標示未產生。

## 電子發票與平行 Capacitor Android 殼（2026-12-06）
- [ ] 採使用者確認方案 1：保留 Expo／React Native Android 與現有 Expo printer module；新增獨立 Capacitor Android 殼、移植必要列印 plugin，新增 `.github/workflows/build-android.yml`（Web build → `npx cap sync android` → `./gradlew assembleDebug` → 上傳 `app-debug.apk` Artifact）。不得覆寫 Expo 的 Android 專案或宣稱原生列印模組可直接由 Capacitor 載入。
- [ ] 完成 ECPay／Amego 設定、Worker 安全憑證管理、發票 API、測試開立按鈕、結帳開票及紙本列印；供應商憑證未提供前只能驗證本地格式／加密與模擬錯誤，不能宣稱實際測試或正式開票。
- [ ] 正式證明聯 QR／Code39 只接受服務商實際回傳或依官方必要金鑰正確產生的 payload；ECPay HashKey／HashIV 不能冒充財政部 QR AES key。Amego 官方文件確認測試／正式共用 API URL、測試用測試公司統編與 App Key；回應 QR schema 尚未確認。
- [ ] 保持遠端掃碼點餐暫停，不順帶啟用或部署掃碼服務。

## Android Release v1.0.31 — local login, printer layout and product management (2026-12-06)
- [x] Restore formatter text `payload` on native raster printer jobs; update the 80 mm layout with 48 half-width columns (CJK = 2), right-aligned amounts/time, larger line spacing, per-item kitchen separators, and sold-product quantities/total in handover reports. Focused formatter/bridge tests pass; real printer output remains unverified.
- [x] In 商品管理, use an empty rounded square when unchecked and a solid `#F06423` square with a clear white checkmark when checked; provide 全選／取消全選 and 批量刪除（X 項） controls.
- [x] Hide the duplicate Android Firebase toolbar/notice/footer while preserving Web rendering; remove fixed login/owner-creation waits and retain local PIN verification. No device-measured 0.1-second guarantee is made.
- [x] Set app version `1.0.31` and Android `versionCode 31`; `pnpm check` and the 54 focused tests passed. Removed the old Android build output and `.expo` cache. Expo embed export now succeeds: the 8.4 MB `android/app/src/main/assets/index.android.bundle` contains `1.0.31` and 31 assets were copied; Metro was restarted and recreated a fresh approximately 20 KB runtime directory.
- [ ] Complete full-suite contract-test reconciliation: the latest `pnpm test` reports 392 passed, 12 failed, 1 skipped (405 total). The confirmed `tests/pos.store-revocation.test.ts` failures require Firebase Realtime Database and PeerJS source patterns, which conflict with the current Cloudflare D1/Worker and removed-PeerJS implementation. Inspect remaining failed-file details and migrate outdated contracts rather than restoring the retired architecture or deleting assertions.
- [ ] Build and verify `OrangePOS-v1.0.31-release.apk` through the authorized Dashboard Mobile build action. Do not run `assembleRelease` or `assembleDebug` in Sandbox. The main project contains only `debug.keystore`; an older release key exists outside the project and is not configured for this build. No APK has been produced here.
- [ ] Install on the target tablet and validate real printer output; these hardware acceptance checks have not been performed.

## v1.0.34 local login, 42-cell ESC/POS text and pickup tickets (2026-12-07)
- [x] PIN creation, verification and removal now use AsyncStorage only, salted SHA-256 and local branch-scoped keys. No `expo-secure-store` or PBKDF2 remains in the PIN credential module; malformed credentials fail closed. Existing SecureStore-only v1 credentials are not automatically migrated by this version.
- [x] Receipt/customer, kitchen, shift-report and pickup-ticket output remains native ESC/POS text; no Bitmap/`GS v 0` print path is used. Standard body rows reset to `ESC ! 0x00` / `GS ! 0x00`, proportional `GS ! 0x11` is restricted to emphasized headings, and 80 mm formatting uses 42 half-width cells with CJK full-width characters counted as two.
- [x] Customer receipt source and time are left-aligned; 80 mm item columns are 24/6/8 cells with four remaining cells, settlement columns are 20 and 17 cells. Handover/day report formatter rows use 42-cell text alignment and include product quantities/total. Pickup ticket is the requested minimal sequence (store, dashed line, mode, pickup/table number, dashed line, centered time, dashed line, centered prompt), contains no menu details and ends with cut command.
- [x] Printer Management includes saved checkout auto-print, enabled ESC/POS printer selection and pickup-ticket test print. Ticket job routing honors the selected printer and can share endpoint sequencing with checkout jobs.
- [x] Package, Expo config and Android version are 1.0.34 / versionCode 34. `pnpm check` passed; focused credentials/printer/shift/routing Vitest passed (50/50); `git diff --check` passed. `.github/workflows/build-apk.yml` SHA-256 remains `49fb75f89ce5e1f8b2e57209533720bb703f15be242edd72499edc17ea2f4a34`.
- [ ] Full `pnpm test` currently reports 13 failing assertions, 398 passed and 1 skipped across 4 files (412 total); the focused credential/printer/report/routing suite passes. Failures include the existing source-contract tests under `tests/pos.store-revocation.test.ts` that still expect Firebase/PeerJS code patterns; this task did not rewrite those unrelated contracts.
- [ ] No Gradle/APK build was run in this task. Android tablet login, actual printer encoding/output/cutting, and timing have not been physically verified. GitHub Actions status is pending the source push.


## v1.0.35 授權碼優先登入與店長 PIN／薪資管理（2026-12-07）
- [ ] 保留主機本機離線授權碼公式不變：依「月日 × 星期幾」計算（例如 12 月 7 日星期一：1207 × 1 = 1207）；首次安裝若尚無店名及店主 PIN，畫面只顯示授權碼輸入，不強制要求建立店家資料／店主 PIN。授權成功後直接進入點餐主畫面，提供臨時店主權限並使電子發票、同 Wi‑Fi 掃碼點餐可開啟。
- [ ] 啟動必須等待本機 AsyncStorage／SQLite 完整 hydration 後才判斷路由。未完成店家資訊及店主 PIN 設定時，每次啟動仍要求當日授權碼；在帳號管理儲存店名與 4 位店主 PIN 後，往後啟動直接顯示員工／店主 PIN 登入。授權碼／PIN 驗證成功後先 await 本機 session 寫入再更新全域畫面，0.5 秒內完成；背景 Firebase 同步以非同步 try/catch 處理，遠端 auth／監聽器不得清除已驗證本機 session。
- [ ] 進入員工打卡管理、考勤紀錄或薪資設定先要求店長／店主 4 位 PIN；未設定店主 PIN 時可進入並提示至帳號管理設定。離開相關頁面自動上鎖；未解鎖時員工月薪／時薪、總工時及薪資明細遮蔽為 `****`，不得修改時薪、月薪或打卡時間。員工基本資料新增選填 Email。
- [ ] 新增薪資計算分頁：日期預設本月 1 日至今日，可切換上月或自訂日期；可選員工。配對區間內上下班紀錄，計算出勤天數、總工作時數（四捨五入至 0.1 小時）及每日打卡明細。時薪制以總工時×設定時薪四捨五入至整數；月薪制帶入月薪；可輸入加班費／獎金、請假／其他扣款、備註並即時顯示實發薪資。
- [ ] 「列印薪資單」透過既有 ESC/POS 原生文字 bytes 路徑列印 80 mm／42 格純文字，不得使用 Bitmap／GS v 0。內容含店名、薪資明細標題、期間、員工姓名／工號、計薪方式／單價、出勤天數／工時、基本薪資、獎金／扣款、實發薪資、員工簽收欄與切紙指令。
- [ ] 「發送 Email」預填員工 Email；空白時允許輸入收件者；產生含店名、月份及員工姓名的主旨與完整薪資明細，使用 `mailto:` 開啟郵件 App；若不可用，透過系統分享分享薪資單並提示明細已複製。
- [ ] 更新版本為 1.0.35／Android versionCode 35，更新相關測試；保留 `.github/workflows/build-apk.yml` 原樣，只提交本次必要檔案，完成檢查後推送至私人倉庫 `m0931640881-png/orangepos-v1` 的 `main`。
- [ ] 不在沙盒聲稱已完成平板實機驗收或實體薪資單列印；報告型別檢查、單元測試、原生建置及 GitHub Actions 結果時各自分開說明。

### 使用者補充：功能分別授權、不得常開（覆蓋前述臨時解鎖要求）
- [ ] 授權碼登入只開放基本點餐，不再臨時解鎖電子發票或 Wi‑Fi 掃碼點餐；使用這兩項功能仍須完成其各自既有授權流程。
- [ ] 員工打卡首次使用亦須先完成授權；不得因 POS 本機授權碼登入或臨時店主權限而自動略過。
- [ ] 電子發票、Wi‑Fi 掃碼及員工打卡不得被永久常開或持續繞過授權；每次進入功能均須遵循目前既有的授權狀態／驗證設計，不改寫既有授權碼公式。
- [ ] 上述分別授權要求必須落實為使用者可見的功能鎖定畫面／提示及清楚的授權操作入口，不能只留在開發者待辦或內部提醒；未授權時不得進入功能，授權成功後亦不得由 POS 登入流程自動代開其他功能。

### 最新畫面文字要求（覆蓋先前要求顯示引導提示的條目）
- [ ] 使用者介面不得顯示教學、設定提醒、試用提示或任何操作邏輯說明。授權碼主畫面僅保留輸入授權碼所需控制項；進階模組未授權時僅顯示必要的「需授權」狀態及授權輸入流程，不顯示「請先設定店名／PIN」等引導文案。

## v1.0.36 一機一碼、雙層授權、薪資與 USB 備份還原（2026-12-07）
- [x] 每台平板產生固定 4 位 1000–9999 申請碼：Android 優先使用 `Application.getAndroidId()` 推導；無法取得時產生永久保存於本機的種子碼。申請碼顯示為「申請碼：XXXX」，解除安裝重裝後若 Android ID 可用仍保持不變。主授權公式為 `(MMDD × 星期幾) + 申請碼`（星期一=1…星期日=7）；不得顯示公式或教程。純邏輯申請碼測試通過。
- [x] 電子發票、同 Wi‑Fi 掃碼點餐及員工打卡維持「需授權」鎖定；各自二次授權碼等於原模組日期公式結果加申請碼，驗證視窗顯示申請碼。主授權不得自動開通模組。授權畫面只呈現申請碼、輸入框及必要操作，不顯示公式、教學、試用提醒或設定提示。
- [x] 本機 AsyncStorage hydration 完成後才渲染登入狀態。主授權成功直接到基本 POS，不強制建立商家或 PIN；尚未設定店名與店主 PIN 時重開須再輸入授權碼，完成設定後重開直接進員工／店主 PIN 登入。每次成功先 await 本機 session 寫入再切換狀態；Firebase 僅背景同步且不得清除有效本機登入 session。修正本次程序臨時授權被 Firebase 第二層閘門誤判的路由阻擋；測試涵蓋當次可通行、重開需重驗與設定完成後持續通行。
- [x] 員工打卡模組另需第二次授權，且每次開啟考勤／薪資管理均需店長／店主 4 位 PIN，離頁重鎖；無 PIN 的新機在主授權後可還原備份。未解鎖的工資、工時及薪資明細遮蔽 `****`，禁止更改薪資與打卡時間；員工 Email 為選填資料。
- [x] 薪資計算分頁支援本月、上月、自訂期間與員工選擇，僅配對完整上下班紀錄；顯示出勤日、至 0.1 小時總工時及每日明細。時薪以工時×時薪四捨五入為整數，月薪帶入月薪；可加獎金／加班費、扣款與備註並即時計算實發總額。
- [x] 薪資單走既有 ESC/POS 原生文字 bytes，80mm、42 格、正常比例 `GS ! 0x00`，不得用 Bitmap／`GS v 0`；包含店名、期間、員工姓名／工號、計薪方式／單價、出勤／工時、基本薪資、獎扣、實發薪資、簽收欄與切紙。Email 預填員工地址，空白可輸入，主旨與內文完整；使用 mailto，失敗則複製內文並系統分享。
- [x] 帳號管理／系統設定（先驗證店長 PIN）及交班完成畫面提供 USB 一鍵備份；Android 以 `StorageAccessFramework.requestDirectoryPermissionsAsync()` 選資料夾，不支援時以系統分享替代。輸出 `OrangePOS_Backup_YYYYMMDD_HHmm.json`，含營運資料、員工 PIN 憑證、打卡／薪資及印表機／發票設定，但嚴格排除本機主授權、模組授權及申請碼；備份含 `sourceMachineCode`、`backupId`。
- [x] USB 還原先驗證店長 PIN（全新機通過主授權後可直接還原），新機需先以自身申請碼完成主授權；還原保留新機授權／申請碼，回存其餘資料，記錄已使用的 `backupId` 並拒絕重複還原。
- [x] 隱藏工程師復原通道已接入主授權、各模組二次授權、員工／店主登入、店主 PIN 與 USB 備份／還原 PIN 閘門；登入時選用店主身分。程式碼只保存加鹽 SHA-256 指紋，介面無提示；此為客戶端隱藏捷徑，不是伺服器端安全邊界，仍可被反編譯或修改。
- [x] 更新版本 `1.0.36`、Android versionCode 36；保留 `.github/workflows/build-apk.yml`、原生 ESC/POS 出單機、極簡叫號單與頂欄時鐘。`pnpm check` 通過；本次授權／憑證／USB 聚焦測試 22/22 通過；`git diff --check`、檔案範圍及差異檢視均已完成。
- [ ] 完整 `pnpm test -- --run` 為 66 個測試檔：61 通過、4 個檔案失敗、1 個跳過；413 通過、13 失敗、1 跳過。13 項集中於 printer bridge／store menus／store registration／store revocation 舊 source-contract 測試；對照 `HEAD` 已確認其預期缺失字串在基線亦不存在，尚未完整執行基線整套測試。
- [ ] Android APK build、Android 平板登入流程、USB SAF 與實體 ESC/POS 薪資單／叫號單出紙仍未在本輪實測；JS/TypeScript、自動化測試及 workflow 保持不等同 APK build 或硬體驗收。
- [x] 僅提交本次必要程式、測試與 TODO 檔案；未納入既有 ZIP／`capacitor/`，保留 `origin` 及既有 build workflow，並推送至私人 GitHub `m0931640881-png/orangepos-v1` 的 `main`。
- [x] 提交範圍不含 ZIP 與 `capacitor/`；GitHub `main` 起點已與本地一致，build workflow SHA-256 保持原值 `49fb75f89ce5e1f8b2e57209533720bb703f15be242edd72499edc17ea2f4a34`。

## v1.0.38 店長 PIN 薪資隱私與薪資結算（2026-12-07）
- [x] 員工打卡管理頁提供「輸入店長 PIN 碼解鎖薪資與設定」；設有店主 PIN 時，未通過 PIN 或工程師碼 `88996688` 前遮蔽薪資／工時為 `****`，並鎖定薪資與打卡資料修改；關閉員工打卡視窗後重新上鎖。無店主 PIN 時允許使用。員工 Email 為選填欄位。
- [x] 員工打卡視窗具「打卡紀錄／薪資計算／薪資制度設定」分頁；薪資計算支援本月、上個月、自訂日期區間及員工選擇，只計完整配對打卡；依每班休息扣除後按日累計，8 小時以上使用 1.34／1.67 倍率，顯示出勤日、總／正常／加班時數及每日明細；時薪制依正常工時×時薪、月薪制帶入月薪並加上加班費，再即時計入獎金、扣款與備註顯示實發薪資。
- [x] 薪資單使用現有原生 ESC/POS 文字 bytes bridge，80mm／42 格／`GS ! 0x00`，不使用點陣列印且無 `ESC M`；內容含店名、標題、結算區間、員工／工號、計薪方式、工時／加班、底薪、加班費、獎金、扣款、實發薪資、簽收欄，尾端四行走紙並輸出 `GS V 66 0`。
- [x] 薪資 Email 以員工 Email 預填；未填時可輸入收件者，主旨及內文包含完整薪資和每日打卡明細；使用 `mailto:`，失敗時複製內文並呼叫系統分享。
- [ ] 主畫面時鐘右側 `paddingRight: 16`。更新 package／Expo／Android 版本為 `1.0.38`、`versionCode 38`，保留 build workflow、授權流程、分類排序與原生傳輸模組。
- [x] `pnpm check` 與薪資／打卡聚焦測試通過（5 個測試檔、22 項）；原生列印聚焦測試 50 項通過，未修改的 `pos.printer-bridge-payload.test.ts` 有 1 項既有 payload 欄位期待不符。全套 `pnpm test`：60 檔通過、1 檔略過、5 檔失敗，429 項中 17 項失敗（含既有 store-revocation source-contract 與 printer bridge 測試）；`git diff --check` 通過。工作流程 SHA-256 維持 `49fb75f89ce5e1f8b2e57209533720bb703f15be242edd72499edc17ea2f4a34`；受保護 workflow、原生傳輸模組、授權、分類排序均未修改；本次僅 stage 9 個必要追蹤檔案，並保留未追蹤的使用者資料。
- [ ] 未在實體 Android 平板與藍牙／USB／網路印表機上做端到端打卡、寄信或實際出紙驗證。


## v1.0.46 內用免印與 USB 備份／業務匯出（2026-12-08）
- [x] 新增兩個獨立、預設關閉的內用免印偏好並保存至 POS 本機狀態及 JSON 備份 schema v38；只在結帳自動派送時略過指定內用叫號單或 TSPL 標籤，不改收據／廚房工作單、非內用訂單及手動補印路徑。免印純函式有回歸測試。
- [x] USB 整機 JSON 備份接線在輸出前讀取完整 SQLite／Web 歷史訂單表，包含未結 QR 訂單；若 Web 訂單索引對應明細遺失則停止產生不完整備份。沿用既有 USB SAF 備份／還原、機器授權保留與本機授權排除規則；歷史訂單及舊版 schema 相容性有聚焦測試。
- [x] 菜單、薪資、銷售明細及日／月營收 CSV 使用共用 Android SAF 目錄選取與 UTF-8 BOM 編碼；商品原生 `.xlsx` 匯出亦改為 SAF 二進位寫入。原有商品 `.xlsx/.csv` 文件選取匯入解析流程未更動。Base64 padding／任意 binary bytes 有單元測試。
- [x] 更新 package／Expo／Android 版本為 `1.0.46`、Android `versionCode 46`，帳號管理顯示同步；`.github/workflows/build-apk.yml` 與 `modules/orangepos-printer` 零差異。
- [x] 驗證：`npx tsc --noEmit` 通過；7 組本次聚焦測試共 67 項通過；`git diff --check` 通過。未執行舊 Firebase 測試。
- [ ] 本輪未執行 Android／Gradle／EAS APK 編譯，亦未在 Android 平板／USB 隨身碟、印表機實機驗證 SAF 目錄選擇、實際檔案寫入／還原及出紙；自動化測試不代表 APK 或硬體驗收。


## v1.0.46 交班出勤快照與 USB 雙檔備份（2026-12-08）
- [x] 交班結算自動擷取班段內員工姓名與上／下班時間；未下班者於交班時凍結為交班時間，無交班時間的開放紀錄顯示「值班中」。交班 UI 可補充／修改，手動快照會寫入交班記錄及 JSON 備份。
- [x] 交班／日結 80mm ESC/POS 出勤區塊與日報 CSV 均輸出姓名及上下班時間；交班 email 正文及既有工作簿出勤工作表同步顯示。日報 CSV 以人工交班快照覆蓋相同員工自動列，保留其他出勤及逐筆交易，並由共用 encoder 加上 UTF-8 BOM。
- [x] 交班備份模式記憶「USB＋Email」／「僅 USB」選擇；JSON 與日報 CSV 共用一次 SAF 資料夾授權並按指定檔名寫入。雙檔寫入／Email 嘗試結果會在登出前明確提示；取消 SAF 或備份失敗會保留登入並可重試，略過備份直接登出仍保留。Email Composer 僅在兩個附件均快取成功時開啟，否則安全降級系統分享／Web 分享與下載／mailto。
- [x] 更新 POS 主畫面品牌副標至 v1.0.46；版本維持 package／Expo 1.0.46 與 Android versionCode 46。未更動內用免印開關、授權與分類排序功能。
- [x] 驗證：`npx tsc --noEmit` 通過；交班出勤、Email fallback／正文、日報 CSV、交班 formatter、JSON 備份共 5 個聚焦測試檔 67 項通過；`git diff --check` 通過。未執行舊 Firebase 測試。
- [ ] 本輪未執行 Android／Gradle／EAS APK 編譯，未在 Android POS、郵件 App、USB 隨身碟／SAF 或實體印表機實機驗證；自動化檢查不代表 APK、SAF 寫入、郵件投遞或實際出紙已驗收。
