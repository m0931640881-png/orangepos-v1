import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rootUri: "content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS",
  directories: new Map<string, string[]>(),
  directoryUris: new Set<string>(),
  files: new Map<string, string>(),
  storage: new Map<string, string>(),
  getInfoAsync: vi.fn(),
  readDirectoryAsync: vi.fn(),
  readAsStringAsync: vi.fn(),
  createFileAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  makeDirectoryAsync: vi.fn(),
  deleteAsync: vi.fn(),
  requestDirectoryPermissionsAsync: vi.fn(),
  setItem: vi.fn(),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => mocks.storage.get(key) ?? null,
    setItem: mocks.setItem,
  },
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system/legacy", () => ({
  StorageAccessFramework: {
    readDirectoryAsync: mocks.readDirectoryAsync,
    readAsStringAsync: mocks.readAsStringAsync,
    createFileAsync: mocks.createFileAsync,
    writeAsStringAsync: mocks.writeAsStringAsync,
    makeDirectoryAsync: mocks.makeDirectoryAsync,
    deleteAsync: mocks.deleteAsync,
    requestDirectoryPermissionsAsync: mocks.requestDirectoryPermissionsAsync,
  },
  getInfoAsync: mocks.getInfoAsync,
  EncodingType: { UTF8: "utf8" },
}));

const childUri = (name: string) => `content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS/document/primary%3ADownload%2FOrangePOS%2F${encodeURIComponent(name).replace(/%2F/g, "%252F")}`;

function addDirectory(parentUri: string, name: string, contents: string[] = []) {
  const uri = childUri(name);
  const children = mocks.directories.get(parentUri) ?? [];
  if (!children.includes(uri)) children.push(uri);
  mocks.directories.set(parentUri, children);
  mocks.directories.set(uri, contents);
  mocks.directoryUris.add(uri);
  return uri;
}

beforeEach(() => {
  vi.resetModules();
  mocks.directories.clear();
  mocks.directoryUris.clear();
  mocks.files.clear();
  mocks.storage.clear();
  mocks.getInfoAsync.mockReset().mockImplementation(async (uri: string) => ({
    exists: mocks.directoryUris.has(uri) || mocks.files.has(uri) || [...mocks.directories.values()].some((items) => items.includes(uri)),
    isDirectory: mocks.directoryUris.has(uri),
  }));
  mocks.readDirectoryAsync.mockReset().mockImplementation(async (uri: string) => {
    if (!mocks.directories.has(uri)) throw new Error("Not a directory");
    return [...(mocks.directories.get(uri) ?? [])];
  });
  mocks.makeDirectoryAsync.mockReset().mockImplementation(async (parentUri: string, name: string) => addDirectory(parentUri, name));
  mocks.readAsStringAsync.mockReset().mockImplementation(async (uri: string) => mocks.files.get(uri) ?? "");
  mocks.createFileAsync.mockReset().mockImplementation(async (parentUri: string, name: string, mimeType: string) => {
    const extension = mimeType === "application/json" ? ".json" : mimeType === "text/csv" ? ".csv" : "";
    const uri = childUri(`${name}${extension}`);
    const children = mocks.directories.get(parentUri) ?? [];
    if (!children.includes(uri)) children.push(uri);
    mocks.directories.set(parentUri, children);
    mocks.files.set(uri, "");
    return uri;
  });
  mocks.writeAsStringAsync.mockReset().mockImplementation(async (uri: string, content: string) => { mocks.files.set(uri, content); });
  mocks.deleteAsync.mockReset().mockImplementation(async (uri: string) => {
    for (const [parentUri, children] of mocks.directories) {
      const index = children.indexOf(uri);
      if (index >= 0) children.splice(index, 1);
      if (parentUri === uri) mocks.directories.delete(parentUri);
    }
    mocks.directoryUris.delete(uri);
    mocks.files.delete(uri);
  });
  mocks.setItem.mockReset().mockImplementation(async (key: string, value: string) => { mocks.storage.set(key, value); });
  mocks.requestDirectoryPermissionsAsync.mockReset();
  mocks.storage.set("orangepos_remote_order_directory_uri_v1", mocks.rootUri);
  mocks.directories.set(mocks.rootUri, []);
});

describe("SAF 遠端訂單資料夾初始化", () => {
  it("Download 下已存在 OrangePOS 及精確子目錄時全部重用，不再建立同名資料夾", async () => {
    const downloadUri = "content://com.android.externalstorage.documents/tree/primary%3ADownload";
    mocks.directories.set(downloadUri, [mocks.rootUri]);
    addDirectory(mocks.rootUri, "incoming_orders");
    addDirectory(mocks.rootUri, "incoming_menus");
    addDirectory(mocks.rootUri, "ready_orders");
    mocks.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: true, directoryUri: downloadUri });
    mocks.getInfoAsync.mockRejectedValue(new Error("Function not implemented for content:// URIs"));
    const { bindRemoteOrderDirectory } = await import("./remote-order-storage");

    await expect(bindRemoteOrderDirectory()).resolves.toBe(mocks.rootUri);
    expect(mocks.readDirectoryAsync).toHaveBeenCalledWith(downloadUri);
    expect(mocks.readDirectoryAsync).toHaveBeenCalledWith(mocks.rootUri);
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
    expect(mocks.makeDirectoryAsync).not.toHaveBeenCalled();
    expect(mocks.setItem).toHaveBeenCalledWith("orangepos_remote_order_directory_uri_v1", mocks.rootUri);
  });

  it("先以 SAF 驗證選取的 OrangePOS 根目錄可讀，再持久化授權", async () => {
    mocks.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: true, directoryUri: mocks.rootUri });
    mocks.readDirectoryAsync.mockRejectedValueOnce(new Error("SAF directory read failed"));
    const { bindRemoteOrderDirectory } = await import("./remote-order-storage");

    await expect(bindRemoteOrderDirectory()).rejects.toThrow("SAF directory read failed");
    expect(mocks.setItem).not.toHaveBeenCalled();
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
  });

  it("先讀取既有精確名稱資料夾並快取，不呼叫 makeDirectoryAsync", async () => {
    const incomingUri = addDirectory(mocks.rootUri, "incoming_orders");
    addDirectory(mocks.rootUri, "incoming_menus");
    addDirectory(mocks.rootUri, "ready_orders");
    const { ensureRemoteOrderChildDirectory } = await import("./remote-order-storage");

    await expect(ensureRemoteOrderChildDirectory("incoming_orders")).resolves.toBe(incomingUri);
    await expect(ensureRemoteOrderChildDirectory("incoming_orders")).resolves.toBe(incomingUri);
    expect(mocks.makeDirectoryAsync).not.toHaveBeenCalled();
  });

  it("並行初始化共用同一個建立流程，每個正式目錄只建立一次", async () => {
    const { ensureRemoteOrderChildDirectory } = await import("./remote-order-storage");

    const [incomingUri, readyUri] = await Promise.all([
      ensureRemoteOrderChildDirectory("incoming_orders"),
      ensureRemoteOrderChildDirectory("ready_orders"),
    ]);
    expect(incomingUri).toBe(childUri("incoming_orders"));
    expect(readyUri).toBe(childUri("ready_orders"));
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledTimes(3);
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledWith(mocks.rootUri, "incoming_orders");
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledWith(mocks.rootUri, "incoming_menus");
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledWith(mocks.rootUri, "ready_orders");
  });

  it("初始化時只刪除空的 numbered duplicates，保留有內容的重複資料夾", async () => {
    const incomingUri = addDirectory(mocks.rootUri, "incoming_orders");
    const readyUri = addDirectory(mocks.rootUri, "ready_orders");
    const emptyIncomingDuplicate = addDirectory(mocks.rootUri, "incoming_orders (1)");
    const emptyReadyDuplicate = addDirectory(mocks.rootUri, "ready_orders (2)");
    const nonEmptyDuplicate = addDirectory(mocks.rootUri, "incoming_orders (3)", ["existing-order-file"]);
    const { ensureRemoteOrderChildDirectory } = await import("./remote-order-storage");

    await expect(ensureRemoteOrderChildDirectory("incoming_orders")).resolves.toBe(incomingUri);
    expect(mocks.deleteAsync).toHaveBeenCalledTimes(2);
    expect(mocks.deleteAsync).toHaveBeenCalledWith(emptyIncomingDuplicate);
    expect(mocks.deleteAsync).toHaveBeenCalledWith(emptyReadyDuplicate);
    expect(mocks.directories.get(mocks.rootUri)).toContain(nonEmptyDuplicate);
    expect(mocks.directories.get(mocks.rootUri)).toContain(incomingUri);
    expect(mocks.directories.get(mocks.rootUri)).toContain(readyUri);
  });

  it("讀取共享根目錄 helper_status.json 的 updatedAt 心跳", async () => {
    const statusUri = childUri("helper_status.json");
    mocks.directories.set(mocks.rootUri, [statusUri]);
    mocks.files.set(statusUri, JSON.stringify({ updatedAt: "2026-12-11T08:00:00.000Z" }));
    const { isRemoteHelperOnline } = await import("./remote-order-storage");

    await expect(isRemoteHelperOnline(Date.parse("2026-12-11T08:00:15.000Z"))).resolves.toBe(true);
    await expect(isRemoteHelperOnline(Date.parse("2026-12-11T08:00:16.000Z"))).resolves.toBe(false);
  });

  it("以 SAF 雙讀一致性回傳完整 menu_sync.json 字串，且不初始化或建立目錄", async () => {
    const menuUri = childUri("menu_sync.json");
    const completeJson = JSON.stringify({
      format: "orangepos.remote-menu", schemaVersion: 1, updatedBy: "helper",
      generatedAt: "2026-12-11T08:00:00.000Z", categories: [], products: [], modifierGroups: [],
    });
    mocks.directories.set(mocks.rootUri, [menuUri]);
    mocks.files.set(menuUri, completeJson);
    const { readRemoteMenuSyncFile } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).resolves.toBe(completeJson);
    expect(mocks.readAsStringAsync).toHaveBeenCalledTimes(2);
    expect(mocks.readAsStringAsync).toHaveBeenCalledWith(menuUri, { encoding: "utf8" });
    expect(mocks.makeDirectoryAsync).not.toHaveBeenCalled();
  });

  it("menu_sync.json缺席時以同一套SAF雙讀讀取helper_menu.json", async () => {
    const menuUri = childUri("helper_menu.json");
    const content = JSON.stringify({ categories: [{ id: "c1", name: "主餐" }], items: [{ id: "p1", name: "雞腿飯", categoryId: "c1", price: 120 }] });
    mocks.directories.set(mocks.rootUri, [menuUri]);
    mocks.files.set(menuUri, content);
    const { readRemoteMenuSyncFile } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).resolves.toBe(content);
    expect(mocks.readAsStringAsync).toHaveBeenCalledTimes(2);
    expect(mocks.readAsStringAsync).toHaveBeenCalledWith(menuUri, { encoding: "utf8" });
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
  });

  it("helper 正在改寫快照時拒絕套用讀取期間變動的內容", async () => {
    const menuUri = childUri("menu_sync.json");
    mocks.directories.set(mocks.rootUri, [menuUri]);
    mocks.files.set(menuUri, "first read");
    mocks.readAsStringAsync.mockResolvedValueOnce("first read").mockResolvedValueOnce("partial second read");
    const { readRemoteMenuSyncFile } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).rejects.toThrow("內容有變動");
  });

  it("menu_sync.json 缺檔時回傳 null，不作清空且不建立目錄", async () => {
    const { readRemoteMenuSyncFile } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).resolves.toBeNull();
    expect(mocks.readAsStringAsync).not.toHaveBeenCalled();
    expect(mocks.makeDirectoryAsync).not.toHaveBeenCalled();
  });

  it("依SAF實際內容超過1MB上限時拒絕讀取，不依賴content URI metadata", async () => {
    const menuUri = childUri("menu_sync.json");
    mocks.directories.set(mocks.rootUri, [menuUri]);
    mocks.files.set(menuUri, "x".repeat(1_000_001));
    const { readRemoteMenuSyncFile } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).rejects.toThrow("1 MB 安全上限");
    expect(mocks.readAsStringAsync).toHaveBeenCalledTimes(1);
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
  });

  it("SAF 讀回尚未寫完的 JSON 仍只回傳原始內容，由 parser 拒絕而不當成刪除", async () => {
    const menuUri = childUri("menu_sync.json");
    mocks.directories.set(mocks.rootUri, [menuUri]);
    mocks.files.set(menuUri, '{"updatedBy":"helper","categories":');
    const { readRemoteMenuSyncFile, readHelperMenuSnapshot } = await import("./remote-order-storage");

    await expect(readRemoteMenuSyncFile()).resolves.toBe('{"updatedBy":"helper","categories":');
    await expect(readHelperMenuSnapshot()).resolves.toBeNull();
  });

  it("讀取共享 print_templates.json 以 SAF 雙讀確認完整且不呼叫 content URI metadata", async () => {
    const templateUri = childUri("print_templates.json");
    const content = JSON.stringify({ updatedAt: 123, templates: { receipt: { paperWidthMm: 58 } } });
    mocks.directories.set(mocks.rootUri, [templateUri]);
    mocks.files.set(templateUri, content);
    const { readRemotePrintTemplatesFile } = await import("./remote-order-storage");

    await expect(readRemotePrintTemplatesFile()).resolves.toBe(content);
    expect(mocks.readAsStringAsync).toHaveBeenCalledTimes(2);
    expect(mocks.readAsStringAsync).toHaveBeenCalledWith(templateUri, { encoding: "utf8" });
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
    expect(mocks.makeDirectoryAsync).not.toHaveBeenCalled();
  });

  it("共享 print_templates.json 缺檔時回傳 null，讀取期間內容變動時拒絕採用", async () => {
    const { readRemotePrintTemplatesFile: readMissing } = await import("./remote-order-storage");
    await expect(readMissing()).resolves.toBeNull();
    expect(mocks.readAsStringAsync).not.toHaveBeenCalled();

    vi.resetModules();
    const templateUri = childUri("print_templates.json");
    mocks.directories.set(mocks.rootUri, [templateUri]);
    mocks.files.set(templateUri, "first");
    mocks.readAsStringAsync.mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    const { readRemotePrintTemplatesFile } = await import("./remote-order-storage");
    await expect(readRemotePrintTemplatesFile()).rejects.toThrow("內容有變動");
  });

  it("共享目錄輸出時刪除舊日期備份／CSV，再寫入今日雙檔，保留其他內容", async () => {
    const oldJson = childUri("OrangePOS_全機備份_20261210.json");
    const oldCsv = childUri("OrangePOS_營業報表明細_20261210.csv");
    const menuSnapshot = childUri("menu_sync.json");
    mocks.directories.set(mocks.rootUri, [oldJson, oldCsv, menuSnapshot]);
    mocks.files.set(oldJson, "old-json");
    mocks.files.set(oldCsv, "old-csv");
    const { writeRemoteSharedBackupFiles } = await import("./remote-order-storage");

    await expect(writeRemoteSharedBackupFiles([
      { fileName: "OrangePOS_全機備份_20261211.json", content: "{}", mimeType: "application/json" },
      { fileName: "OrangePOS_營業報表明細_20261211.csv", content: "\uFEFF標題", mimeType: "text/csv" },
    ])).resolves.toBe(true);

    expect(mocks.deleteAsync).toHaveBeenCalledWith(oldJson);
    expect(mocks.deleteAsync).toHaveBeenCalledWith(oldCsv);
    expect(mocks.createFileAsync).toHaveBeenCalledWith(mocks.rootUri, "OrangePOS_全機備份_20261211", "application/json");
    expect(mocks.createFileAsync).toHaveBeenCalledWith(mocks.rootUri, "OrangePOS_營業報表明細_20261211", "text/csv");
    expect(mocks.directories.get(mocks.rootUri)).toContain(menuSnapshot);
  });
});
