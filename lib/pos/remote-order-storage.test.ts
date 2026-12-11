import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rootUri: "content://com.android.externalstorage.documents/tree/primary%3ADownload%2FOrangePOS",
  directories: new Map<string, string[]>(),
  directoryUris: new Set<string>(),
  storage: new Map<string, string>(),
  getInfoAsync: vi.fn(),
  readDirectoryAsync: vi.fn(),
  makeDirectoryAsync: vi.fn(),
  deleteAsync: vi.fn(),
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
    makeDirectoryAsync: mocks.makeDirectoryAsync,
    deleteAsync: mocks.deleteAsync,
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
  mocks.storage.clear();
  mocks.getInfoAsync.mockReset().mockImplementation(async (uri: string) => ({ exists: mocks.directoryUris.has(uri), isDirectory: mocks.directoryUris.has(uri) }));
  mocks.readDirectoryAsync.mockReset().mockImplementation(async (uri: string) => {
    if (!mocks.directories.has(uri)) throw new Error("Not a directory");
    return [...(mocks.directories.get(uri) ?? [])];
  });
  mocks.makeDirectoryAsync.mockReset().mockImplementation(async (parentUri: string, name: string) => addDirectory(parentUri, name));
  mocks.deleteAsync.mockReset().mockImplementation(async (uri: string) => {
    for (const [parentUri, children] of mocks.directories) {
      const index = children.indexOf(uri);
      if (index >= 0) children.splice(index, 1);
      if (parentUri === uri) mocks.directories.delete(parentUri);
    }
    mocks.directoryUris.delete(uri);
  });
  mocks.setItem.mockReset().mockImplementation(async (key: string, value: string) => { mocks.storage.set(key, value); });
  mocks.storage.set("orangepos_remote_order_directory_uri_v1", mocks.rootUri);
  mocks.directories.set(mocks.rootUri, []);
});

describe("SAF 遠端訂單資料夾初始化", () => {
  it("先讀取既有精確名稱資料夾並快取，不呼叫 makeDirectoryAsync", async () => {
    const incomingUri = addDirectory(mocks.rootUri, "incoming_orders");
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
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledTimes(2);
    expect(mocks.makeDirectoryAsync).toHaveBeenCalledWith(mocks.rootUri, "incoming_orders");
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
});
