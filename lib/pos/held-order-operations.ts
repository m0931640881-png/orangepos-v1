import { lineTotal, type CartLine, type HeldOrder, type Order } from "./types";

function cloneLine(line: CartLine, id = line.id, quantity = line.quantity): CartLine {
  return {
    ...line,
    id,
    quantity,
    choices: line.choices.map((choice) => ({ ...choice })),
  };
}

function orderContext(order: HeldOrder): string {
  if (order.mode === "內用") return order.tableName?.trim() || "內用未指定桌號";
  if (order.mode === "電話") return order.phoneNumber?.trim() || "電話訂單";
  return "外帶訂單";
}

export function mergeHeldOrders(
  orders: readonly HeldOrder[],
  mergedAt: string,
  createId: () => string,
): HeldOrder {
  if (orders.length < 2) throw new Error("請至少選擇兩筆掛單並單。");
  if (new Set(orders.map((order) => order.id)).size !== orders.length) {
    throw new Error("並單清單含有重複掛單。");
  }
  const first = orders[0];
  if (!first || orders.some((order) => order.mode !== first.mode)) {
    throw new Error("不同用餐方式的掛單不能並單。");
  }
  if (first.mode === "電話") {
    const firstPhone = first.phoneNumber?.trim() ?? "";
    if (orders.some((order) => (order.phoneNumber?.trim() ?? "") !== firstPhone)) {
      throw new Error("電話訂單僅能與相同電話號碼的掛單並單。");
    }
  }

  const seenLineIds = new Set<string>();
  const lines = orders.flatMap((order) => order.lines.map((line) => {
    let id = line.id;
    if (seenLineIds.has(id)) {
      id = createId();
      while (!id || seenLineIds.has(id)) id = createId();
    }
    seenLineIds.add(id);
    return cloneLine(line, id);
  }));
  const tableNames = [...new Set(orders.map((order) => order.tableName?.trim() || "未指定桌號"))];
  const note = orders
    .map((order) => ({ context: orderContext(order), note: order.note.trim() }))
    .filter((entry) => entry.note)
    .map((entry) => `${entry.context} 備註：${entry.note}`)
    .join("\n");

  return {
    ...first,
    heldAt: mergedAt,
    ...(first.mode === "內用" ? { tableName: tableNames.join("＋") || undefined } : {}),
    ...(first.mode === "電話" ? { phoneNumber: first.phoneNumber?.trim() || undefined } : {}),
    note,
    lines,
  };
}

export function splitHeldOrder(
  order: HeldOrder,
  quantitiesToMove: Readonly<Record<string, number>>,
  newOrderId: string,
  heldAt: string,
  createLineId: () => string,
): { remaining: HeldOrder; split: HeldOrder } {
  if (!newOrderId || newOrderId === order.id) throw new Error("分單識別碼無效。");
  const knownLineIds = new Set(order.lines.map((line) => line.id));
  if (Object.keys(quantitiesToMove).some((lineId) => !knownLineIds.has(lineId))) {
    throw new Error("分單內容已變更，請重新操作。");
  }

  let movedCount = 0;
  let remainingCount = 0;
  const remainingLines: CartLine[] = [];
  const splitLines: CartLine[] = [];
  const usedIds = new Set(order.lines.map((line) => line.id));

  for (const line of order.lines) {
    const quantity = quantitiesToMove[line.id] ?? 0;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > line.quantity) {
      throw new Error(`「${line.name}」的分單數量無效。`);
    }
    movedCount += quantity;
    remainingCount += line.quantity - quantity;
    if (quantity < line.quantity) remainingLines.push(cloneLine(line, line.id, line.quantity - quantity));
    if (quantity > 0) {
      let splitLineId = line.id;
      if (quantity < line.quantity) {
        splitLineId = createLineId();
        if (!splitLineId || usedIds.has(splitLineId)) throw new Error("無法建立新的分單品項識別碼。");
        usedIds.add(splitLineId);
      }
      splitLines.push(cloneLine(line, splitLineId, quantity));
    }
  }

  if (movedCount === 0) throw new Error("請先選擇要分出的品項數量。");
  if (remainingCount === 0) throw new Error("分單後原掛單不可為空；請至少留一件品項在原單。");

  return {
    remaining: { ...order, lines: remainingLines },
    split: {
      ...order,
      id: newOrderId,
      heldAt,
      lines: splitLines,
    },
  };
}

export function heldOrderToPrintOrder(order: HeldOrder): Order {
  return {
    id: order.id,
    number: `H-${order.id}`,
    createdAt: order.heldAt,
    mode: order.mode,
    ...(order.tableName ? { tableName: order.tableName } : {}),
    ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
    ...(order.phoneNumber ? { phoneNumber: order.phoneNumber } : {}),
    ...(order.customerName ? { customerName: order.customerName } : {}),
    ...(order.pickupTime ? { pickupTime: order.pickupTime } : {}),
    ...(order.remoteOrderId ? { remoteOrderId: order.remoteOrderId } : {}),
    ...((order.sourceType ?? (order.remoteOrderId ? "remote" : undefined)) ? { sourceType: order.sourceType ?? "remote" } : {}),
    ...(order.readyNotifiedAt ? { readyNotifiedAt: order.readyNotifiedAt } : {}),
    lines: order.lines.map((line) => cloneLine(line)),
    subtotal: order.lines.reduce((sum, line) => sum + lineTotal(line), 0),
    payments: [],
    received: 0,
    change: 0,
    note: order.note,
    source: "pos",
  };
}
