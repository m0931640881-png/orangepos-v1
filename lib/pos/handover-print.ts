const waitMs = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Send two independently cut handover slips without touching printer transport internals. */
export async function sendHandoverReportPair<T>(
  send: (payload: Uint8Array) => Promise<T>,
  accountSlip: Uint8Array,
  productSlip: Uint8Array,
  wait: (milliseconds: number) => Promise<void> = waitMs,
): Promise<{ account: T; products: T }> {
  const account = await send(accountSlip);
  await wait(350);
  try {
    const products = await send(productSlip);
    return { account, products };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`帳務聯已送出，但商品統計聯送印失敗：${detail}`);
  }
}
