import { Redirect, useLocalSearchParams, usePathname } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { CustomerOrderWebView } from "./customer-order.web";

export default function WebEntryRoute() {
  const params = useLocalSearchParams<{ host?: string | string[]; mode?: string | string[]; store?: string | string[]; storeId?: string | string[]; table?: string | string[] }>();
  const pathname = usePathname();
  const first = (value?: string | string[]) => Array.isArray(value) ? value[0] : value;
  const storeId = first(params.storeId) ?? first(params.store) ?? first(params.host);
  if (pathname === "/order" || pathname.startsWith("/customer-order") || params.host !== undefined || params.store !== undefined || params.storeId !== undefined) {
    if (!storeId?.trim()) return <View style={styles.page}><Text style={styles.title}>點餐連結無效</Text><Text style={styles.message}>顧客點餐連結缺少有效商家 ID。</Text></View>;
    return <CustomerOrderWebView storeIdOverride={storeId} />;
  }
  return <Redirect href="/(tabs)" />;
}

const styles = StyleSheet.create({ page: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "#F6F2EB" }, title: { color: "#292724", fontSize: 20, fontWeight: "900" }, message: { color: "#716B64", fontSize: 13, textAlign: "center", marginTop: 8 } });
