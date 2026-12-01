import { Buffer } from "buffer";
import { Linking, Platform } from "react-native";
import type { Order } from "./types";
import { lineTotal, money } from "./types";

const MAX_URI_LENGTH = 48_000;
export function formatReceiptText(order: Order, storeName: string): string {
  const lines = [storeName || "橘點 POS", `訂單：${order.number}`, `時間：${new Date(order.createdAt).toLocaleString("zh-TW", { hour12: false })}`, `用餐：${order.mode}${order.tableName ? ` · ${order.tableName}` : ""}${order.pickupNumber ? ` · 取餐 ${order.pickupNumber}` : ""}`, "--------------------------------"];
  for (const line of order.lines) {
    lines.push(`${line.name} x${line.quantity}  ${money(lineTotal(line))}`);
    for (const choice of line.choices) lines.push(`  ${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}${choice.unitPrice ? ` +${money(choice.unitPrice * choice.quantity)}` : ""}`);
  }
  lines.push("--------------------------------", `總計：${money(order.subtotal)}`);
  for (const payment of order.payments ?? []) lines.push(`付款（${payment.method}）：${money(payment.amount)}`);
  lines.push(`實收：${money(order.received)}`, `找零：${money(order.change)}`);
  if (order.phoneNumber) lines.push(`電話：${order.phoneNumber}`);
  if (order.note) lines.push(`備註：${order.note}`);
  return `${lines.join("\n")}\n\n\n`;
}
export function buildRawBtTextUri(text: string): string {
  const uri = `rawbt:${encodeURIComponent(text)}`;
  if (uri.length > MAX_URI_LENGTH) throw new Error("收據內容過長，請縮短備註或品項名稱後重試。");
  return uri;
}
export function buildRawBtBase64Uri(bytes: Uint8Array): string {
  if (bytes.byteLength > 4 * 1024 * 1024) throw new Error("列印資料超過 4 MB 上限。");
  const uri = `rawbt:base64,${Buffer.from(bytes).toString("base64")}`;
  if (uri.length > MAX_URI_LENGTH) throw new Error("列印資料超過 Android URI 長度限制；請改用純文字收據或縮小內容。");
  return uri;
}
export async function dispatchRawBtUri(uri: string, deps: { platform: string; canOpenURL: (url: string) => Promise<boolean>; openURL: (url: string) => Promise<unknown> }) {
  if (deps.platform !== "android") throw new Error("RawBT 列印橋接僅支援 Android，請在 Android 平板操作。");
  try {
    const available = await deps.canOpenURL("rawbt:");
    if (!available) throw new Error("RawBT 未安裝或無法開啟");
    await deps.openURL(uri);
  } catch { throw new Error("無法開啟 RawBT（可能尚未安裝）。請安裝／開啟 RawBT App，並在 RawBT 中設定／選擇打印機。"); }
  return { transport: "RawBT URI", message: "列印要求已交給 Android RawBT；不代表打印機已實際出紙。" };
}
export const printRawBtText = (text: string) => dispatchRawBtUri(buildRawBtTextUri(text), { platform: Platform.OS, canOpenURL: Linking.canOpenURL, openURL: Linking.openURL });
export const printRawBtBytes = (bytes: Uint8Array) => dispatchRawBtUri(buildRawBtBase64Uri(bytes), { platform: Platform.OS, canOpenURL: Linking.canOpenURL, openURL: Linking.openURL });
export function formatTestReceipt(title = "測試收據") { return `橘點 POS\n${title}\n訂單：TEST-001\n時間：${new Date().toLocaleString("zh-TW", { hour12: false })}\n用餐：外帶 · 測試單\n--------------------------------\n測試商品 A x2  NT$ 200\n測試商品 B x1  NT$ 80\n--------------------------------\n總計：NT$ 280\n實收：NT$ 300\n找零：NT$ 20\n\n\n`; }
