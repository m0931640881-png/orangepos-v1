import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: { OS: "android" as string },
  playNewOrderAlert: vi.fn(() => true),
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  scheduleNotificationAsync: vi.fn(async () => "notification-id"),
}));

vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: mocks.setNotificationHandler,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  scheduleNotificationAsync: mocks.scheduleNotificationAsync,
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: "timeInterval" },
}));
vi.mock("@/modules/orangepos-tone/src", () => ({ playNewOrderAlert: mocks.playNewOrderAlert }));

import { notifyNewIncomingHeldOrder, notifyNewQrOrder, playOrderAlertTestTone } from "./qr-order-alert";
import type { Order } from "./types";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.platform.OS = "android";
  mocks.playNewOrderAlert.mockReturnValue(true);
  mocks.setNotificationChannelAsync.mockResolvedValue(undefined);
  mocks.scheduleNotificationAsync.mockResolvedValue("notification-id");
});

describe("QR order sound mode forwarding", () => {
  it("plays the selected mode for a new QR order and suppresses the duplicate notification sound", async () => {
    const order = { id: "qr-order-1", number: "A001", tableName: "桌 1" } as Order;

    await notifyNewQrOrder(order, true, "voice2");

    expect(mocks.playNewOrderAlert).toHaveBeenCalledWith("voice2");
    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ sound: false, data: { orderId: "qr-order-1" } }),
    }));
  });

  it("plays the selected mode for incoming held orders and honors the disabled switch", async () => {
    const order = { id: "held-1", remoteOrderId: "remote-1", mode: "外帶" as const };

    await notifyNewIncomingHeldOrder(order, true, "kitchen");
    expect(mocks.playNewOrderAlert).toHaveBeenCalledWith("kitchen");

    vi.clearAllMocks();
    mocks.platform.OS = "android";
    await notifyNewIncomingHeldOrder(order, false, "doorbell");
    expect(mocks.playNewOrderAlert).not.toHaveBeenCalled();
    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ sound: false }),
    }));
  });

  it("uses voice1 by default and allows the settings screen to test a selected mode", () => {
    expect(playOrderAlertTestTone()).toBe(true);
    expect(playOrderAlertTestTone("doorbell")).toBe(true);
    expect(mocks.playNewOrderAlert).toHaveBeenNthCalledWith(1, "voice1");
    expect(mocks.playNewOrderAlert).toHaveBeenNthCalledWith(2, "doorbell");
  });
});
