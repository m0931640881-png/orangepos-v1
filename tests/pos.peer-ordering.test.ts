import { describe, expect, it } from "vitest";
import { POS_BACKUP_VERSION, parsePosBackup, serializePosBackup } from "../lib/pos/backup";
import {
  applyPeerEditableMenuToState,
  assertPeerMessageSize,
  calculateCompressedImageSize,
  createPeerBranchStatus,
  createPeerEditableMenu,
  createPeerMenuSnapshot,
  getPeerPaymentOptions,
  preparePeerCustomerOrder,
  transitionPeerFulfillment,
  validatePeerEditableMenu,
} from "../lib/pos/peer-ordering";
import { normalizePosState, type PosState } from "../lib/pos/types";
import { seedState } from "../lib/pos/seed";
import { acceptQrOrderInState } from "../lib/pos/qr-order";
import { getOpenQrOrders } from "../lib/pos/orders";
import { createPeerRtcConfig, PEER_BRANCH_LOOKUP_TIMEOUT_MS, splitPeerMenuSnapshot } from "../lib/pos/peer-network";

const createdAt = "2026-12-05T04:00:00.000Z";
const fixture = (): PosState => {
  const state = structuredClone(seedState);
  state.peerOrderingSettings = {
    enabled: true,
    cashEnabled: true,
    bankTransferEnabled: true,
    bankCode: "013",
    bankAccount: "1234567890",
    bankHolder: "橘點商店",
    linePayEnabled: true,
    linePayQrImage: "data:image/png;base64,AA==",
  };
  return state;
};

const submission = (overrides: Record<string, unknown> = {}) => ({
  clientRequestId: "p2p-request-0001",
  mode: "外帶",
  customerName: "小明",
  phoneNumber: "0912345678",
  pickupTime: "2026-12-05T12:30",
  lines: [{
    productId: "p1",
    quantity: 2,
    choices: [{ groupId: "g-spicy", optionId: "sp1", quantity: 1 }],
  }],
  payment: { method: "cash" },
  ...overrides,
});

describe("PeerJS customer ordering host validation", () => {
  it("uses current POS prices and modifiers, ignores guest prices and never trusts guest paid state", () => {
    const result = preparePeerCustomerOrder(fixture(), submission({
      subtotal: 1,
      lines: [{
        productId: "p1",
        quantity: 2,
        unitPrice: 1,
        choices: [
          { groupId: "g-spicy", optionId: "sp1", quantity: 1, unitPrice: 90000 },
          { groupId: "g-extra", optionId: "ex1", quantity: 2, unitPrice: 0 },
        ],
      }],
      payment: { method: "cash", status: "paid" },
    }), () => "peer-line", createdAt);

    expect(result.duplicate).toBe(false);
    expect(result.order.subtotal).toBe(600);
    expect(result.order.lines[0].unitPrice).toBe(260);
    expect(result.order.lines[0].choices.find((choice) => choice.groupId === "g-extra")?.unitPrice).toBe(20);
    expect(result.order.p2pPayment).toEqual({ method: "cash", status: "awaiting-collection" });
    expect(result.order.customerName).toBe("小明");
    expect(result.order.source).toBe("qr");
  });

  it("keeps a newly saved PeerJS order pending until a cashier explicitly accepts it", () => {
    const state = fixture();
    const prepared = preparePeerCustomerOrder(state, submission(), () => "peer-pending", createdAt);
    const savedState = { ...state, orders: [prepared.order, ...state.orders] };

    expect(prepared.order.status).toBe("待接單");
    expect(prepared.order.acceptedAt).toBeUndefined();
    expect(savedState.activeQrOrderId).toBeUndefined();
    expect(getOpenQrOrders(savedState.orders)).toContain(prepared.order);

    const accepted = acceptQrOrderInState(savedState, prepared.order.id, [], null, createdAt);
    expect(accepted.order.status).toBe("已接單");
    expect(accepted.state.activeQrOrderId).toBe(prepared.order.id);
    expect(accepted.cart).toHaveLength(1);
  });

  it("allows dine-in without a table but rejects a removed host table", () => {
    const dineIn = preparePeerCustomerOrder(fixture(), submission({ mode: "內用", tableName: undefined }), () => "dine-line", createdAt);
    expect(dineIn.order.mode).toBe("內用");
    expect(dineIn.order.tableName).toBeUndefined();

    expect(() => preparePeerCustomerOrder(fixture(), submission({ mode: "內用", tableName: "不存在" }), () => "bad-table", createdAt))
      .toThrow("桌號已不存在");
  });

  it("requires the takeaway contact fields and valid pickup time", () => {
    expect(() => preparePeerCustomerOrder(fixture(), submission({ customerName: "  " }), () => "name", createdAt))
      .toThrow("取餐人稱呼");
    expect(() => preparePeerCustomerOrder(fixture(), submission({ phoneNumber: "" }), () => "phone", createdAt))
      .toThrow("聯絡電話");
    expect(() => preparePeerCustomerOrder(fixture(), submission({ pickupTime: "明天" }), () => "time", createdAt))
      .toThrow("有效的預計取餐時間");
  });

  it("validates transfer digits, LINE Pay consent, and server-side cash threshold", () => {
    expect(() => preparePeerCustomerOrder(fixture(), submission({ payment: { method: "bank-transfer", transferLastFive: "1234x" } }), () => "bank", createdAt))
      .toThrow("5 位數");
    expect(() => preparePeerCustomerOrder(fixture(), submission({ payment: { method: "bank-transfer", transferLastFive: "123456" } }), () => "bank-long", createdAt))
      .toThrow("5 位數");
    expect(() => preparePeerCustomerOrder(fixture(), submission({ payment: { method: "line-pay", linePayPaid: false } }), () => "line", createdAt))
      .toThrow("已完成掃碼付款");

    const state = fixture();
    state.peerOrderingSettings!.cashHiddenAtAmount = 500;
    expect(getPeerPaymentOptions(state.peerOrderingSettings, 520)).not.toContain("cash");
    expect(() => preparePeerCustomerOrder(state, submission({ payment: { method: "cash" } }), () => "cash-threshold", createdAt))
      .toThrow("不可用");
  });

  it("saves transfer and LINE Pay as awaiting verification with guest proof details only", () => {
    const transfer = preparePeerCustomerOrder(fixture(), submission({ payment: { method: "bank-transfer", transferLastFive: "98765", status: "paid" } }), () => "transfer-line", createdAt);
    expect(transfer.order.p2pPayment).toEqual({ method: "bank-transfer", status: "awaiting-verification", transferLastFive: "98765" });

    const linePay = preparePeerCustomerOrder(fixture(), submission({ payment: { method: "line-pay", linePayPaid: true, linePayNote: "已完成" } }), () => "linepay-line", createdAt);
    expect(linePay.order.p2pPayment).toEqual({ method: "line-pay", status: "awaiting-verification", linePayNote: "已完成" });
  });

  it("returns the same stored P2P order on an idempotent retry and rejects a key used by LAN QR", () => {
    const state = fixture();
    const first = preparePeerCustomerOrder(state, submission(), () => "first-line", createdAt);
    const persisted = { ...state, orders: [first.order, ...state.orders] };
    const retry = preparePeerCustomerOrder(persisted, submission({ payment: { method: "line-pay", linePayPaid: true } }), () => "unused", "2026-12-05T05:00:00.000Z");
    expect(retry.duplicate).toBe(true);
    expect(retry.order).toBe(first.order);

    const lanOrder = { ...first.order, p2pPayment: undefined };
    expect(() => preparePeerCustomerOrder({ ...state, orders: [lanOrder] }, submission(), () => "collision", createdAt))
      .toThrow("其他點餐來源");
  });

  it("rejects new orders while host ordering is disabled", () => {
    const state = fixture();
    state.peerOrderingSettings!.enabled = false;
    expect(() => preparePeerCustomerOrder(state, submission(), () => "disabled", createdAt))
      .toThrow("未開放");
  });

  it("refuses orders when the host is online but business is paused", () => {
    const state = fixture(); state.peerOrderingSettings!.businessOpen = false;
    expect(() => preparePeerCustomerOrder(state, submission(), () => "paused", createdAt)).toThrow("暫停外帶接單");
    expect(createPeerMenuSnapshot(state).acceptingOrders).toBe(false);
  });

  it("provides an up-to-date active menu snapshot with only relevant modifier groups", () => {
    const state = fixture();
    const menu = createPeerMenuSnapshot(state);
    expect(menu.protocolVersion).toBe(1);
    expect(menu.products.some((product) => product.id === "p1")).toBe(true);
    expect(menu.groups.every((group) => state.products.some((product) => product.active && product.groupIds.includes(group.id)))).toBe(true);
    expect(menu.payments.linePayQrImage).toBe(state.peerOrderingSettings!.linePayQrImage);
  });

  it("uses valid Cloudflare and Google STUN URIs with a four-candidate ICE pool", () => {
    const config = createPeerRtcConfig();
    expect(config.iceServers).toEqual([
      { urls: "stun:stun.cloudflare.com:3478" },
      { urls: "stun:stun.l.google.com:19302" },
    ]);
    expect(config.iceCandidatePoolSize).toBe(4);
  });

  it("times out branch lookup at eight seconds and separates QR image from the initial menu", () => {
    const snapshot = createPeerMenuSnapshot(fixture());
    const transfer = splitPeerMenuSnapshot(snapshot);
    expect(PEER_BRANCH_LOOKUP_TIMEOUT_MS).toBe(8_000);
    expect(transfer.linePayQrImage).toBe("data:image/png;base64,AA==");
    expect(transfer.menu.payments).not.toHaveProperty("linePayQrImage");
    expect(transfer.menu.products).toEqual(snapshot.products);
  });

  it("exports all products including inactive products while omitting branch-local image paths and printer routing", () => {
    const state = fixture();
    state.products[0].imageUri = "file:///branch/private/product.png";
    state.products[0].kitchenPrinterIds = ["kitchen-1"];
    state.products[1].active = false;
    const menu = createPeerEditableMenu(state);

    expect(menu.products).toHaveLength(state.products.length);
    expect(menu.products.find((product) => product.id === state.products[1].id)?.active).toBe(false);
    expect(menu.products.find((product) => product.id === state.products[0].id)).not.toHaveProperty("imageUri");
    expect(menu.products.find((product) => product.id === state.products[0].id)).not.toHaveProperty("kitchenPrinterIds");
  });

  it("rejects incompatible versions, duplicate IDs, invalid references, negative prices and oversized messages", () => {
    const original = createPeerEditableMenu(fixture());
    expect(() => validatePeerEditableMenu({ ...original, protocolVersion: 99 })).toThrow("版本不相容");

    const duplicate = structuredClone(original);
    duplicate.products[1].id = duplicate.products[0].id;
    expect(() => validatePeerEditableMenu(duplicate)).toThrow("商品 ID 重複");

    const missingGroup = structuredClone(original);
    missingGroup.products[0].groupIds = ["missing-group"];
    expect(() => validatePeerEditableMenu(missingGroup)).toThrow("不存在的群組");

    const negativePrice = structuredClone(original);
    negativePrice.products[0].price = -1;
    expect(() => validatePeerEditableMenu(negativePrice)).toThrow("有限非負金額");

    expect(() => assertPeerMessageSize({ content: "x".repeat(1_000_001) })).toThrow("超過 1 MB");
  });

  it("replaces only menu fields after validation and preserves settings, orders, local images and printer routing", () => {
    const state = fixture();
    state.products[0].imageUri = "file:///branch/private/product.png";
    state.products[0].kitchenPrinterIds = ["kitchen-1"];
    state.orders = [{
      id: "historical-order", number: "A01", createdAt, mode: "內用", subtotal: 10,
      lines: [{ id: "historical-line", productId: state.products[0].id, name: "舊商品快照", unitPrice: 10, quantity: 1, choices: [] }],
      payments: [], received: 10, change: 0, note: "", status: "已結帳",
    }];
    const menu = createPeerEditableMenu(state);
    menu.products[0].price += 5;

    const updated = applyPeerEditableMenuToState(state, menu);
    expect(updated.products[0].price).toBe(state.products[0].price + 5);
    expect(updated.products[0].imageUri).toBe("file:///branch/private/product.png");
    expect(updated.products[0].kitchenPrinterIds).toEqual(["kitchen-1"]);
    expect(updated.peerOrderingSettings).toBe(state.peerOrderingSettings);
    expect(updated.merchantProfile).toBe(state.merchantProfile);
    expect(updated.orders).toBe(state.orders);
    expect(updated.orders[0].lines[0].name).toBe("舊商品快照");
  });

  it("creates a read-only HQ summary containing no customer or order-line details", () => {
    const state = fixture();
    state.peerOrderingSettings!.enabled = true;
    state.orders = [{
      id: "private-order", number: "T001", mode: "外帶", createdAt, subtotal: 120,
      lines: [{ id: "private-line", productId: "p1", name: "奶茶", unitPrice: 120, quantity: 1, choices: [] }],
      customerName: "不應傳送的顧客姓名", phoneNumber: "0912345678", status: "待接單", source: "qr", payments: [], received: 0, change: 0, note: "",
      p2pPayment: { method: "bank-transfer", status: "awaiting-verification", transferLastFive: "98765" },
    }];
    const status = createPeerBranchStatus(state, { branchId: "op-a-001", displayName: "台中店", hqKey: "unused" }, createdAt);
    expect(status).toEqual({
      branchId: "op-a-001", storeName: "台中店", acceptingOrders: true,
      activeProductCount: state.products.filter((product) => product.active).length,
      pendingP2pOrderCount: 1, awaitingVerificationCount: 1, awaitingCollectionCount: 0, todayOrderCount: 1, businessOpen: true, checkedAt: createdAt,
    });
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("不應傳送");
    expect(serialized).not.toContain("0912345678");
    expect(serialized).not.toContain("98765");
    expect(serialized).not.toContain("奶茶");
  });

  it("enforces sequential fulfillment transitions separately from payment status", () => {
    expect(transitionPeerFulfillment("待接單", "製作中")).toBe("製作中");
    expect(transitionPeerFulfillment("製作中", "已完成")).toBe("已完成");
    expect(transitionPeerFulfillment("已完成", "已結案")).toBe("已結案");
    expect(() => transitionPeerFulfillment("待接單", "已完成")).toThrow("不可由");
  });

  it("keeps the line-pay QR image within 300 pixels while preserving aspect ratio", () => {
    expect(calculateCompressedImageSize(1200, 600)).toEqual({ width: 300, height: 150 });
    expect(calculateCompressedImageSize(200, 100)).toEqual({ width: 200, height: 100 });
  });
});

describe("PeerJS settings and orders in full backups", () => {
  it("round-trips P2P payment/contact records and settings in the strict current backup schema", () => {
    const state = fixture();
    const result = preparePeerCustomerOrder(state, submission({ payment: { method: "bank-transfer", transferLastFive: "12345" } }), () => "backup-line", createdAt);
    state.orders = [result.order, ...state.orders];
    const backup = parsePosBackup(serializePosBackup(state, {}));
    expect(backup.version).toBe(POS_BACKUP_VERSION);
    expect(backup.state.peerOrderingSettings?.bankAccount).toBe("1234567890");
    expect(backup.state.orders[0].p2pPayment).toEqual({ method: "bank-transfer", status: "awaiting-verification", transferLastFive: "12345" });
    expect(normalizePosState(backup.state as PosState).orders[0].customerName).toBe("小明");
  });

  it("keeps legacy versions 1 through 33 accepted without requiring P2P fields", () => {
    const current = JSON.parse(serializePosBackup(structuredClone(seedState), {})) as Record<string, any>;
    for (let version = 1; version < POS_BACKUP_VERSION; version += 1) {
      const legacy = structuredClone(current);
      legacy.version = version;
      delete legacy.state.peerOrderingSettings;
      for (const order of legacy.state.orders) {
        delete order.p2pPayment;
        delete order.customerName;
        delete order.pickupTime;
      }
      expect(parsePosBackup(JSON.stringify(legacy)).version).toBe(version);
    }
  });
});
