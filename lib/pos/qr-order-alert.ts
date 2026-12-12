import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { HeldOrder, Order } from "./types";

export const QR_ORDER_NOTIFICATION_CHANNEL = "qr-new-orders-v1";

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
    sound: "default",
    vibrationPattern: [0, 220, 120, 220],
    enableVibrate: true,
  });
}

export async function notifyNewQrOrder(order: Order): Promise<void> {
  if (Platform.OS === "web") return;
  const detail = order.tableName ? `${order.tableName} · ` : "";
  const trigger: Notifications.SchedulableNotificationTriggerInput = Platform.OS === "android"
    ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false, channelId: QR_ORDER_NOTIFICATION_CHANNEL }
    : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false };
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "收到掃碼新訂單",
      body: `${detail}${order.number} 已進入待接單區，請至櫃檯查看。`,
      sound: "default",
      data: { orderId: order.id },
    },
    trigger,
  });
}


export async function notifyNewIncomingHeldOrder(order: Pick<HeldOrder, "id" | "remoteOrderId" | "mode" | "tableName" | "phoneNumber" | "pickupTime">): Promise<void> {
  if (Platform.OS === "web") return;
  await prepareQrOrderAlertChannel();
  const context = order.mode === "內用"
    ? `內用${order.tableName ? ` · ${order.tableName}` : ""}`
    : order.mode === "電話"
      ? `電話訂單${order.phoneNumber ? ` · ${order.phoneNumber}` : ""}`
      : "外帶";
  const pickup = order.pickupTime ? ` · 預計 ${order.pickupTime}` : "";
  const trigger: Notifications.SchedulableNotificationTriggerInput = Platform.OS === "android"
    ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false, channelId: QR_ORDER_NOTIFICATION_CHANNEL }
    : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, repeats: false };
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "收到掃碼新訂單",
      body: `${context}${pickup} · ${order.remoteOrderId ?? order.id} 已進入掛單區。`,
      sound: "default",
      data: { heldOrderId: order.id, orderId: order.remoteOrderId },
    },
    trigger,
  });
}
