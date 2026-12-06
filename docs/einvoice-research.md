# 台灣電子發票官方規格查核筆記

查核日期：2026-12-06。此筆記作為 OrangePOS 電子發票實作依據；依據官方 API 頁面與財政部規格，不以搜尋摘要代替原文。

## 綠界 ECPay B2C 一般開立

官方文件：[一般開立發票](https://developers.ecpay.com.tw/7896/)。請求為 HTTPS POST JSON，測試端點 `https://einvoice-stage.ecpay.com.tw/B2CInvoice/Issue`，正式端點 `https://einvoice.ecpay.com.tw/B2CInvoice/Issue`。外層包括 `MerchantID`、`RqHeader.Timestamp`（Unix 秒）與 `Data`。`Data` 的 JSON 字串需先 URL encode，再以 AES-128-CBC、PKCS7 padding 加密；回應 `Data` 需先 AES 解密再 URL decode。官方加密說明：[參數加密方式](https://developers.ecpay.com.tw/7958/)。

開立資料至少涉及唯一 `RelateNumber`、`CustomerIdentifier`、`Print`、`Donation`、`LoveCode`、`CarrierType`、`CarrierNum`、`TaxType`、含稅 `SalesAmount`、`InvType`、`vat` 及 `Items`。品項含 `ItemSeq`、`ItemName`、`ItemCount`、`ItemWord`、`ItemPrice`、`ItemAmount`；所有 `ItemAmount` 加總需與含稅總額一致。紙本與統編列印限制及載具／捐贈欄位互斥規則須在伺服器端驗證。發票開立 API 的成功回應包含 `InvoiceNo`、`InvoiceDate`、`RandomNumber`，但該開立文件列出的回應格式不等於完整財政部一維／二維條碼內容。

重要未決項：ECPay HashKey/HashIV 是 API Data 加解密憑證；財政部 QR 加密規格另提 QR AESKey，透過電子發票整合服務平台種子密碼產生，不能直接假設等於 HashKey。若服務商未回傳已生成條碼資料，需明確提供／保存 QR 加密金鑰或向服務商取得其正式列印資料；不能用不符規格的自製 QR 充作正式證明聯。

## 光貿 Amego F0401

官方基本說明：[光貿 API 文件](https://invoice.amego.tw/api_doc/)；官方範例：[光貿 API 範例](https://invoice.amego.tw/api_doc/example)。B2C 開立端點為 `https://invoice-api.amego.tw/json/f0401`，POST `application/x-www-form-urlencoded`，表單欄位 `invoice`（營業人統編）、`data`（JSON 字串）、`time`（Unix 秒）、`sign`。簽章為 UTF-8 的 `MD5(data + time + app_key)` 小寫十六進位。光貿基本文件說明測試與正式使用同一 API URL，測試以測試公司的統編與 App Key 區分。範例 `data` 包含 `OrderId`、`BuyerIdentifier`、`BuyerName`、`NPOBAN`、`ProductItem`、`SalesAmount`、`FreeTaxSalesAmount`、`ZeroTaxSalesAmount`、`TaxType`、`TaxRate`、`TaxAmount`、`TotalAmount`；每個明細有 `Description`、`Quantity`、`UnitPrice`、`Amount`、`Remark`、`TaxType`。範例頁沒有展示完整回應 JSON schema 或明確條碼欄位；實作必須以實際官方回覆欄位做白名單映射，不能猜測／捏造發票號碼、QR 或條碼。

## 財政部電子發票證明聯一維／二維條碼

官方文件：[電子發票證明聯一維及二維條碼規格說明 v1.8 PDF](https://www.einvoice.nat.gov.tw/static/ptl/ein_upload/attachments/1479449792874_0.6%2820161115%29.pdf)。一維條碼為 Code 39，共 19 碼：民國年期別 5 碼（民國年 3 碼＋雙數月份 2 碼）、完整發票號碼 10 碼、隨機碼 4 碼。國內電子發票需左右兩個 QR Code 並列、上緣對齊；每個編碼區至少 1.5cm，周圍空白至少 0.2cm，左 QR 使用 Version 6（41×41）以上、錯誤修正 Level L 以上。

左 QR 核心資料為發票號碼 10、民國開立日期 7、隨機碼 4、未稅銷售額 8（十六進位）、含稅總計 8（十六進位）、買方統編 8、賣方統編 8、加密驗證資訊 24。後續以冒號分隔自用區（未用填十個 `*`）、左右 QR 完整品目筆數、交易品目總筆數、編碼參數與品名／數量／單價。右 QR 以 `**` 開始並接續左 QR 未容納的明細。財政部規格明列代表店統編欄位已不使用時填 `00000000`。實際 QR payload 的 AES 驗證資料須依官方金鑰／演算法，不可用綠界 API HashKey 代替。
