import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { Order } from "./types";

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
