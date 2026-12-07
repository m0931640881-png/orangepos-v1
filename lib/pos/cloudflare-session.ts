import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "orangepos.cloudflare.access-token.v1";
const ADMIN_TOKEN_KEY = "orangepos.cloudflare.admin-token.v1";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

export async function saveCloudflareAccessToken(token: string): Promise<void> {
  if (!token || token.length > 8192) throw new Error("Worker 登入 token 格式無效。");
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("瀏覽器本機儲存不可用，登入 token 未能保存。");
    storage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function readCloudflareAccessToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return browserStorage()?.getItem(TOKEN_KEY) ?? null; }
    catch { return null; }
  }
  try { return await SecureStore.getItemAsync(TOKEN_KEY); }
  catch { return null; }
}

export async function clearCloudflareAccessToken(): Promise<void> {
  if (Platform.OS === "web") {
    try { browserStorage()?.removeItem(TOKEN_KEY); } catch { /* best-effort cleanup */ }
    return;
  }
  try { await SecureStore.deleteItemAsync(TOKEN_KEY); } catch { /* best-effort cleanup */ }
}

export async function readCloudflareAdminToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return browserStorage()?.getItem(ADMIN_TOKEN_KEY) ?? null; }
    catch { return null; }
  }
  try { return await SecureStore.getItemAsync(ADMIN_TOKEN_KEY); }
  catch { return null; }
}

export async function saveCloudflareAdminToken(token: string): Promise<void> {
  if (!token || token.length > 8192) throw new Error("管理 API token 格式無效。");
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("瀏覽器本機儲存不可用。");
    storage.setItem(ADMIN_TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(ADMIN_TOKEN_KEY, token);
}

export async function clearCloudflareAdminToken(): Promise<void> {
  if (Platform.OS === "web") {
    try { browserStorage()?.removeItem(ADMIN_TOKEN_KEY); } catch { /* best-effort cleanup */ }
    return;
  }
  try { await SecureStore.deleteItemAsync(ADMIN_TOKEN_KEY); } catch { /* best-effort cleanup */ }
}
