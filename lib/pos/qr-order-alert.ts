import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { playNewOrderAlert } from "@/modules/orangepos-tone/src";
import type { HeldOrder, Order, ScanOrderAlertSoundMode } from "./types";

export const QR_ORDER_NOTIFICATION_CHANNEL = "qr-new-orders-v2";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function prepareQrOrderAlertChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(QR_ORDER_NOTIFICATION_CHANNEL, {
    name: "掃碼新訂單提醒",
    importance: Notifications.AndroidImportance.HIGH,
    sound: null,
    vibrationPattern: [0, 220, 120, 220],
    enableVibrate: true,
  });
}

function orderAlertTrigger(): Notifications.SchedulableNotificationTriggerInput {
  return Platform.OS === "android"
    ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false, channelId: QR_ORDER_NOTIFICATION_CHANNEL }
    : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false };
}

function notificationSoundEnabled(soundEnabled: boolean): boolean | "default" {
  // Android audio is played immediately through the native module to avoid a duplicate OS ding.
  return Platform.OS === "android" ? false : soundEnabled ? "default" : false;
}

export async function notifyNewQrOrder(
  order: Order,
  soundEnabled = true,
  soundMode: ScanOrderAlertSoundMode = "voice1",
): Promise<void> {
  if (Platform.OS === "web") return;
  await prepareQrOrderAlertChannel();
  if (soundEnabled && Platform.OS === "android") playNewOrderAlert(soundMode);
  const detail = order.tableName ? `${order.tableName} · ` : "";
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "收到掃碼新訂單",
      body: `${detail}${order.number} 已進入待接單區，請至櫃檯查看。`,
      sound: notificationSoundEnabled(soundEnabled),
      data: { orderId: order.id },
    },
    trigger: orderAlertTrigger(),
  });
}

export async function notifyNewIncomingHeldOrder(
  order: Pick<HeldOrder, "id" | "remoteOrderId" | "mode" | "tableName" | "phoneNumber" | "pickupTime">,
  soundEnabled = true,
  soundMode: ScanOrderAlertSoundMode = "voice1",
): Promise<void> {
  if (Platform.OS === "web") return;
  await prepareQrOrderAlertChannel();
  if (soundEnabled && Platform.OS === "android") playNewOrderAlert(soundMode);
  const context = order.mode === "內用"
    ? `內用${order.tableName ? ` · ${order.tableName}` : ""}`
    : order.mode === "電話"
      ? `電話訂單${order.phoneNumber ? ` · ${order.phoneNumber}` : ""}`
      : "外帶";
  const pickup = order.pickupTime ? ` · 預計 ${order.pickupTime}` : "";
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "收到掃碼新訂單",
      body: `${context}${pickup} · ${order.remoteOrderId ?? order.id} 已進入掛單區。`,
      sound: notificationSoundEnabled(soundEnabled),
      data: { heldOrderId: order.id, orderId: order.remoteOrderId },
    },
    trigger: orderAlertTrigger(),
  });
}

export function playOrderAlertTestTone(mode: ScanOrderAlertSoundMode = "voice1"): boolean {
  return playNewOrderAlert(mode);
}
