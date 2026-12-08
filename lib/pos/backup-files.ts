import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { normalizePosState, type PosState } from "./types";
import { parsePosBackup, serializePosBackup, type PosBackup } from "./backup";

function mimeForUri(uri: string): string {
  const path = uri.split(/[?#]/, 1)[0].toLowerCase();
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

async function imageAsDataUri(uri: string): Promise<string> {
  if (uri.startsWith("data:image/")) return uri;
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("無法讀取商品圖片；備份未建立。");
    const blob = await response.blob();
    const dataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("圖片讀取失敗"));
      reader.onerror = () => reject(new Error("圖片讀取失敗"));
      reader.readAsDataURL(blob);
    });
    if (!dataUri.startsWith("data:image/")) throw new Error("商品圖片格式不支援；備份未建立。");
    return dataUri;
  }
  try {
    const source = new File(uri);
    if (!source.exists) throw new Error();
    return `data:${mimeForUri(uri)};base64,${await source.base64()}`;
  } catch {
    throw new Error("無法讀取某項本機商品圖片；備份未建立。");
  }
}

export async function createPosBackupJsonPayload(state: PosState): Promise<string> {
  const images: Record<string, string> = {};
  for (const product of state.products) {
    if (product.imageUri && !images[product.imageUri]) images[product.imageUri] = await imageAsDataUri(product.imageUri);
  }
  const json = serializePosBackup(state, images);
  parsePosBackup(json);
  return json;
}

function decodeDataUri(dataUri: string): { mime: string; base64: string } {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUri);
  if (!match) throw new Error("備份內含無效的商品圖片；尚未變更本機資料。");
  return { mime: match[1], base64: match[2] };
}

export function restorePosBackup(backup: PosBackup): PosState {
  if (Platform.OS === "web") {
    return normalizePosState({
      ...backup.state,
      products: backup.state.products.map((product) => product.imageUri
        ? { ...product, imageUri: backup.images[product.imageUri] }
        : product),
    } as PosState);
  }
  const products = backup.state.products.map((product, index) => {
    if (!product.imageUri) return product;
    const { mime, base64 } = decodeDataUri(backup.images[product.imageUri]);
    const extension = mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1];
    const target = new File(Paths.document, `orangepos-restored-${Date.now()}-${index}.${extension}`);
    target.write(base64, { encoding: "base64" });
    return { ...product, imageUri: target.uri };
  });
  return normalizePosState({ ...backup.state, products } as PosState);
}
