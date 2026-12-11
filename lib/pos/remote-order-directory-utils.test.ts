import { describe, expect, it } from "vitest";
import { isDuplicateRemoteOrderDirectoryName, safDisplayName } from "./remote-order-directory-utils";

describe("SAF 共享資料夾目錄名稱", () => {
  it("從 Storage Access Framework 的編碼 document URI 取出子目錄名稱", () => {
    expect(safDisplayName("content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS/document/primary%3ADownload%2FOrangePOS%2Fincoming_orders")).toBe("incoming_orders");
    expect(safDisplayName("content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS%2Fready_orders")).toBe("ready_orders");
  });

  it("支援雙重編碼及根資料夾 tree URI", () => {
    expect(safDisplayName("content://com.android.externalstorage.documents/tree/primary%253ADownload%252FOrangePOS%252Fincoming_orders")).toBe("incoming_orders");
    expect(safDisplayName("content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS")).toBe("OrangePOS");
  });

  it("只辨識 SAF 產生的 numbered duplicate 資料夾名稱", () => {
    expect(isDuplicateRemoteOrderDirectoryName("incoming_orders (1)")).toBe(true);
    expect(isDuplicateRemoteOrderDirectoryName("ready_orders (2)")).toBe(true);
    expect(isDuplicateRemoteOrderDirectoryName("INCOMING_ORDERS (12)")).toBe(true);
    expect(isDuplicateRemoteOrderDirectoryName("incoming_orders")).toBe(false);
    expect(isDuplicateRemoteOrderDirectoryName("incoming_orders-old")).toBe(false);
    expect(isDuplicateRemoteOrderDirectoryName("ready_orders (draft)")).toBe(false);
  });
});
