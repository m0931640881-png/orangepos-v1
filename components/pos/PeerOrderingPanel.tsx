import { StyleSheet, Text, View } from "react-native";
import type { Order, PeerFulfillmentStatus, PeerOrderingSettings, PosState } from "@/lib/pos/types";
import type { PeerCustomerOrderSubmission } from "@/lib/pos/peer-ordering";
import type { PeerEditableMenu } from "@/lib/pos/peer-ordering";

export type PeerOrderingPanelProps = {
  state: PosState;
  onSaveSettings(settings: PeerOrderingSettings): Promise<void>;
  onSubmitOrder(submission: PeerCustomerOrderSubmission): Promise<Order>;
  onConfirmPayment(orderId: string): Promise<void>;
  onUpdateFulfillment(orderId: string, status: PeerFulfillmentStatus): Promise<void>;
  onExportBackup(): Promise<string>;
  onImportBackup(): Promise<string>;
  onApplyRemoteMenu?(menu: PeerEditableMenu): Promise<void>;
};

export function PeerOrderingPanel(_props: PeerOrderingPanelProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>PeerJS 顧客點餐</Text>
      <Text style={styles.message}>
        PeerJS 顧客點餐僅提供 Android Chrome／Web 網頁版；原生 Android App 與 iOS App 不支援此功能。請在 Android Chrome 開啟 POS 網頁使用。
      </Text>
    </View>
  );
}

export default PeerOrderingPanel;

const styles = StyleSheet.create({
  container: { padding: 16, borderRadius: 12, borderWidth: 1, borderColor: "#F0D5C8", backgroundColor: "#FFF5EE", gap: 7 },
  title: { color: "#302A26", fontSize: 15, fontWeight: "900" },
  message: { color: "#716A64", fontSize: 12, lineHeight: 18 },
});
