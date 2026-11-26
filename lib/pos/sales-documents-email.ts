import { Platform } from "react-native";

export type SalesDocumentsEmailRequest = {
  fileName: string;
  bytes: Uint8Array;
  recipients: string[];
  subject: string;
  body: string;
};

export async function emailSalesDocuments(request: SalesDocumentsEmailRequest): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./sales-documents-email.web");
    return web.emailSalesDocumentsWeb(request);
  }
  const native = await import("./sales-documents-email.native");
  return native.emailSalesDocumentsNative(request);
}
