import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { getBrowserRuntime } from "./browser-runtime";
import type { Category, ModifierGroup, Product } from "./types";
import { buildProductWorkbook, parseProductWorkbook } from "./product-catalog-spreadsheet";
import { parseSharedMenuWorkbook } from "./shared-menu-spreadsheet";
import type { FirebaseSharedMenu } from "./firebase-realtime-model";

const PRODUCT_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function productWorkbookFileName(date = new Date()): string {
  const datePart = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `orangepos-products-${datePart}.xlsx`;
}

export async function exportProductWorkbook(products: Product[], categories: Category[], groups: ModifierGroup[] = []): Promise<string> {
  const fileName = productWorkbookFileName();
  const bytes = buildProductWorkbook(products, categories, groups);
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能。");
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const url = browser.URL.createObjectURL(new Blob([buffer], { type: PRODUCT_XLSX_MIME }));
    const anchor = browser.document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    browser.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    browser.window.setTimeout(() => browser.URL.revokeObjectURL(url), 30_000);
    return "商品 Excel 已下載至本機。";
  }
  const file = new File(Paths.document, fileName);
  file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) return "商品 Excel 已保存於 App 文件區；此裝置目前沒有可用的系統分享功能。";
  await Sharing.shareAsync(file.uri, { mimeType: PRODUCT_XLSX_MIME, dialogTitle: "匯出商品 Excel", UTI: "org.openxmlformats.spreadsheetml.sheet" });
  return "商品 Excel 已保存於 App 文件區並開啟系統分享。";
}

export async function selectProductWorkbook(current?: Pick<FirebaseSharedMenu, "categories" | "products" | "groups">): Promise<{ fileName: string; rows: ReturnType<typeof parseProductWorkbook>; menu: FirebaseSharedMenu } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [PRODUCT_XLSX_MIME, "application/vnd.ms-excel", "application/octet-stream"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (asset.size !== undefined && asset.size > 32 * 1024 * 1024) throw new Error("商品 Excel 檔超過 32 MB，無法匯入。");
  const bytes = asset.file
    ? new Uint8Array(await asset.file.arrayBuffer())
    : await new File(asset.uri).bytes();
  return { fileName: asset.name, rows: parseProductWorkbook(bytes), menu: parseSharedMenuWorkbook(bytes, current) };
}
