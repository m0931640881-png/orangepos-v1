import { describe, expect, it } from "vitest";
import { POS_BACKUP_VERSION, parsePosBackup, serializePosBackup } from "../lib/pos/backup";
import { prepareQrOrder, acceptQrOrderInState, settleQrOrderInState } from "../lib/pos/qr-order";
import { normalizePosState, type CartLine, type PosState } from "../lib/pos/types";
import { seedState } from "../lib/pos/seed";
import { isPrivateLanIPv4 } from "../lib/pos/lan-order-server.types";
import { buildCustomerOrderPage } from "../lib/pos/customer-order-page";

const now = "2026-11-26T09:00:00.000Z";
const changed = "2026-11-26T09:05:00.000Z";

function stateFixture(): PosState {
  return structuredClone(seedState);
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    clientRequestId: "qr-request-0001",
    mode: "外帶",
    lines: [{
      productId: "p1",
      quantity: 2,
      choices: [{ groupId: "g-spicy", optionId: "sp1", quantity: 1 }],
    }],
    ...overrides,
  };
}

function lineForPayment(): CartLine {
  return {
    id: "qr-line-payment",
    productId: "p1",
    name: "梅花豬鍋",
    unitPrice: 260,
    quantity: 2,
    choices: [{ groupId: "g-spicy", groupName: "辣度", optionId: "sp1", optionName: "小辣", unitPrice: 0, quantity: 1 }],
  };
}

function createPendingOrder(state = stateFixture()) {
  const prepared = prepareQrOrder(state, payload(), (() => { let i = 0; return () => `line-${++i}`; })(), now);
  const withOrder = { ...state, orders: [prepared.order, ...state.orders] };
  return { state: withOrder, order: prepared.order };
}

describe("Wi-Fi QR customer order validation", () => {
  it("recalculates prices from the POS menu and ignores all client-supplied price fields", () => {
    const result = prepareQrOrder(stateFixture(), payload({
      price: 0,
      subtotal: 0,
      lines: [{ productId: "p1", quantity: 2, unitPrice: 1, price: 0, choices: [
        { groupId: "g-spicy", optionId: "sp1", quantity: 1, unitPrice: 9999, price: 9999 },
        { groupId: "g-extra", optionId: "ex1", quantity: 2, price: 0 },
      ] }],
    }), () => "line-price", now);
    expect(result.order.lines[0].unitPrice).toBe(260);
    expect(result.order.lines[0].choices.find((choice) => choice.groupId === "g-extra")?.unitPrice).toBe(20);
    expect(result.order.subtotal).toBe(600);
  });

  it("requires all required groups and enforces single-select cardinality and quantity", () => {
    const state = stateFixture();
    expect(() => prepareQrOrder(state, payload({ lines: [{ productId: "p1", quantity: 1, choices: [] }] }), () => "line-required", now))
      .toThrow("尚未完成必選客製");
    expect(() => prepareQrOrder(state, payload({ lines: [{ productId: "p1", quantity: 1, choices: [
      { groupId: "g-spicy", optionId: "sp1", quantity: 1 },
      { groupId: "g-spicy", optionId: "sp2", quantity: 1 },
    ] }] }), () => "line-single", now)).toThrow("只能選擇一個選項");
    expect(() => prepareQrOrder(state, payload({ lines: [{ productId: "p1", quantity: 1, choices: [
      { groupId: "g-spicy", optionId: "sp1", quantity: 2 },
    ] }] }), () => "line-single-qty", now)).toThrow("份數必須為 1");
  });

  it("supports multi-select option quantities and charges each selected portion", () => {
    const result = prepareQrOrder(stateFixture(), payload({ lines: [{ productId: "p1", quantity: 2, choices: [
      { groupId: "g-spicy", optionId: "sp1", quantity: 1 },
      { groupId: "g-extra", optionId: "ex1", quantity: 3 },
      { groupId: "g-extra", optionId: "ex3", quantity: 2 },
    ] }] }), () => "line-multi", now);
    expect(result.order.subtotal).toBe(700);
  });

  it("rejects a removed table and a product that has been taken off sale", () => {
    const state = stateFixture();
    expect(() => prepareQrOrder(state, payload({ mode: "內用", tableName: "NO-SUCH-TABLE" }), () => "line-table", now))
      .toThrow("桌號已不存在");
    state.products.find((product) => product.id === "p1")!.active = false;
    expect(() => prepareQrOrder(state, payload(), () => "line-stop", now)).toThrow("已停售");
  });

  it("builds one generic QR landing page with a required dine-in table selector", () => {
    const state = stateFixture();
    state.tables = ["A 桌", "B 桌"];
    const page = buildCustomerOrderPage(state, {});
    expect(page).toContain("請選擇用餐方式");
    expect(page).toContain("內用請先選擇桌號");
    expect(page).toContain("內用請先選擇桌號，才能開始點餐。");
    expect(page).toContain("if(selectedMode==='內用'&&!tableName)");
    const inlineScript = page.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1];
    expect(inlineScript).toBeTruthy();
    expect(() => new Function(inlineScript!)).not.toThrow();
    const menuJson = page.match(/<script id="menu-data" type="application\/json">([^<]*)<\/script>/)?.[1];
    expect(JSON.parse(menuJson!).tables).toEqual(["A 桌", "B 桌"]);
    const legacyPage = buildCustomerOrderPage(state, { mode: "內用", tableName: "A 桌" });
    const legacyContext = legacyPage.match(/<script id="context-data" type="application\/json">([^<]*)<\/script>/)?.[1];
    expect(JSON.parse(legacyContext!)).toEqual({ mode: "內用", tableName: "A 桌" });
  });

  it("omits sold-out products from the customer QR menu while keeping active products", () => {
    const state = stateFixture();
    const activeProduct = state.products.find((product) => product.active && product.id !== "p1");
    expect(activeProduct).toBeDefined();
    state.products.find((product) => product.id === "p1")!.active = false;
    const page = buildCustomerOrderPage(state, { mode: "外帶" });
    const menuJson = page.match(/<script id="menu-data" type="application\/json">([^<]*)<\/script>/)?.[1];
    expect(menuJson).toBeTruthy();
    const menu = JSON.parse(menuJson!);
    expect(menu.products.map((product: { id: string }) => product.id)).not.toContain("p1");
    expect(menu.products.map((product: { id: string }) => product.id)).toContain(activeProduct!.id);
    expect(menu.tables).toEqual(state.tables);
  });

  it("rejects an order whose duplicate merged item quantity exceeds 99", () => {
    const state = stateFixture();
    const line = { productId: "p1", quantity: 99, choices: [{ groupId: "g-spicy", optionId: "sp1", quantity: 1 }] };
    expect(() => prepareQrOrder(state, payload({ lines: [line, line] }), () => "line-overflow", now))
      .toThrow("同一客製品項數量不可超過 99");
  });

  it("returns the original order when the same idempotency key is replayed", () => {
    const state = stateFixture();
    const first = prepareQrOrder(state, payload(), () => "line-idempotent", now);
    const persisted = { ...state, orders: [first.order] };
    const replay = prepareQrOrder(persisted, payload({ lines: [{ productId: "p10", quantity: 1, choices: [] }] }), () => "unused", changed);
    expect(first.duplicate).toBe(false);
    expect(replay.duplicate).toBe(true);
    expect(replay.order).toBe(first.order);
    expect(persisted.orders).toHaveLength(1);
  });

  it("accepts an internal QR order only when the cashier cart is empty", () => {
    const { state, order } = createPendingOrder();
    const occupiedCart = [{ id: "cashier-line", productId: "p10", name: "黃金泡菜", unitPrice: 60, quantity: 1, choices: [] }];
    expect(() => acceptQrOrderInState(state, order.id, occupiedCart, null, changed))
      .toThrow("購物車已有商品");
    expect(state.orders[0].status).toBe("待接單");
    expect(state.activeQrOrderId).toBeUndefined();
  });

  it("records acceptance separately, restores the order cart, and avoids reloading over itself", () => {
    const { state, order } = createPendingOrder();
    const accepted = acceptQrOrderInState(state, order.id, [], null, changed);
    expect(accepted.order.status).toBe("已接單");
    expect(accepted.order.statusHistory).toEqual([
      { status: "待接單", changedAt: now },
      { status: "已接單", changedAt: changed },
    ]);
    expect(accepted.state.activeQrOrderId).toBe(order.id);
    expect(accepted.cart).toEqual(order.lines);
    const reopened = acceptQrOrderInState(accepted.state, order.id, accepted.cart, order.id, changed);
    expect(reopened.alreadyLoaded).toBe(true);
    expect(reopened.state).toBe(accepted.state);
    expect(reopened.cart).toBe(accepted.cart);
  });

  it("settles by manual payment on the same QR order without creating a second sale", () => {
    const { state, order } = createPendingOrder();
    const accepted = acceptQrOrderInState(state, order.id, [], null, changed);
    const paymentTime = "2026-11-26T09:10:00.000Z";
    const settled = settleQrOrderInState(
      accepted.state,
      order.id,
      [lineForPayment()],
      [{ method: "現金", amount: 600 }],
      600,
      0,
      "櫃檯人工收款",
      paymentTime,
    );
    expect(settled.state.orders).toHaveLength(1);
    expect(settled.order.id).toBe(order.id);
    expect(settled.order.number).toBe(order.number);
    expect(settled.order.source).toBe("qr");
    expect(settled.order.subtotal).toBe(520);
    expect(settled.order.received).toBe(600);
    expect(settled.order.payments).toEqual([{ method: "現金", amount: 600 }]);
    expect(settled.order.status).toBe("已結帳");
    expect(settled.order.statusHistory?.map((event) => event.status)).toEqual(["待接單", "已接單", "已結帳"]);
    expect(settled.order.statusHistory?.at(-1)?.changedAt).toBe(paymentTime);
    expect(settled.state.activeQrOrderId).toBeUndefined();
  });

  it("refuses QR settlement when the order is no longer the active cashier order", () => {
    const { state, order } = createPendingOrder();
    const accepted = acceptQrOrderInState(state, order.id, [], null, changed);
    expect(() => settleQrOrderInState({ ...accepted.state, activeQrOrderId: "another-order" }, order.id, [lineForPayment()], [], 520, 0, "", changed))
      .toThrow("掃碼訂單狀態已變更");
  });
});

describe("QR orders in local JSON backups", () => {
  it("round-trips the current accepted QR order backup and restores its active cashier cart reference", () => {
    const { state, order } = createPendingOrder();
    const accepted = acceptQrOrderInState(state, order.id, [], null, changed);
    const parsed = parsePosBackup(serializePosBackup(accepted.state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.orders[0].source).toBe("qr");
    expect(parsed.state.orders[0].clientRequestId).toBe("qr-request-0001");
    expect(parsed.state.activeQrOrderId).toBe(order.id);
    const restored = normalizePosState(parsed.state as PosState);
    expect(restored.activeQrOrderId).toBe(order.id);
    expect(restored.orders[0].status).toBe("已接單");
    expect(restored.orders[0].lines).toEqual(order.lines);
  });

  it("continues accepting legacy backup versions 1 through 11 without QR-only fields", () => {
    const source = JSON.parse(serializePosBackup(structuredClone(seedState), {})) as Record<string, any>;
    for (let version = 1; version <= 11; version += 1) {
      const backup = structuredClone(source);
      backup.version = version;
      delete backup.state.activeQrOrderId;
      for (const order of backup.state.orders) {
        delete order.source;
        delete order.clientRequestId;
        delete order.acceptedAt;
      }
      const parsed = parsePosBackup(JSON.stringify(backup));
      expect(parsed.version).toBe(version);
      expect(parsed.state.activeQrOrderId).toBeUndefined();
    }
  });
});


describe("LAN IPv4 scope", () => {
  it("only accepts private RFC1918 addresses for local Wi-Fi QR links", () => {
    for (const address of ["10.0.0.2", "172.16.0.4", "172.31.255.254", "192.168.1.20"]) {
      expect(isPrivateLanIPv4(address)).toBe(true);
    }
    for (const address of ["8.8.8.8", "172.32.0.1", "100.64.0.1", "127.0.0.1", "169.254.1.1", "bad.ip"]) {
      expect(isPrivateLanIPv4(address)).toBe(false);
    }
  });
});


describe("customer page retry safety", () => {
  it("persists and restores the exact pending payload and disables cart editing during retry", () => {
    const html = buildCustomerOrderPage(stateFixture(), { mode: "外帶" });
    expect(html).toContain("orangepos-pending-order-payload");
    expect(html).toContain("const cart=pendingBody?pendingBody.lines.map");
    expect(html).toContain("body:JSON.stringify(body)");
    expect(html).toContain("function cartChange(index,delta){if(pendingBody)return;");
    expect(html).toContain("重試原送單，確認是否已送達");
    expect(html).toContain("確認櫃檯未收到後，重新開始點餐");
  });
});
