import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "@orangepos/rawbt-pending-receipts/v1";
const MAX_ATTEMPTS_PER_RUN = 3;
export type PendingReceipt = {
  id: string;
  orderId: string;
  text: string;
  queuedAt: string;
  attempts: number;
  lastError?: string;
};
export type ReceiptSender = (text: string) => Promise<{ message: string }>;

async function readQueue(): Promise<PendingReceipt[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PendingReceipt =>
      !!item && typeof item.id === "string" && typeof item.orderId === "string" &&
      typeof item.text === "string" && typeof item.queuedAt === "string" && Number.isInteger(item.attempts),
    );
  } catch { return []; }
}
async function writeQueue(queue: PendingReceipt[]) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
}
export const getPendingReceipts = readQueue;

export async function enqueueReceipt(orderId: string, text: string): Promise<PendingReceipt[]> {
  if (!orderId.trim() || !text) throw new Error("待列印收據缺少訂單編號或內容。");
  const queue = await readQueue();
  const existing = queue.find((item) => item.orderId === orderId);
  if (existing) return queue;
  if (queue.length >= 100) throw new Error("待列印收據佇列已達 100 張上限；請先開啟 RawBT 重試或人工確認後再列印新收據。");
  const next = [...queue, { id: orderId, orderId, text, queuedAt: new Date().toISOString(), attempts: 0 }];
  await writeQueue(next);
  return next;
}

export async function retryReceipt(orderId: string, send: ReceiptSender, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<{ delivered: boolean; message: string; queue: PendingReceipt[] }> {
  let queue = await readQueue();
  const item = queue.find((entry) => entry.orderId === orderId);
  if (!item) return { delivered: true, message: "此收據已不在待列印佇列。", queue };
  let lastError = item.lastError ?? "RawBT 未能接收列印要求。";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_RUN; attempt += 1) {
    try {
      const result = await send(item.text);
      queue = queue.filter((entry) => entry.orderId !== orderId);
      await writeQueue(queue);
      return { delivered: true, message: result.message, queue };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "RawBT 列印要求傳送失敗。";
      queue = queue.map((entry) => entry.orderId === orderId ? { ...entry, attempts: entry.attempts + 1, lastError } : entry);
      await writeQueue(queue);
      if (attempt < MAX_ATTEMPTS_PER_RUN) await wait(400 * 2 ** (attempt - 1));
    }
  }
  return { delivered: false, message: `${MAX_ATTEMPTS_PER_RUN} 次自動重試仍失敗，收據已保留在待列印佇列。${lastError}`, queue };
}

export async function removePendingReceipt(orderId: string): Promise<PendingReceipt[]> {
  const next = (await readQueue()).filter((item) => item.orderId !== orderId);
  await writeQueue(next);
  return next;
}
