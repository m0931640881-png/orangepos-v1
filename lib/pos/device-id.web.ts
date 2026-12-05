const DEVICE_ID_KEY = "orangepos.device-id.v1";
const DEVICE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createDeviceId(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) throw new Error("此瀏覽器無法建立安全的裝置識別碼，請使用 HTTPS 的最新版瀏覽器。");
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getOrCreateDeviceId(): Promise<string> {
  try {
    const saved = globalThis.localStorage.getItem(DEVICE_ID_KEY);
    if (saved && DEVICE_ID_PATTERN.test(saved)) return saved;
    const deviceId = createDeviceId();
    globalThis.localStorage.setItem(DEVICE_ID_KEY, deviceId);
    return deviceId;
  } catch {
    throw new Error("無法在本機保存裝置識別碼，請確認瀏覽器儲存空間並使用 HTTPS 後再試。");
  }
}
