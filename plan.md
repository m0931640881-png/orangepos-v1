# 橘點 POS 行動收銀台｜實作方案

## 產品目標與範圍

以使用者提供的兩張 POS／收銀參考畫面為視覺方向，將固定 Expo Mobile 範本改造成繁體中文橫向收銀工作台。核心點餐操作集中在單一畫面：左側購物車與應收金額，右側分類與商品；主畫面不整頁捲動，只有商品格可獨立上下滑動。付款、客製與管理功能以同畫面覆蓋式面板呈現，避免在點餐時離開工作台。所有 POS 業務資料只存在本機 SQLite 與裝置私有檔案，不接金流服務、不進行雲端同步或雲端備份；現金與人工輸入的組合支付完成後保存於裝置。

## 實作方式

沿用既有 Expo Router、React Native、TypeScript 與 NativeWind，不替換固定 Mobile 範本、不新增登入流程或雲端訂單 API。以 `expo-sqlite` 建立 App 裝置端資料庫，於 SQLite 保存商品、分類、客製群組與選項、桌號、訂單、付款明細及點餐偏好；啟動時建立本機資料表並載入範例資料（僅在空資料庫首次執行）。商品圖片由相簿選取，複製到 App 私有文件目錄後，SQLite 只保存本機檔案 URI。新增 Expo Image Picker 與 Expo File System 所需相容套件。所有 POS 業務資料寫入本機資料存取層，不送往雲端 API、Managed Database 或其他雲端服務，也不提供雲端同步。另由 Android 收銀平板在 POS 前景運作時提供同 Wi‑Fi 顧客下單的本機 LAN HTTP 服務。

Mobile 固定範本會啟用受管控的伺服器與資料庫資源；這是平台初始化設定。本 POS 不將其作為業務資料儲存，不連線執行 POS 資料寫入，且不得將本機資料同步到該資源。所有商品、圖片、客製設定及訂單紀錄均留在使用者裝置。

`app.config.ts` 將應用方向設定為橫向並更新品牌圖示，但保留範本產生的 appSlug、scheme、iOS／Android bundle identifiers 及所有平台必要設定。主路由為單一工作台；客製、付款、管理、訂單紀錄均為工作台內的模態或覆蓋面板，不增加可整頁捲動的第二個工作畫面。根佈局保留範本的安全區、Expo Router、tRPC 與必要 Provider。

### 主要互動與資料規則

- 工作台初次載入時管理入口收合；頂部左上角在店名旁顯示比原版尺寸更大、對比更高、具足夠點按區域的「工作台」按鈕；點選後從左側展開可垂直捲動的商品、分類、客製、桌號、訂單、交接班及帳號管理入口，商家資料與資料備份／還原集中於帳號管理。
- 商品工作區固定四欄，畫面密度以七列為目標；商品區使用自身的垂直捲動區，頁面外框與購物車不隨商品清單捲動。分類列位於商品格上方並固定於商品區內。
- 工作台「商品管理」提供商品圖片顯示／隱藏及商品字級小／中／大設定；點餐商品區不顯示設定入口。偏好保存於本機 POS 狀態，重啟後沿用並納入版本化 JSON 備份，舊資料缺少時採用顯示圖片與中字級。
- 點商品圖片開啟客製面板；點商品文字直接加入購物車。若商品必選群組尚無預設值，快速加入先帶入該群組第一個選項，之後仍可從購物車進入客製修改。
- 客製群組具必選／非必選與單選／多選設定。建立或編輯客製群組時，先選分類，再只顯示該分類商品供勾選；提供作用於目前分類的「全選／取消全選」按鈕，切換分類時保留其他分類已勾選項目。儲存後同步更新所選商品的客製群組關聯，取消不保存。商品編輯仍可調整客製群組。選取客製項目以橘色反白呈現；單選至多一項，多選可選多項並逐項調整份數。加價按已選份數乘算並顯示於客製摘要、購物車、應收及訂單明細。必選群組未選項時，客製確認不可完成。
- 購物車品項可再次進入同一客製面板編輯；確認時更新原行而不是直接多加一行。若編輯後與另一商品及客製內容完全相同，合併為同一商品行並累加數量。
- 商品、分類、客製群組／選項及桌號均可建立、修改或移除；商品管理提供「販售中／已售完」開關，停賣商品不出現在 POS 點餐格及顧客 QR 菜單，恢復販售後重新顯示；編輯其他商品欄位須保留原販售狀態，切換不刪除購物車內容或既有訂單。客製群組可套用到指定商品。內用可不選桌號；外帶與內用皆可建立／設定取餐牌號。
- 付款面板呈現購物車明細、牌號、訂單型態、電話訂單電話、應收、實收與找零、組合支付／現金控制和大型數字鍵盤；標準鍵盤依 1–9、清除／0／刪除排列；移除固定加額面額快捷鍵，提供「剛好收款」及「收 NT$1,000」快捷操作，按後實收及找零均依應收自動計算。電話訂單必須輸入電話，內用／外帶／電話各自使用獨立遞增流水牌號。實收欄位預設自動帶入尚未支付的應收金額；使用者輸入第一個數字時覆蓋預填值，後續數字照常追加，組合支付每次新增付款後自動帶入剩餘應收。只有付款合計足額才可完成，完成時建立本機訂單紀錄。
- 銷售單據頁提供全部、待接單、已接單、已結帳、已反結帳、已退貨狀態篩選；已付款新單列為已結帳，舊訂單沒有狀態時按已結帳處理。所有 QR 來源且仍為「待接單」或「已接單」的未收款訂單只出現在獨立「掃碼訂單」區，不列入銷售單據；人工收款完成的同一 QR 訂單保留在銷售單據作為歷史銷售紀錄。單據卡片顯示訂單日期、型態、牌號、商品明細與金額；可檢視完整詳情及付款紀錄。反結帳須確認，只在本機更新狀態並追加狀態歷程。退貨改為選擇單一商品行並確認退回該行尚未退回的數量，保存商品行退貨事件與時間；只在全部商品行退完時將單據標記「已退貨」，原訂單與付款資料保留，不呼叫外部退款。單據預覽只供檢視，不觸發列印。
- 商品管理支援從相簿選取圖片並保存到本機；預設商品以簡潔圖示／圖案提供可辨識的示例資料。POS 的商品、設定及訂單資料只寫入本機 SQLite，不上傳、同步或備份至雲端。

### 交接班營收與 Excel 郵件

- 交接班入口位於工作台側欄，可切換日、月、年報表；日報可用月曆直接選取日期，月報可選年份與月份，年報可選年份，並保留上一期／下一期導覽；所有查詢日期區間按裝置本地日曆時間切分，依本機 `orders`、訂單狀態歷程及品項退貨事件計算，不呼叫雲端 API。
- 報表至少顯示銷售金額、已結帳訂單數量、商品銷售數量、反結帳金額；另將品項退貨金額與淨營收獨立列出。銷售依訂單 `createdAt` 歸日／月／年；反結帳依「已反結帳」狀態歷程時間計入，反結帳金額扣除反結帳前已退品項的金額；品項退貨依 `returnedAt` 計入，避免退款與反結帳重複扣除。舊版缺狀態的訂單仍按已結帳處理；`payments` 不作為銷售額加總來源。
- 交接班採單一「交班並寄送 Excel」操作：先將交班時間可靠寫入本機，再封存交班前報表與本班淨營收為真正 `.xlsx`，並開啟原生郵件草稿或 Web 系統檔案分享；寄出仍由使用者確認。Web 不支援檔案分享時下載 `.xlsx` 並開啟預填收件人的郵件草稿，需手動附檔。POS 不透過自有伺服器上傳或自動寄送訂單資料。
- 只有明確執行「交班並寄送 Excel」才增加本機交班記錄；瀏覽、匯出不增加次數。日／月／年報表依本地記錄時間統計次數，並於畫面與 Excel 顯示次數及記錄時間。最近交班時間作為新班起算點，交班後本班金額為零起算；原訂單與日／月／年歷史報表均保留，不刪除交易。
- 本機保存固定兩組可編輯收件人地址，兩組初始為空；每組支援以逗號、分號或換行分隔多個地址。收件人與交接班記錄保存在現有 SQLite 狀態 JSON，並納入本機備份 v6；匯入 v1–v5 備份時自動補上缺少的商家資料、兩組空白收件人及空白交接班記錄。

### 銷售單據日期查詢與 Excel 郵件

- 銷售單據依訂單 `createdAt` 的裝置本地日期篩選，起日與迄日皆納入；預設查詢當月與前兩個月，並可直接從日期選擇器調整起迄日。查詢區間最多三個月且不可選未來日期；狀態篩選與日期範圍合併套用，畫面顯示日期命中筆數與目前狀態篩選筆數。
- 使用者可將目前日期及狀態篩選結果產生真正 `.xlsx` 活頁簿，內容包含查詢區間、狀態條件、單據筆數與金額摘要、銷售單據欄位及商品／客製明細、退貨數量。匯出不修改或刪除原始訂單。
- 使用交接班已保存的兩組本機 Email 收件設定，使用者選擇一組後按一次「產生 Excel、保存本機並寄送 Email」。原生 App 保存至 App 文件區並以郵件撰寫器附加檔案；如撰寫器不可用，改用系統分享並提示手動輸入收件地址。Web 下載 `.xlsx` 至裝置，優先開啟檔案分享並在分享文字及提示中列出需手動填入的收件地址；若瀏覽器不支援附檔分享則開啟已預填收件人的郵件草稿並明確提示手動附檔。
- Email 只由郵件 App／系統分享建立草稿或交由使用者確認寄送；不由 POS 自動寄信，不宣稱郵件已投遞。POS 訂單資料維持本機儲存、不上傳雲端；空白或格式錯誤的所選收件組會先提示並跳過郵件流程，但仍產生及保存／下載 Excel。

### 商品目錄 Excel 匯入與匯出

- 商品管理提供商品目錄 `.xlsx` 匯入與匯出，工作表欄位固定為「分類、商品、金額」，匯出現有商品全部列出分類名稱、商品名稱與價格。
- 匯入先驗證工作表欄名、分類／商品名稱、非負金額及重複資料；採非破壞性合併：相同分類與商品名稱只更新價格，新分類與商品會建立，Excel 未列出的商品不刪除。匯入前由使用者確認，完成後將分類與商品一併保存到本機 SQLite；不呼叫雲端服務。
- 原生匯出檔保存於 App 文件區並可交由系統分享；Web 下載 Excel 至裝置。匯入透過系統檔案選擇器選取 Excel 檔。

## 設計方向

### 設計運動

臺灣在地小店櫃檯的實用 POS 美學：保留參考圖中飽和橘色導覽與收銀動線，搭配溫暖米白底色，讓密集操作仍清楚、親切。

### 核心原則

1. 單畫面完成：將點餐、查看應收與前往收銀放在同一個工作台，避免不必要的路由切換。
2. 明確優先次序：商品、付款與管理入口有固定位置；金額、選取狀態與必選提示一眼可辨。
3. 緊湊但可觸控：以橫向滿版和緊湊商品卡容納店務資訊，主要動作保持足夠點按面積。
4. 離線可用：點餐、修改與已完成訂單在本機立即保存，不依賴網路付款或伺服器往返。

### 色彩與版面

暖米白作為大面積工作底色，象牙白承載卡片與表單；橘紅是品牌識別與主要行動色，深炭灰用於文字與高對比數字，輔以淡杏色和柔和灰線分區。橘色只用在選中分類、主按鈕、價格重點與已選客製，避免整個工作區過度刺眼。

採固定橫向主框架：上方橘色品牌列與商品區上方分類列；左側約四分之一為購物車、用餐型態和應收；右側為四欄商品格及獨立捲動。付款以深色數字鍵盤區和明亮的收款摘要區形成視覺分層。管理與客製使用同一套卡片、標籤與橘色選取狀態。手機橫向尺寸不足時，縮小卡片資訊密度與邊距，仍不讓整頁出現捲動。

### 標誌、字體與動效

標誌概念為橘色圓角方塊中的碗筷／餐具幾何記號；製作一組一致的應用啟動圖示與品牌圖形。採用系統繁體中文字體，粗體用於商品名與重要金額，次級描述使用中灰；貨幣統一以「NT$」及千分位格式呈現。操作回饋以短促淡入、輕微縮放和選中底色變化為主，模態開關快速完成，不使用妨礙收銀節奏的長動畫。

### 品牌個性與語氣

品牌定位：給小型餐飲店使用、以離線優先與快速點餐見長的橫向 POS。個性：俐落、親切、可靠。微文案短而明確，例如「目前點餐」「前往收銀」「已加入訂單」「必選一項才能確認」。

## 專案結構

- `app/(tabs)/index.tsx`：唯一工作台入口，持有當前分類、覆蓋面板及選取商品狀態。
- `app/(tabs)/_layout.tsx`：以無底部分頁的單畫面 Stack 呈現工作台，保留 Expo Router 路由結構。
- `components/pos/`：主導覽列、商品格／卡片、購物車、客製面板、收銀面板及管理面板等 UI 區塊。
- `components/pos/SalesDocuments.tsx`、`components/pos/DateRangePicker.tsx`：銷售單據狀態與日期篩選、結果匯出及本地日期選擇器。
- `lib/pos/product-catalog-spreadsheet.ts`：商品分類／名稱／金額工作表生成、Excel 欄位驗證、商品目錄匯入合併及本機檔案交換。
- `components/pos/HandoverReport.tsx`：本地日／月／年交接班摘要、兩組收件人設定與 Excel 寄送操作。
- `components/pos/EmployeeAttendancePanel.tsx`、`components/pos/DateRangePicker.tsx`：員工名冊與上下班打卡，以及人工設定全員工工時報表起訖日期。
- `lib/pos/attendance-report.ts`、`lib/pos/attendance-workbook.ts`：按本地打卡日篩選班次、計算日／月工時並在本機產生多員工 Excel。
- `lib/pos/attendance-email-content.ts`、`lib/pos/attendance-email.native.ts`、`lib/pos/attendance-email.web.ts`：按明確報表操作建立原生 Excel 附件草稿或 Web 下載與手動附檔郵件草稿，可選單一或兩組收件地址；下班打卡不呼叫郵件模組。
- `hooks/use-pos-store.ts`：讀寫 POS 本機狀態、集中處理商品／客製／購物車／付款／訂單更新。
- `lib/pos/types.ts`：分類、商品、客製群組、桌號、購物車行、內用／外帶／電話訂單型別與電話、流水牌號、銷售狀態及狀態歷程。
- `lib/pos/revenue.ts`：依本機日曆期間彙總銷售、訂單數、商品件數、反結帳、品項退貨與淨營收，並產生事件明細。
- `lib/pos/handover-email.native.ts`、`lib/pos/handover-email.web.ts`：原生郵件附件撰寫及 Web Excel 下載／郵件草稿 fallback。
- `lib/pos/handover-workbook.ts`：於本機產生含摘要、交易事件及交接班紀錄工作表的 `.xlsx` 活頁簿。
- `lib/pos/sales-documents-query.ts`、`lib/pos/sales-documents-workbook.ts`：本機日期範圍及三個月上限、銷售單據查詢、Excel 摘要與明細活頁簿。
- `lib/pos/sales-documents-email.native.ts`、`lib/pos/sales-documents-email.web.ts`：銷售單據 Excel 的本機保存、郵件附件與系統分享／Web 下載 fallback。
- `lib/pos/seed.ts`：初始分類、範例商品與常用客製選項。
- `lib/pos/database.ts`：SQLite schema、首次初始化、型別化查詢與交易；所有 POS 業務資料均寫入裝置本機資料庫。
- `lib/pos/storage.ts`：SQLite 載入與持久化及本機圖片檔案管理；圖片 URI 指向 App 私有文件目錄。
- `assets/images/`：品牌啟動圖示、Android 適配圖示、splash 與 favicon。

## 約束與交付

保留 Expo Mobile 固定 8081 Metro 與 3000 API 埠及平台啟動方式；POS 業務資料只用本機 SQLite 和裝置私有檔案，不將任何業務資料寫入雲端資料庫或 API，也不做雲端同步。平板上的本機 LAN 點餐 API 只提供菜單並把顧客訂單送入同一台裝置的待接單佇列，不是雲端中介；固定範本的平台後端／資料庫資源不作為 POS 資料來源。此範圍提供可操作的人工付款登記，不包含外部刷卡／電子支付閘道。完成後執行 TypeScript 檢查、相關單元測試及建置檢查，再依 WebDev 專案規範保存版本。


## 本機 JSON 備份與還原

工作台側欄以「帳號管理」集中商家基本資料與資料備份／還原；此管理頁是本機 POS 設定，不新增登入、雲端帳號或資料同步。商家名稱、聯絡人、電話、Email、地址及統一編號保存於本機 POS 狀態。JSON 還原備份採固定 `format` 與 `version` 欄位，保存商家基本資料、訂單狀態／歷程、兩組收件人地址、交接班記錄、商品圖片／字級偏好及完整 POS 訂單資料，並相容讀取舊版；商品圖片內容以 Base64 data URI 納入，避免還原到另一裝置時圖片 URI 懸空。匯入舊版缺少商家欄位時補上空白資料。Android 帳號管理的一鍵備份必須先透過 Storage Access Framework 請使用者選取裝置內部共用儲存位置，在該位置建立檔案管理員可找到的「橘點POS」資料夾，將具時間戳記的 JSON 實際寫入該資料夾，並在本機保存 SAF 目錄 URI 以延續使用授權；往後直接沿用，若授權失效則重新請使用者選擇。首次選擇取消或保存失敗時明確回報未保存且不開啟郵件／分享。只有本機資料夾寫入成功後才以暫存副本附於郵件草稿／系統分享；取消郵件／分享不會刪除已保存的 JSON，寄出仍由使用者確認。Web 將檔案下載至裝置並沿用目前的郵件／分享 fallback。匯入先限制檔案大小並驗證版本、欄位與圖片格式，經使用者明確確認後，才建立本機圖片並以 SQLite 交易取代資料；任何格式驗證或資料庫交易失敗，都不清除現有 POS 資料。功能不呼叫雲端 API、不做背景同步。


## 儲存平台界線

原生 iOS／Android App 使用 `expo-sqlite` 建立裝置端 SQLite 資料庫，商品圖片複製至 App 私有文件目錄；Android `allowBackup` 關閉，iOS App 文件目錄於啟動時標記為排除 iCloud 備份。收件人設定也跟隨現有本機狀態 JSON 保存。Excel 活頁簿在裝置／瀏覽器本機產生；使用者選擇寄送後才交由自己的郵件程式處理，不由 POS 後端代寄。POS 畫面不呼叫 Starter 的雲端資料庫或 API。由於 Expo Preview 在瀏覽器端不提供相同的原生 SQLite 原生模組，Web Preview 以瀏覽器 `localStorage` 作為僅在該瀏覽器設定檔中有效的本機預覽儲存；此 Web 預覽資料不會同步至裝置 SQLite 或雲端服務。原生版裝置照片寫入行為需在具備相簿權限的真機 Expo Go／原生建置上使用。

## 同 Wi‑Fi 自助掃碼點餐（2026-11-26）

- **服務範圍**：Android 收銀平板是唯一店內主機；顧客手機必須連到能互通的同一 Wi‑Fi。使用 `react-native-tcp-socket` 在裝置上監聽 `0.0.0.0:8765`，提供手機版顧客頁、`GET /api/menu` 與 `POST /api/orders`。不呼叫雲端 API／資料庫，不開遠端下單，不做 LINE 通知，也不提供管理 API。
- **啟停、背景服務與網路**：員工登入後須在 App 前景手動啟動／停止本機服務。Android 以原生前景服務維持同 Wi‑Fi TCP listener；POS 切到背景時服務持續運作並顯示常駐通知，提醒本機掃碼點餐仍在接收訂單。回到前景時檢查 TCP listener 的 listening 狀態並輔以套件 JS task 旗標；後者不是 Android 原生 Service 存活查詢，不能作為原生服務存活保證。此前景服務須由 App 前景啟動且必須顯示使用者可見通知；前景服務類型、權限與背景啟動限制依 [Android 前景服務文件](https://developer.android.com/develop/background-work/services/foreground-services)、[Android 前景服務類型文件](https://developer.android.com/develop/background-work/services/fgs/service-types) 與 [Android 背景限制文件](https://developer.android.com/about/versions/oreo/background)，套件與原生安裝方式依 [react-native-background-actions](https://github.com/Rapsssito/react-native-background-actions) 及其 [安裝說明](https://github.com/Rapsssito/react-native-background-actions/blob/master/INSTALL.md)，Expo Manifest 注入依 [Expo config plugins](https://docs.expo.dev/config-plugins/introduction/)。此能力須在含原生模組的 Android 自訂建置使用，不適用 Web Preview、Expo Go 或 iOS。使用者停止服務、系統強制停止／關閉 App、裝置重啟、Wi‑Fi 中斷或白牌廠商省電策略終止程序後，不保證自動恢復；實機仍須驗證背景接單與鎖屏情境。Android 原生端以 Expo Network 取得並限制為 RFC1918 私有 IPv4；Web Preview 與 iOS 均明確回報不支援，不查詢第三方公網 IP。工作台顯示當前區網位址並可重新讀取；為避免 DHCP 改址使 QR 失效，須提醒使用者在路由器保留平板 IP。
- **QR 與顧客流程**：為已建立桌號顯示內用 QR，另提供外帶 QR；連結只帶模式及必要桌號，不放管理密鑰或顧客個資。管理面板提供一次輸出外帶與全部桌邊標籤的操作：原生 App 以本機 SVG 生成 A4 PDF，再開系統分享供儲存或列印；Web 以標籤專用瀏覽器列印視窗處理，可另存 PDF，不列印 POS 管理畫面。顧客頁讀取本機菜單、選商品／客製與數量、送出後提示「下單後請至櫃檯結帳」。不向顧客頁輸出商品本機圖片 URI，停用商品不可下單。
- **資料驗證**：顧客只傳商品與客製識別碼、數量、桌號／模式及備註；收銀 App 依 SQLite 菜單重新驗證商品、商品－客製群組關聯、必選／單選／多選規則與數量限制，並重新計算價格，不信任客戶端價格。使用 client idempotency key 阻止瀏覽器重送建立重複訂單。
- **掃碼訂單佇列與收銀**：下單後以「待接單」狀態及歷程寫入本機 SQLite，並納入 JSON 備份 v14；仍相容匯入 v1–v13。LAN QR 與 PeerJS 顧客訂單均在本機持久化成功後自動開啟「掃碼訂單」面板；自動導頁不會接單或載入購物車，待接單仍須店員按「接單並載入收銀」，已接單可「恢復收銀車」。PeerJS 面板在掃碼訂單面板開啟期間保持掛載但隱藏，避免導頁中斷主機連線及客人送單成功回覆。工作台獨立「掃碼訂單」區集中顯示所有 QR 未收款訂單；銷售單據排除 QR 的待接單／已接單狀態，但人工收款完成的 QR 訂單仍列在銷售單據及其查詢／匯出歷史。接單只將同一單更新為「已接單」並把品項、客製內容帶入現有人工收銀購物車；若購物車非空，必須先完成收銀或清空，不可覆蓋。App 重啟後可在掃碼訂單區恢復已接單單據。接單不表示付款；只有人工收款成功才更新同一單為「已結帳」並記錄付款，不另建銷售單或提前計入營收。
- **專案結構**：`lib/pos/lan-order-server.android.ts` 管理 Android TCP listener，`.ios.ts` 與一般 `.ts` 分別明確回報 iOS／Web 不支援；`lib/pos/lan-order-background.android.ts` 以 Android 前景服務包住 TCP listener 並維持常駐狀態通知；Expo config plugin 宣告該原生服務與必要權限；`lib/pos/customer-order-page.ts` 提供同源本機顧客 HTML；`lib/pos/qr-order.ts` 驗證送單、重算金額、去重、接單與原單人工結帳；`lib/pos/lan-order-server.types.ts` 保存跨平台服務契約與私有 IPv4 驗證；`lib/pos/qr-label-html.ts` 由 QR 矩陣建立可列印 SVG 標籤頁，`lib/pos/qr-label-export.ts` 管理 PDF 分享、原生列印及 Web 列印 fallback；`components/pos/QrOrderingPanel.tsx` 管理啟停、IP、QR、標籤輸出與限制提示；`components/pos/QrOrders.tsx` 顯示待接單／已接單的 QR 未收款佇列與接單／恢復收銀操作；`components/pos/SalesDocuments.tsx` 管理已完成銷售單據、歷史查詢與匯出；`lib/pos/types.ts`、`database.ts`、`backup.ts` 擴充訂單來源、持久化及 v14 備份；`app/(tabs)/index.tsx` 串接 Android 前景服務生命週期、掃碼訂單入口、購物車隔離與既有人工收銀。
- **建置與驗證邊界**：TCP 原生模組不屬 Expo Go 能力，須由 Dashboard 產生含原生模組的 Android 自訂建置；Sandbox 不執行 Android release build。平板品牌／完整型號未知，Android 7 安裝、ABI、同 Wi‑Fi 可達性、路由器 client isolation、背景／鎖屏及長時間多筆接單，均須在實際白牌平板與店內路由器端到端測試後才能確認。


## 打印機管理重做、連線設定與 ESC/POS 相容性

重做 `components/pos/PrinterManagement.tsx` 的設備管理區，保留「小票／電子發票、廚房分流、標籤」業務設定，但把設備編輯流程改成清楚的連線方式、機型選擇及各連線方式專屬欄位。編輯設備依附圖採直向表單順序：名稱、可捲動的機型選擇、連線介面、該介面專屬欄位、紙張寬度及儲存設定；沿用 POS 米色／橘色視覺。每台設備提供刪除按鈕，使用者確認後移除設備、清除小票／標籤指派並移除該設備所屬的廚房分流路由；不自動改派到其他設備，且允許本機設備清單為空。機型選擇器提供常見機型、手動標記 ESC/POS（需自行核對）及其他／手動輸入；清單只是設定捷徑，不代表完成驅動適配或相容認證。小票、廚房及標籤模組均移除既有印表機選擇列；小票／標籤透過新增按鈕建立並自動指派設備，廚房的新增入口建立設備及一條新分流路由。

每台設備可選 USB、藍牙（Android Bluetooth Classic／SPP）或網口。網口顯示 IP 欄位，要求 IPv4 格式驗證；TCP 埠預設 9100 並保留自訂能力。藍牙以「藍牙打印機」欄位及搜尋按鈕操作，使用 `react-native-bluetooth-classic` Android 原生 API 搜尋附近裝置，讓使用者確認並選取名稱／位址；Android 執行時請求所需權限。使用 Expo config plugin 加入 Android 新舊版權限。原生模組及權限修改必須進入 Android 自訂開發／發佈建置；Web Preview／Expo Go 未包含該原生模組時須明確顯示無法掃描，不可模擬掃描成功。Classic 掃描列出附近藍牙裝置，不保證能識別其用途；BLE-only 機型不在此實作範圍。USB 欄位在尚未實作 Android USB Host 搜尋時須清楚顯示無可選設備及未支援搜尋，不可宣稱已列出或連線。

每台設備保存未確認、Epson ePOS-Print、ESC/POS、TSPL 或廠商專屬指令集，並保留既有紙寬設定；標籤尺寸 35×25／40×30 mm 由標籤模組指定。新增協定值時同步更新本機 `PrinterSettings` 正規化與版本化 JSON 備份驗證，舊備份仍可匯入。設備名稱、型號、介面識別、IP、藍牙位址、紙寬及指令集只保存於本機，不送往 POS 雲端服務。

Android USB Host 使用本地 Expo Module：列舉已接入的 USB 裝置、對單台裝置申請 Android 權限，並透過印表機 bulk OUT endpoint 傳送位元組。Android 7.1 平板需在含原生模組的自訂建置中運作；Web／Expo Go 明確不支援。USB 列舉、權限取得、資料傳送及實際出紙分成不同狀態，不以找到裝置或取得權限表示已連線或已列印。GP-2120TU 的官方規格確認 USB Type‑B、TSPL 與 ESC/POS；XP‑200B 官方規格確認標配 USB，但藍牙、網口與 Wi‑Fi 為選配，須依使用者實際版本確認。不得承諾未列入測試矩陣的「所有芯燁機型」都相容。

Bluetooth Classic discovery 保留既有搜尋，新增 SPP 連線及 raw bytes 輸出；掃描到的裝置仍須人工確認，BLE-only 不在支援範圍。網口保留手動輸入 RFC1918 私有 IPv4，另掃描同一區域網路常用列印服務埠以列出候選端點；開啟 TCP 埠只表示候選，不等於已辨識為打印機，須經協定探測或測試列印確認。候選搜尋範圍與逾時需受限，不可掃描公網。

標籤列印以使用者設定的 35×25／40×30 mm 尺寸、商品 `printLabel` 開關及商品數量產生實際標籤命令；每種命令只發送到明確選定且傳輸可用的設備。GP-2120TU 以原廠列明的 TSPL 作標籤目標，XP‑200B 先依其實際版本的手冊／自檢頁核對標籤模式與命令，未確認時不得假報成功。收據／廚房使用已選設備相符的 ESC/POS 或 Epson ePOS 傳輸。結帳後任何傳輸錯誤均需顯示實際結果，不可影響本機訂單保存，也不可把資料送出或設備回覆誤說成實體出紙成功。

型號證據：佳博 GP-2120TU 官方頁列 TSPL、ESC/POS、USB 2.0 Type‑B 與 25–60 mm 耗材；芯烨 XP‑200B 官方頁列標籤／票據雙模式、USB 標配及藍牙／網口／Wi‑Fi 選配。其原廠資料未足以確認使用者手上 XP‑200B 選配接口和型號專屬命令，因此需核對自檢頁／銘牌。EPSON TM‑m30 的完整型號、網路介面及 IP 仍待提供；既有 ePOS 網路路徑不得推論為 USB／藍牙支援。測試／驗收須在 CK‑710 Android 7.1、實際 USB OTG 線與印表機上執行；Sandbox 不執行 Android release build，也不把程式檢查當作硬體驗收。

資料型別與相容性由 `lib/pos/types.ts` 正規化，`lib/pos/backup.ts` 驗證備份。藍牙及網路搜尋依平台分離，Android USB 實作由本地 Expo Module 提供；Web 端保持明確的 unsupported stub。單元測試覆蓋模型能力、標籤尺寸命令、網路私有 IP 範圍、候選端點及舊備份預設值；實際驅動、字元編碼、USB 端點與紙張校正仍須以實機驗證。


## Android RawBT 收據橋接（2026-11-30）

收銀流程先將訂單寫入本機 SQLite；只有保存成功後才顯示「列印收據」動作。按下後組裝純文字收據，包含店名、訂單編號、時間、用餐方式／桌號或取餐號、商品／客製明細、應收、實收、找零與備註，再以 React Native `Linking.canOpenURL("rawbt:")` 預檢並透過 `Linking.openURL` 使用 RawBT 官方 `rawbt:` URI Scheme 交給 Android RawBT App。預檢或啟動失敗只顯示檢查 RawBT 安裝與印表機設定的提示，不撤銷已保存訂單，也不建立重複訂單；呼叫成功只代表 Android 已交付 Intent，不代表印表機實際出紙。

此 Android 收據路徑不呼叫舊 OrangePosPrinter 原生傳輸模組。列印裝置的配對／選擇由 RawBT App 管理。`ws://localhost:40213` 只在作者的獨立 WebSocket Server 範例中出現，未視為 RawBT Android App 的直連端點。列印前先透過 `Linking.canOpenURL("rawbt:")` 檢查 scheme，再以 `Linking.openURL` 傳送。收據先以訂單 ID 去重後寫入 AsyncStorage 待列印佇列，當次最多重試 3 次；仍失敗就保留錯誤與次數，允許收銀畫面手動重試，App 重啟後仍可讀取。成功呼叫 Linking 只代表交付 Intent，不代表實際出紙。純文字傳輸由 RawBT 負責字元轉換；字型、紙寬、切紙及各機型實際相容性仍需用目標裝置驗收。TSPL 標籤、廚房分流與電子發票不因本收據橋接而視為已驗證。

## 安裝授權碼與首次啟用（2026-11-26）
- 未啟用裝置須輸入當日授權碼才可進入 POS；成功後原生以 SecureStore、Web 以 localStorage 在本機記錄一次啟用，不放進 POS 備份。
- 授權碼使用裝置當地日期 `MMDD × 星期數字`；星期一為 1，依序至星期日 7。範例 2026-11-26 星期四：1126 × 4 = 4504。演算法有自動化測試。
- 此計算及驗證在用戶端可被推算／修改，屬本機首次啟用門檻，並非防篡改商業授權；若需不可繞過的授權管理，須另提供簽章或服務端驗證方案。

## 工作台三項功能首次授權碼（2026-11-26）
- 工作台「同 Wi‑Fi 掃碼點餐」、「員工打卡」及「電子發票」各自於首次開啟時，要求輸入既有的當日授權碼；驗證規則沿用 `lib/pos/license-code.ts`，介面不揭露計算公式。
- 各功能通過驗證後，原生以 SecureStore、Web 以 localStorage 各自記錄已啟用狀態；之後開啟不再詢問。啟用紀錄只屬此裝置、不放入 POS JSON 備份；不得改變既有全 App 首次啟用流程。
- 新安裝時建立首位員工的初始化登入頁位於工作台功能授權之前，不要求「員工打卡」功能授權碼；建立並登入後，首次開啟「員工打卡」仍須授權。

## 結帳完成提示（2026-11-26）
只有本機訂單保存成功後才顯示完成提示，包含「感謝您的光臨，期待再次為您服務。」、訂單編號、應收金額、實收金額及找零，按「完成」返回工作台；保存失敗時不顯示成功畫面。


## 員工打卡、日期區間工時報表與工號登入（2026-11-26）
- 在本機 POS 狀態加入員工名冊（姓名、唯一工號）及打卡紀錄（員工、上班時間、下班時間）；POS 重啟仍可讀取，納入版本化 JSON 備份。
- 工作台新增「員工打卡」入口，已登入員工可上班打卡／下班打卡。以裝置本地時間記錄 ISO 時間戳，日／月工時計算依裝置本地日曆，跨日工時按每日區間拆分。下班後彙總當日與當月已完成區間。
- 下班打卡只保存下班時間並顯示完成提示；不檢查 Email、不建立 Excel、不開啟郵件流程。員工打卡面板提供「工時報表」起始日期與結束日期日曆，預設為本月 1 日至今天，日期由使用者人工選取且不得選未來日期；報表依班次上班打卡的裝置本地日期篩選所選區間（起訖日皆包含），不限三個月，彙整所有員工的紀錄。尚未下班班次仍列出並標示「尚未下班」，日／月工時只計已完成班次。
- POS 進入收銀工作區前要求輸入已建立員工工號；首次尚無員工時提供本機建立首位員工的初始化流程。工號是唯一登入識別，無密碼/PIN，屬操作歸屬而非強驗證。
- 交接班保存成功時，若目前員工有未完成打卡，使用交班記錄時間補登下班；交班郵件流程後清除目前員工登入狀態，下一位員工須輸入工號登入。郵件收件設定未完成或外部郵件程式不可用時，打卡／交班本機紀錄仍明確保存並提示。
- 使用者明確按「生成 Excel 並用 Email 發送」時，才依所選日期區間產生真正 `.xlsx` 工作簿，明細包含工號、姓名、日期、上班打卡時間、下班時間、日工作總時及月工作總時，並附報表摘要；收件人沿用本機兩組 Email 設定，可選第一組、第二組或兩組（預設兩組）。原生郵件草稿附上 Excel，Web 下載 Excel 並開啟預填郵件草稿且提示手動附檔。郵件實際寄出由使用者確認；整段流程不呼叫雲端服務。


## 交接班掃碼／前台金額分列（2026-11-26）

交接班日／月／年報表依已結帳交易的 `Order.source` 分列掃碼訂單金額（`qr`）與前台收銀金額（`pos`）；既有未標來源訂單按前台收銀處理，總銷售金額定義為兩項相加。交易明細標記來源，退貨及反結帳維持既有獨立扣減規則，淨營收仍為總銷售額扣除反結帳及退貨。

使用者按「交班並寄送 Excel」時，以關班當下的本班報表快照保存 QR、前台及合計銷售額至本機 `HandoverRecord`，並寫入日／月／年報表、Email 摘要及 XLSX 交班記錄明細。舊交班紀錄沒有金額快照時保留可讀，不以零假冒；本機 JSON 備份升為 v14，金額欄位可選以支援舊記錄，並繼續接受 v1–v13 備份。


## 獨立電子發票管理區與串口設定（2026-11-26）

工作台側欄提供獨立「電子發票」入口，集中呈現本機商家資料、發票服務串接方式／服務商名稱／測試或正式環境、發票印表機選擇及設備連線狀態。商家名稱、聯絡人、電話、Email、地址與統一編號沿用本機 `MerchantProfile`，避免重複資料來源。發票列印設備沿用本機 `PrinterSettings` 設備；RS-232 串口介面可輸入設備名稱／路徑、鮑率、資料位元、同位、停止位元及流量控制。空白串口值不自動套用未確認的設備預設值。

發票服務商欄位只記錄使用者選定的串接方式、服務商與環境，不自行推測服務商專屬 API 欄位，也不輸入或虛構憑證；在服務商、憑證及實際介接未提供／驗證前，畫面必須明確顯示「不可開立電子發票」。印表機串口設定只保存使用者輸入，不宣稱有串口傳輸或已實機連線。新增的非機密設定留在本機 SQLite JSON 狀態並納入 v14 備份；舊 v1–v13 備份仍可匯入。


## Epson ePOS 實作依據與官方來源

TM-m30 技術參考手冊列出 ePOS-Print 與 ESC/POS 能力；ePOS-Print XML 使用 HTTP 服務路徑 `/cgi-bin/epos/service.cgi`，列印文件以 SOAP 請求傳送，示例採 `devid=local_printer` 與 `timeout=10000`。本實作將 `zh-hant` 作為繁體中文語言標記，HTTP 服務埠預設 80；收到 HTTP 200 與 ePOS `success=true` 回覆才記錄傳輸成功，但仍提示使用者實際確認出紙。Android 原生建置需在 Manifest 開放明文 HTTP；目前只用於使用者指定的區域網路印表機，不代表已對實機完成連線或出紙測試。

官方依據：[TM-m30 Technical Reference Guide](https://files.support.epson.com/pdf/pos/bulk/tm-m30_trg_en_revh.pdf)；[ePOS-Print XML User's Manual](https://files.support.epson.com/pdf/pos/bulk/epos-print_xml_um_en_revaj.pdf)。


## 一鍵本機 JSON 備份與掃碼新單提醒實作

Android 帳號管理透過 `expo-file-system/legacy` Storage Access Framework 建立／寫入共用儲存位置中的「橘點POS」目錄；目錄 URI 存於 SecureStore，以沿用系統授權。第一次選取或授權失效時要求使用者重新選資料夾。JSON 在本機寫入成功後才建立 Email 備份草稿；Web 下載 JSON，iOS 存放 App 文件區。Android 7.1 平板上的實際資料夾可見度、授權持久性及還原仍待驗證。

同 Wi‑Fi QR 新單只在通過本機驗證及 SQLite 保存成功後，由 `lib/pos/qr-order-alert.ts` 排程一則立即本機通知；重複 request 不重複提醒。Android 使用專屬高重要性通知 channel，預設系統聲音及振動；前景通知 handler 允許提示音，背景交由作業系統通知聲播放。通知失敗不影響已保存訂單結果。使用者關閉 channel 聲音、系統勿擾或程序被強制停止時無法保證提示；Web Preview 不驗證 Android 原生聲音。


## ePOS 傳輸安全與版面限制

Android 原生 ePOS HTTP 傳輸與印表機設定都要求 RFC1918 私有 IPv4 位址（10/8、172.16/12、192.168/16），不接受公網 IP；仍需同一區域網路與印表機回傳可辨識的 `success=true` 才回報收到印表機成功回覆。Android `usesCleartextTraffic=true` 由 Expo plugin 加入整個 App Manifest，因 Android Network Security Policy 不能從這個單一 manifest flag 限縮到印表機端點；HTTP 區網列印內容仍非加密，故限制目的 IP 並揭露全 App 權限。

ePOS XML 會依設定套用整體／商品／客製字級、文字對齊及 58／80mm 紙寬自動換行。Epson 標準 XML 的水平／垂直毫米偏移目前未接入，因此介面不展示這些無效調整值。電子發票服務、USB、藍牙、ESC/POS Raw 及標籤列印仍未接通。實際印表機出紙與 Android 7.1 硬體相容性待使用者提供完整型號、IP 並實測。

Android 本機一鍵備份只接受 `content://com.android.externalstorage.documents/tree/` URI，拒絕 Google Drive 或其他雲端／網路 DocumentsProvider，以避免本機 POS 備份被使用者誤選上傳雲端。此限制以 Android 7.1 白牌平板上實際 Storage Access Framework provider URI 驗證為後續待辦。

## 收據版型（依使用者參考照片）

Epson ePOS 收據採用照片中的直式熱感紙排版：頂端置中顯示店名與用餐方式，下一行以較大字級顯示取餐號碼；內用若有桌號則顯示桌號。其下為本地時間 `YYYY-MM-DD HH:mm:ss`。商品表頭與每筆商品分別使用商品名稱、數量、小計欄；客製內容緊接商品列下方，客製加價併入小計並在選項文字標示金額。不同商品以虛線分隔，長商品名／客製依 58／80mm 紙寬自動換行。頁尾左右分欄顯示應收與商品總數，再列實收及找零。這只更改收據 XML 版型，廚房單與本機訂單計算維持原樣。


## 員工權限與 POS 操作稽核（2026-11-29；依最新決定更新）

使用者已明確決定：首位員工是唯一最高權限店主，固定登入工號為 `0000`；店主以 `0000` 登入後所有操作免 PIN。其他員工僅輸入工號登入，不設員工密碼；他們執行敏感操作時輸入店主四位 PIN，驗證成功後立即執行該次操作，不做長效解鎖。員工打卡／名冊區不顯示店主與店長工號。資料完全保存在本機，不向雲端同步。

- 角色包含店主、店長、收銀員、唯讀查詢者；授權須在資料更新路徑檢查，而非只隱藏 UI。店主工號固定 `0000`；其他員工工號由系統自動產生。店主與店長以工號登入時均需各自四位 PIN；一般收銀員／唯讀員工只輸入工號。店主已登入後，敏感操作沿用店主免重複 PIN 的要求；其他角色操作敏感功能需店主即時授權。
- 店主及店長 PIN 均以隨機 salt + PBKDF2-HMAC-SHA-256 verifier 保存；原生使用 SecureStore，Web 使用 localStorage（防護弱於原生）。店長新增及重設 PIN 僅可由店主授權，PIN／verifier 不加入 POS 備份。四位 PIN 僅有 10,000 種組合且本機控制無法抵抗已解鎖設備上的高權限修改。
- 操作日誌存於本機 `PosState.auditEvents`，事件含 ID、時間、操作者與角色快照、操作類型、對象、前後值及結果。已接線快速調價、結帳付款摘要、反結帳、品項退貨、員工新增／停用／還原、店長 PIN 重設、交接班、商家資料／打印機設定與備份還原中的部分事件；仍需補齊 QR 拒單／作廢（目前沒有拒單操作）、付款異動、人工退款、電子發票設定、完整敏感設定與理由／批准資訊。事件隨已處理資料保存，但尚非所有管理設定及失敗操作皆可原子記錄；此為應用層追加記錄，不等同不可竄改的安全稽核帳本。
- 訂單歷史維持成交當下商品與金額快照，不硬刪除。品項退貨與人工退款分開；現階段沒有外部金流退款能力。人工退款必須記錄線下方式、金額、原因、操作者／批准者及處理狀態，不能宣稱已呼叫金流或已退到卡片。
- 稽核面板已接到工作台；依日期、員工、操作類型及關鍵字查詢，唯讀顯示本機紀錄。需再完成匯出權限及角色細分。日誌與 POS 狀態同步納入 v24 備份，匯入時須保留還原裝置原有稽核事件；備份不含 PIN 驗證值。
- 錢箱目前沒有可用的真實硬體開啟指令，不得顯示已開啟或記錄硬體成功。日後有支援設備時，分辨手動與結帳後指令、記錄傳輸／印表機回覆及訂單／設備資料，但不把指令送出等同機械開啟。

專案模組：`lib/pos/credentials.ts` 保存店主／店長各自 PIN verifier；`lib/pos/employee-access.ts` 規範工號登入、管理角色 PIN 驗證及打卡名冊；`lib/pos/permissions.ts` 管理角色權限；`lib/pos/audit.ts` 建立／篩選事件；`components/pos/AuditLogPanel.tsx` 顯示查詢；`app/(tabs)/index.tsx` 接敏感操作。既有店主工號遷移為 `0000`；首次建立店主時設定的 PIN 同時作店主登入驗證及其他員工敏感操作核准憑證。店主與店長皆可選姓名完成上下班打卡，工號不顯示於打卡介面。

純本機方案只提供 POS 應用層操作控管，不能抵抗 root、debugger、直接修改資料庫／localStorage 或替換 App。交付前須完成所有要求事件、備份相容與還原策略測試，再執行 TypeScript、Vitest 與 `git diff --check`；未完整通過不得宣稱已完成或可建置 APK。

## 原生多機出單機重建（2026-12-01，取代本檔先前的 RawBT／Expo Print 列印決策）

刪除舊收銀列印按鈕及佇列、RawBT URI 橋接、舊 ESC/POS／TSPL bytes builder、舊標籤模板／圖片列印、Expo Print 呼叫與舊打印機管理 UI；不得呼叫 GMS、Google API、Android `PrintManager` 或第三方 POS 內部類別。保留訂單本機 SQLite 保存和電子發票設定，不將電子發票錯當成一般印表機輸出。過渡期只保留讀取舊備份的最小 schema 相容能力；匯入後舊 printer profiles 不直接執行舊列印路徑。

新的「出單機管理」單頁以本機 SQLite POS state 儲存多台設備，並可新增／編輯／刪除。每台必有名稱、協定模式及傳輸介面：ESC/POS 連續收據機必須選 58 或 80 mm 紙寬；TSPL 間距貼紙機尺寸由 mm 整數欄位設定，預設寬 40、高 30、間距 2。延續使用者既有需求支援 USB Host、Android Bluetooth Classic SPP 與私有區網 TCP/IP（埠預設 9100，可編輯）；BLE GATT 不在此 SPP 實作內。

以獨立本地 Expo Module 的 Kotlin 傳輸核心處理 USB Host 裝置列舉、逐設備 permission、Bulk OUT；已配對 Bluetooth Classic 裝置與 SPP socket；及有 connect timeout 的 TCP raw socket。React Native TypeScript wrapper 負責型別和平台不可用錯誤；native module 不做收據或標籤版面、不解析 ESC/POS／TSPL，也不代表設備接受 bytes 等同紙張已出。傳輸有 4 MiB 硬上限、有限連線等待及 `finally` 清理。Android 權限由 config plugin 合併，功能不依賴 Google framework 或系統列印服務。Expo Go 不含 local native module，實際功能必須用自訂 Android development/release build。

## Android Chrome Web 版 PeerJS P2P 點餐模組（2026-12-05）

本功能是目前 Expo POS 內的獨立 Web-only 模組，不取代既有 POS、SQLite/localStorage、同 Wi-Fi QR/LAN 服務或原生 Android 列印。主機畫面直接讀目前 POS 的 products、categories、modifier groups，客人端 Web route 只讀主機即時同步的可售菜單；客戶價格不可信，主機必須以既有 `validateCustomerQrOrder`／`prepareQrOrder` 重新驗品項、選項、數量及金額，通過後寫入同一 POS 訂單資料來源。P2P 付款資訊及外帶聯絡資料作為可選訂單欄位，需納入 `normalizePosState`、備份 schema 與相容性測試。付款 QR 圖在主機瀏覽器 canvas 前端縮至不超過 300×300；日結報表按當地日期統計有效／已收款訂單，CSV 使用 UTF-8 BOM，完整 JSON 匯入／匯出沿用現有備份驗證流程。

PeerJS 並非完全無服務：DataConnection 使用瀏覽器 WebRTC 直連，但初始 peer ID／候選交換仍需 PeerServer signaling；PeerJS 可用預設 PeerJS Cloud 免自架 signaling server，官方不承諾此免費雲端具商用 SLA。對稱 NAT 等網路可能仍需 TURN relay，故須在連線狀態清楚呈現 signaling／直連／連線失敗，不能保證所有路由器環境均直連成功。外部來源：PeerJS server & production considerations https://peerjs.com/server/getting-started ；PeerJS browser data connection https://peerjs.com/client/getting-started 。

Android Chrome 列印採 Web capability adapter，必須由使用者操作觸發權限要求並使用 HTTPS secure context。Chrome 138 起 Android Chrome 可用 Web Serial Bluetooth RFCOMM（適用支援的 Classic SPP 裝置）；Web Bluetooth 是 BLE/GATT，不是 SPP 替代方案。WebUSB 有瀏覽器／USB interface 相容性、HTTPS 及使用者授權限制，不能保證所有 POS 印表機或 Android 裝置皆支援；不更動現有原生 Android 印表機模組。外部來源：Chrome 138 release notes https://developer.chrome.com/release-notes/138 ；Web Serial API https://developer.chrome.com/docs/capabilities/serial ；Serial over Bluetooth RFCOMM https://developer.chrome.com/blog/serial-over-bluetooth ；Web Bluetooth https://developer.chrome.com/docs/capabilities/bluetooth ；WebUSB https://developer.chrome.com/docs/capabilities/usb ；MDN WebUSB compatibility/security https://developer.mozilla.org/en-US/docs/Web/API/USB 。


## 多分店 PeerJS 身分與 URL 模式路由（2026-12-05）

此增補延續上節 Web-only PeerJS 模組，不替換 POS／SQLite／Web localStorage、LAN 點餐或原生列印流程。Android Chrome Web 首次進入 POS 主機時，先設定本機「分店帳號 ID」與分店顯示名稱；分店 ID 同時作為 PeerJS 固定 Peer ID，格式採小寫英數與連字號（例 `op-a-001`、`op-b-001`），讓公開顧客網址只需 `/?host=分店ID` 即可直連，不依賴未共享的 ID→Peer 映射服務。這是本機分店身分標籤，不是登入、授權碼或防冒用憑證；同一 ID 若已由另一在線主機占用，明確顯示 PeerJS unavailable-id 錯誤，不退回隨機 ID。

Web POS 儲存層依已設定的分店 ID 命名空間化 localStorage 主狀態、員工／考勤快照、訂單索引、逐筆訂單及 operational orders。已有舊版無分店命名空間資料的安裝，在首次建立分店身分時將舊資料複製至第一個分店 namespace 後再載入，保留舊鍵作回復來源；後續不同分店 ID 使用獨立資料鍵，因此商品、價格、客製、付款設定及訂單互不混用。原生 Android／iOS SQLite 名稱、schema 與資料流不變；分店 PeerJS 僅於 Web host/guest/HQ 使用。分店身分清單與當前 ID 留在瀏覽器本機，不併入跨店 POS 資料備份，避免匯入備份意外更換安裝身分。

入口路由規則為 `?mode=hq` 優先進總部看板、其次 `?host=分店ID` 進客人點餐、其餘網址進既有 POS 主機流程；舊 `/customer-order?peer=...` 連結繼續可用。客人與 HQ 路由不要求 POS 啟用碼、員工登入或本機主機身分；預設主機仍保留既有 POS 授權與員工登入。客人以 `host` 值作固定 Peer ID 連線，菜單由主機即時送出並使用分店顯示名稱；所有價格仍由主機既有訂單驗價流程重算。

主機後台產生專屬 `/?host=分店ID` QR／複製網址，以及版本化總部綁定 JSON（分店 ID、固定 Peer ID、顯示名稱）；綁定碼只是可分享的識別資料，不含密鑰。總部看板在 HQ 瀏覽器以貼上／匯入綁定碼建立本機分店清單，透過 PeerJS 對分店發出只讀狀態請求；主機只回傳分店名／ID、是否開放點餐、可售商品數、未完成 P2P 訂單數及待核帳數，不傳送訂單明細、客戶姓名、電話、取餐時間或付款末五碼。看板不提供跨店寫入、收款或 POS 管理指令；公開 PeerJS ID 與綁定碼並非存取控制，巡店看板僅顯示非個資狀態。PeerJS signaling／NAT／TURN 依前節限制，店家離線或 signaling 不通時標示未連線，不宣稱永遠直連。


## 正式 Web 容器 runtime（2026-12-05）

正式 Web 使用根目錄 `Dockerfile` 的 multi-stage build：Node.js 22.23.4 與鎖定的 pnpm 9.12.0 安裝依賴，先建置 Express/tRPC API，再以 Expo Metro static export 產生 `web-dist/`。build 階段明確令 `EXPO_PUBLIC_API_BASE_URL` 為空，讓 Web 版 `getApiBaseUrl()` 在正式網域採相對路徑，tRPC、OAuth callback 與前端請求都同源走 `/api`，不把 Preview 的 8081／3000 endpoint 固定到正式 bundle。production Express 先提供既有 `/api/health`、OAuth、storage proxy 與 `/api/trpc`，再以 `express.static` 提供 export 靜態資產；Expo route 的 `.html` 靜態頁由安全路由解析器對應，未知 App route 回傳 Expo `+not-found.html`，缺少的資產與 `/api/*` 不會被錯誤 fallback 成首頁。服務監聽平台注入 `PORT`，未提供時使用 3000；不設定固定 `deploy.port`，health path 使用既有匿名 `/api/health`。

此 runtime 只提供程式檔與既有 API，不把 POS 訂單、菜單或設定改存入容器；分店 Web 資料仍由瀏覽器 localStorage namespace 保管，容器磁碟屬 ephemeral，故不能當 POS 備份或共享資料來源。網站網域、`publishing.auto_publish`、本機 SQLite／localStorage 流程及列印路徑維持不變。


## PeerJS 接單履約、Android Chrome 防斷線與 HQ 巡店擴充（2026-12-05）

P2P 遠端履約狀態以 `Order.fulfillmentStatus` 單獨保存，不覆寫既有銷售／付款 `OrderStatus` 或 `PeerOrderPayment`；狀態依序為「待接單 → 製作中 → 已完成 → 已結案」。店員在共用掃碼訂單列表明確確認接單後，原 QR 訂單仍由原有 `acceptQrOrderInState` 載入收銀車，且設定履約狀態為製作中；完成時 PeerJS 回傳狀態，客人端更新綠色畫面、震動、提示音及 Service Worker 系統通知；結案只更新履約欄位。訂單 request ID、訂單號／取餐號與最新履約狀態存在客人瀏覽器 localStorage，重開頁面以 PeerJS `ORDER_STATUS_QUERY` 對主機查詢。

店家主機以獨立 `businessOpen` 控制是否接受新外帶／遠端單，不與 `enabled`（PeerJS 主機是否運作）混為一談。關店時主機仍維持 Peer ID 供客人讀到「目前暫停外帶接單」，前端鎖定送單，主機驗單端仍拒收。主機在 HTTPS／頁面可見時請求 Screen Wake Lock，監聽系統釋放及頁面回到前景重取；此為瀏覽器 best-effort，不宣稱能阻止 Android 系統或使用者關閉頁面。客人端 PeerJS 失線採指數退避自動重連並在 UI 顯示連線燈號及重試狀態。

新 P2P 訂單保存成功後在共用「掃碼訂單」作業區顯示；待接單卡片閃爍並嘗試循環提示音，店員明確確認接單成功才解除提醒。瀏覽器音效可能受自動播放政策阻擋，介面保留閃爍並揭露限制，不影響持久化或接單。

Web 出單沿用既有 `WebPrinterSession`、`formatPrinterJobBytes` 與 ESC/POS formatter。Bluetooth Classic RFCOMM/SPP 經 Android Chrome 138+ Web Serial；USB 使用 WebUSB Bulk OUT，僅在 HTTPS／使用者手勢／瀏覽器與裝置介面可用時嘗試。Web Bluetooth 是 BLE/GATT，不視作傳統 SPP。設定保存接單自動列印開關、58／80mm、Big5／UTF-8；自動列印預設關閉，逐單補印不受自動開關影響。收據納入取餐號、分店、取餐人／電話、建立與預計取餐時間、品項／客製、金額、付款方式及轉帳末五碼；formatter 走紙與切紙。成功僅表示 bytes 已交由瀏覽器傳輸 API，不等於實體出紙。日結 CSV／完整 JSON 備份已在既有 PeerOrderingPanel 提供，本輪沿用並檢查其連結與 schema 相容性，不重複另做。

HQ 本機首次建立自訂管理密碼，使用 Web Crypto PBKDF2＋每裝置隨機 salt 保存驗證摘要；解鎖只作本機 UI lock，不是伺服器帳號或防篡改存取控制。綁定碼仍在 HQ 本機保存，並提供 JSON 清單匯出／匯入。巡店 ID 前綴導出業務分組，可篩選業務及未營業異常；`PING_STATUS` 每批最多同時探測 5 家，每次逾時 5 秒，回覆今日 P2P 接單數與營業狀態；離線紅燈店家置頂。狀態 API 只讀，不傳訂單明細或客戶個資。


## HQ 本機解鎖、P2P 履約廣播與遠端收據列印（2026-12-05）

HQ 管理密碼僅保護本機 UI，採 Web Crypto PBKDF2-SHA-256（含隨機 salt 與固定迭代參數）保存雜湊；不提供伺服器身份驗證。分店清單版本化 JSON 以 ID 合併、嚴格驗證，匯出包含敏感 HQ 配對金鑰。

P2P 訂單履約狀態獨立於付款／銷售狀態。POS 保存成功後由 PeerJS host 透過 clientRequestId 對應連線，只傳送該訂單的狀態；客人頁在已完成時盡力提供畫面、震動、提示音與系統通知。遠端收據沿用 ESC/POS formatter 與 Web Serial RFCOMM/SPP／WebUSB session；自動列印預設關閉、只有使用者已配對並連線後才可使用，紙寬與 Big5／UTF-8 可選。傳輸 API 成功不代表印表機實際出紙。


## HQ 巡店看板分組與狀態偵測（2026-12-05）

- HQ 本機密碼使用 PBKDF2 salt/hash 驗證；店家清單 JSON 匯入先驗證並依分店 ID 合併，匯出含 HQ 配對金鑰時需視為機密。
- HQ dashboard 依固定 Peer ID 的 `op-<前綴>-` 辨識業務組，提供業務與異常狀態篩選、營業／暫停／離線計數；狀態列按離線異常優先、暫停其次、正常營業最後排序。
- 狀態掃描仍透過 PeerJS signaling 連線，並以 `PING_STATUS` 請求只讀狀態。每批最多連線五家，該批完成後才查下一批；每家五秒無回覆記離線。總掃描時間可能隨分店數及網路逾時而延長，不宣稱大量分店可在固定數秒內完成。
- 回覆只提供分店辨識、點餐啟用狀態與今日 P2P 接單總數，不傳送顧客個資、付款識別資料或訂單明細；本機 HQ 密碼不是伺服器身份驗證。PeerJS 公網／跨 NAT 可達性與 Android Chrome 現場操作仍需實機驗收。


## Android APK 權限與外部客人點餐網址（2026-12-05）

Android printer Expo config plugin 於每次原生預建置保證網路（INTERNET、ACCESS_NETWORK_STATE）、音訊路由（MODIFY_AUDIO_SETTINGS）、Bluetooth Classic（BLUETOOTH／BLUETOOTH_ADMIN 僅至 API 30；BLUETOOTH_CONNECT／BLUETOOTH_SCAN 用於 API 31+）及舊版掃描所需 ACCESS_FINE_LOCATION（僅至 API 30）。使用者最新指定客人 QR 網址基底為 `https://orangepos.m0931640881.workers.dev`；共用 helper 產生 `/?host=<分店ID>` 並透過 PeerJS signaling 與 DataConnection 連線。Web 主機 QR 直接使用此正式基底；來源設定更新不會發布 Cloudflare 網站。原生 host 採 `react-native-peer`／`react-native-webrtc`，但目前 Expo 官方 config-plugin 相容表只列至 SDK 56，專案 Expo SDK 58.1.0／RN 0.88.1 組合未列其中；須由 Dashboard APK build 與真機連線確認，不得將 config／Web export 當作原生驗收。Android APK release 只由 Mobile Dashboard build UI 啟動。

## HQ P2P 遠端讀取、編輯與推送菜單（2026-12-05）

HQ 只在分店狀態為 online 時啟用「遠端改菜單」，透過 PeerJS 傳送帶協定版本、分店 ID、配對金鑰及 request ID 的 `GET_MENU`，取得分類、全部商品（含停用品）及客製群組／選項 JSON，不包含訂單、付款或商家其他設定。HQ modal 可新增／刪除商品、分類、群組與選項，並修改名稱、分類、價格、啟用狀態及商品—客製群組關聯；按「推送更新至分店」時送出 `UPDATE_MENU`。

Web 與 Android host 僅接受已通過 `HQ_HELLO` 配對驗證的連線。兩端對協定版本、request ID、訊息大小上限及完整菜單關聯 schema 做驗證；任何欄位／ID／價格／引用錯誤都拒絕整包更新，並回覆 ACK 或錯誤。分店在保存成功前不改 UI；保存時以最新 PosState 為底，只替換 categories、products、groups，保持商家、付款、印表機等設定、其他欄位和所有舊訂單快照不變。保存成功後透過既有狀態更新入口立即刷新 POS 商品畫面，並提示「總部已更新本店菜單」。PeerJS 原生 adapter 對 Android APK 提供 host，HQ 仍使用 Web PeerJS client；PeerJS protocol 與 SDK 58 WebRTC plugin 組合要待 Dashboard build／實機連線確認。

## 總部建立分店與首次開通（2026-12-05）

HQ 看板以既有本機分店清單為基礎新增帳號建立表單，按固定專案演算法按分店 ID 產生 6 位英數開通碼及可掃描 QR；卡片保存並展示碼、複製入口及預設關閉的線上點餐授權。總部欲望狀態先寫本機清單，再在已配對 PeerJS 連線發送版本化 UPDATE_AUTH；分店驗證 branch ID、HQ 配對金鑰與 revision，保存設定後才 ACK。離線時保留 HQ 本機最新版，下次巡店 PING_STATUS 再補發。

分店全域 BranchIdentityGate 位於 LicenseGate 外層；新安裝需輸入 ID/碼或掃描 QR，成功後將 identity 與啟用標記持久保存並略過舊日期碼 gate。為避免升級既有裝置被鎖死，僅保留已存在的本機舊啟用標記之遷移放行。原生分店身份可保存，但既有 PeerJS host 明確為 Web-only，因此在原生 PeerJS transport 完成前不得把 UPDATE_AUTH 描述為已同步至 APK。固定共享密鑰雜湊只屬可被反編譯的低強度本機門檻，不是可信安全授權；不得作為不可繞過授權的宣稱。

## PeerJS 閒置保活與重連（2026-12-05）
既有 PeerJS host 只在 PeerOrderingPanel.web；原生 PeerOrderingPanel 明確不支援 PeerJS。對現存 Web peer constructors 設定 pingInterval=10000，已建立資料通道兩端 HEARTBEAT/15s，分店 peer 每 5 秒檢查 signaling disconnected 狀態，呼叫 reconnect；連續失敗最多三次後以固定 branch ID 重新建構 peer instance。拆除 timers/listeners 時必須隨連線及 effect dispose 清理。Foreground Service 模組雖為 LAN 點餐存在，與 Web-only PeerJS 無關；不得因 manifest 註冊就宣稱 APK 的 WebRTC 背景保活已實現。Android 背景 JS/WebRTC 需真機且 Android lifecycle 驗收。


## v4.0 離線優先商家註冊補充（2026-12-06，覆寫早期無雲端帳號／菜單同步的假設）

目前產品範圍允許 Firebase Realtime Database 僅同步商家帳號與狀態、商家專屬 `store_menus/{storeId}` 菜單，以及在線時的最新狀態；訂單明細、營業額、薪資、打卡、員工 PIN 與本機商品圖片仍留在裝置 SQLite／本機儲存，絕不因 Firebase 同步上傳。固定 URL 為 `https://orange-pos-1b2e5-default-rtdb.firebaseio.com`，ID 欄位遵循現有商家記錄模型。Firebase session 僅本機保存非密碼摘要，菜單按 `storeId` 分區落地；Android 菜單快取使用 SQLite，Web 使用該瀏覽器本機儲存。

前台首次預設顯示「建立商家帳號」，另可切換「已有帳號登入」。註冊要求商家名稱、僅英數字帳號、至少 4 碼密碼及現有裝置每日授權碼；授權碼以裝置本機日期函式核對，絕不傳送或上傳 Firebase，也不向雲端查詢萬用密碼。新帳號先保存非敏感 session 與待同步註冊佇列並進入 POS；在線時背景寫入 `stores/{account}`，離線先排隊，重連後使用不覆蓋既有節點的交易補傳。雲端 Master Password 及管理員萬用密碼換機流程移除；台數已滿時需由總管解除裝置綁定。

啟動先 hydrate 本機 session／該商家最後有效菜單。RTDB `.info/connected` 區分已連線與離線；讀取失敗、逾時與未連線不得撤銷 session 或阻擋本機收銀，僅顯示低調「離線模式（本機作業中）」。只有已確認在線時，取得 `stores/{storeId}` 明確不存在或 `isActive === false` 才清 session 並登出；菜單監聽資料無效或為空不得清除舊快取。網路恢復後背景刷新帳號狀態、菜單與待同步註冊。

實作以 `lib/pos/firebase-store-session.ts` 管理非密碼 session、逐店菜單與待註冊佇列，`lib/pos/firebase-realtime.web.ts` 管理在線狀態、不可覆寫註冊、登入、狀態與菜單監聽，兩個 `FirebaseStoreGate` 保持相同產品流程；`app/(tabs)/index.tsx` 結帳僅依 session generation 防止跨登出寫入，本機 SQLite 寫單不再要求網路檢查。移除 `FirebaseHqManagement.web.tsx` 新增帳號 UI，保留管理既有商家；`AccountManagement.tsx` 顯示版本及固定資料庫 URL。


## v4.8 Firebase 跨網路顧客點餐與 Web 收據列印（2026-12-06，覆蓋舊 PeerJS／同 Wi‑Fi 顧客點餐方案）

本次以 Firebase Realtime Database `https://orange-pos-1b2e5-default-rtdb.firebaseio.com` 作唯一線上顧客點餐通道；PeerJS/WebRTC 顧客 host、PeerJS HQ 巡店與舊同 Wi‑Fi QR 顧客介面退役。既有 POS 本機 SQLite／LocalStorage、商家 session、離線員工與訂單、`store_menus/{storeId}` 快取／pendingMenuSync、雲端菜單監聽與 Android 原生 ESC/POS／TSPL 模組均保留。舊 LAN TCP 掃碼服務若與 PeerJS 無關且仍有其他用途，不因 PeerJS 移除而刪除；新顧客 QR 固定為 `https://orangepos.m0931640881.workers.dev/?storeId={storeId}`，可附 `&table=1`。

顧客頁由 Web 根路由依 `storeId` query 參數選擇，讀取 `stores/{storeId}`（檢查 `isActive`、`isOpen`、`enableScan` 及 POS 線上點餐開關）與 `store_menus/{storeId}`；送單寫至 `online_orders/{storeId}/{orderId}`，初始為 `pending`，僅含 request ID、用餐方式／桌號／備註、商品與客製 ID／份數和建立時間，不接受客戶端價格或付款／履約狀態。POS 登入後由 Firebase session 背景 `onValue` 訂閱該商家訂單，不依 QR 面板顯示狀態；本機以 `prepareQrOrder` 針對最新菜單重新驗價、驗客製與去重，成功保存才提示並加入共用待接單／原收銀付款流程。接單及結帳後回寫雲端狀態；離線 POS、訂單及既有菜單 pending upload 均保留。

Firebase 規則是上線前必要安全邊界：目前程式直接使用 Firebase 客戶端 SDK，不能憑程式碼宣稱資料庫規則安全；上線前需確認顧客端無法讀取含密碼的 `stores` 節點，不能任意改店家開關／訂單狀態／跨店讀寫，且新單有欄位白名單及大小限制；規則無法保證時應改用可信 Cloud Function/API。本輪只驗程式流程，不宣稱已驗證線上規則或跨網路真實設備連線。

Web 收據採獨立 58／80mm 偏好、結帳自動列印及測試單，透過黑白 HTML 列印頁及 `@media print`／`@page` 實作；不替代 Android 原生 printer dispatch，列印失敗不回滾已保存訂單。POS UI 標記升至 v4.8，原生版本號遞增。Android APK 僅能在 Dashboard Mobile build 成功產生後交付；Web 靜態 ZIP 以根目錄 `index.html` 打包，交使用者自行上傳 Cloudflare，不代表已部署。

## Cloudflare Workers Static Assets + D1 全端點餐架構（2026-12-06；覆寫 v4.8 的 Firebase／PeerJS 點餐方案）

本輪正式架構以 Cloudflare Worker 作 API、Workers Static Assets 提供 Expo Web build、D1 `pos-db` 儲存商家設定／菜單／顧客訂單；前台不得再以 Firebase Realtime Database 或 PeerJS 傳輸商家登入、菜單、線上訂單。D1 綁定名稱固定 `DB`。Wrangler 設定提供 `database_name = "pos-db"`，但 `database_id` 保留醒目的待填佔位符，因目前沒有 Cloudflare account／API credentials 或該資料庫 ID；不宣稱已部署或已連線。Worker 驗證憑證由 Cloudflare Worker secret `SESSION_SECRET` 簽發有期限 Bearer token，商家密碼僅以 PBKDF2 雜湊存 D1；顧客公開讀取僅回傳已開通、營業中且允許線上點餐的菜單，不回傳密碼或私人訂單。

D1 schema 分別建立 `stores`、`store_devices`、`store_menus`、`orders`，使用外鍵／唯一約束、商家範圍查詢、時間戳及訂單狀態索引。Worker `/api/auth/register` 與 `/api/auth/login` 處理註冊與只讀帳密登入；`GET/PUT /api/menu` 做公開顧客菜單讀取與登入商家菜單存取／覆寫；`GET/POST /api/orders` 限商家輪詢訂單，顧客 POST 時伺服器按當前菜單驗證品項、客製與數量並計算金額；`PATCH /api/orders/{id}` 僅允許已登入商家更新自身訂單狀態；`GET/PATCH /api/store` 與設備 presence API 維護營業、掃碼設定及在線狀態。請求長度、欄位、商家／訂單範圍與 CORS 均由 Worker 驗證。

前端在點餐路徑 `/order`、舊 `?host=`、`?store=` 或 `?storeId=` 顧客連結先行選路，根 layout 必須對外部顧客路由跳過 FirebaseStoreGate、分店身份與員工／店主初始化 gate。POS 店家登入仍採本機快進與離線快取，網路驗證／同步於背景向 Worker 進行；商家菜單寫入以 pending outbox 優先同步，並在 1–2 秒輪詢遠端菜單更新；線上訂單每 3 秒向 Worker 輪詢，匯入現有「掃碼訂單」列表並沿用原本接單、收銀、提示音與列印流程。固定 QR 以 Worker origin `/order?storeId={storeId}`（桌號用 `&table=...`）；舊 `host` 參數相容但不再喚起 PeerJS。

移除 PeerJS／WebRTC／原生 Peer bridge、Peer HQ 路由與介面、Peer 專用報表／協定及套件；與 PeerJS 無關的 LAN TCP 服務、Android ESC/POS／TSPL 列印與本機資料庫保留。新增 `src/index.js` Worker、`schema.sql`、`wrangler.toml`、API client 與本機 token/cache adapter；Web build 使用 `web-dist` 靜態資產，Worker `/api/*` 優先執行，其他路徑使用 SPA fallback。部署 ZIP 包含 Worker、schema、Wrangler 設定、部署說明與最新 Web build；未有 D1 database_id／Worker secret／Cloudflare 認證時只交可填設定的 ZIP 與 SQL，不稱已部署。Android APK 按 Expo 專案契約只能由 Dashboard 實際 build 成功後交付；目前本 Sandbox 無法產生 release APK。

設計沿用橘點 POS 現有米白工作台與橘色強調、既有控制元件與流暢行動版排版，不引入新視覺系統。主要結構：`src/index.js` 為 Cloudflare Worker handlers；`schema.sql` 為 D1 表結構；`wrangler.toml` 綁定 `DB` 與 Static Assets；`lib/pos/cloudflare-api.ts` 封裝 Worker auth/menu/orders；商家 gate 沿用本機 SQLite／LocalStorage 離線 session 與 outbox；`app/index.web.tsx`、`app/order.tsx` 與顧客點餐頁負責最優先外部路由；POS 現有 `QrOrders`、`prepareQrOrder`、列印工作流重用；舊 `lib/pos/firebase-online-orders.ts` 轉為 API 相容 facade 或移除，禁止殘留 Firebase／PeerJS 網路點餐寫入。

## 平行 Capacitor Android 建置（2026-12-06；已由使用者確認方案 1）

保留目前 Expo／React Native App、`android/` Expo 原生專案與 `modules/orangepos-printer` 不變；在獨立 `capacitor/` 工作目錄加入 Capacitor `core`、`cli`、`android`，`webDir` 指向根專案 Web export，並新增獨立 Android Gradle app。Capacitor APK 執行 Web export，原 Expo APK仍是不同入口；不可假設 Expo Module 可自動進入 Capacitor 殼。必要時以 Capacitor native plugin 暴露既有支援的 TCP／USB／Bluetooth Classic bytes transport，或明確揭露該能力尚未移植。GitHub Actions workflow 位於 `.github/workflows/build-android.yml`，流程為 pnpm install、Web build、`npx cap sync android`、Gradle debug assemble、上傳 APK Artifact；不得覆蓋原 Expo build workflow。

APK 網路 API 由 `lib/pos/cloudflare-api.ts` 使用固定完整 Worker HTTPS origin；LAN 點餐頁若仍在同 Wi-Fi 平板本機服務上使用相對 `/api/*`，不應誤改為 Worker 端點。發票 Worker endpoint 必須實際存在並經授權／驗證後，才能宣稱 APK 可呼叫開票；只建置 Capacitor APK不代表服務端功能已部署。
