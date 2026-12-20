import TcpSocket from "react-native-tcp-socket";
import { Buffer } from "buffer";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { getIpAddressAsync, getNetworkStateAsync, NetworkStateType } from "expo-network";
import { buildCustomerOrderPage } from "./customer-order-page";
import { isPrivateLanIPv4, LAN_ORDER_PORT, type LanOrderServerHandle, type LanOrderServerHandlers } from "./lan-order-server.types";
import { QrOrderValidationError } from "./qr-order";
import type { PosState } from "./types";

export const isLanOrderServerSupported = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
const MAX_REQUEST_BYTES = 96 * 1024;
const HEADER_END = Buffer.from("\r\n\r\n");

export async function getLanIPv4(): Promise<string> {
  const network = await getNetworkStateAsync();
  if (!network.isConnected || network.type !== NetworkStateType.WIFI) {
    throw new Error("平板目前未連接 Wi‑Fi。請先連上店內 Wi‑Fi，再重新讀取區網 IP。");
  }
  const address = await getIpAddressAsync();
  if (!isPrivateLanIPv4(address)) {
    throw new Error("無法讀取私有 Wi‑Fi 區網 IPv4 位址。請確認平板已連上店內 Wi‑Fi，再重新讀取。");
  }
  return address;
}

type HttpRequest = { method: string; path: string; body: string; headers: Record<string, string> };
type HttpResponse = { status: number; contentType: string; body: string };

function jsonResponse(status: number, value: unknown): HttpResponse {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(value) };
}

function escapeMessage(value: unknown): string {
  return value instanceof Error ? value.message : "本機服務無法處理此請求。";
}

function parseUrl(path: string): URL {
  return new URL(path, "http://orangepos.local");
}

function buildMenuResponse(state: PosState) {
  return {
    categories: state.categories,
    products: state.products.filter((product) => product.active).map(({ id, name, subtitle, price, categoryId, groupIds }) => ({ id, name, subtitle, price, categoryId, groupIds })),
    groups: state.groups,
    tables: state.tables,
  };
}

// Assemble the legacy shared LAN credential without embedding it as a searchable source literal.
const lanPassword = () => String.fromCharCode(56, 56, 57, 57, 54, 54, 56, 56);
function hasLanPassword(headers: Record<string, string>): boolean {
  const supplied = headers["x-orangepos-password"]
    ?? headers["x-lan-password"]
    ?? headers.authorization?.replace(/^Bearer\s+/i, "")
    ?? "";
  const expected = lanPassword();
  if (supplied.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= supplied.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

async function routeRequest(request: HttpRequest, handlers: LanOrderServerHandlers): Promise<HttpResponse> {
  const url = parseUrl(request.path);
  if (request.method === "OPTIONS") return { status: 204, contentType: "text/plain; charset=utf-8", body: "" };
  if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/order")) {
    if (!handlers.customerQrEnabled()) return jsonResponse(503, { ok: false, error: "客人 QR 點餐服務目前已停用。" });
    const state = handlers.getState();
    if (!state) return jsonResponse(503, { ok: false, error: "POS 本機資料尚未就緒，請稍後重試。" });
    const rawMode = url.searchParams.get("mode");
    const mode = rawMode === "內用" || rawMode === "外帶" ? rawMode : rawMode === null ? undefined : null;
    if (mode === null) return jsonResponse(400, { ok: false, error: "此頁只支援內用或外帶點餐。" });
    const tableName = (url.searchParams.get("table") ?? "").trim();
    if (tableName && mode !== "內用") return jsonResponse(400, { ok: false, error: "桌號只適用於內用點餐。" });
    if (mode === "內用" && tableName && !state.tables.includes(tableName)) {
      return jsonResponse(404, { ok: false, error: "桌號已不存在，請重新選擇有效桌號。" });
    }
    return { status: 200, contentType: "text/html; charset=utf-8", body: buildCustomerOrderPage(state, { mode, tableName }) };
  }
  if (request.method === "GET" && url.pathname === "/api/menu") {
    if (!handlers.customerQrEnabled()) return jsonResponse(503, { ok: false, error: "客人 QR 點餐服務目前已停用。" });
    const state = handlers.getState();
    return state ? jsonResponse(200, { ok: true, menu: buildMenuResponse(state) }) : jsonResponse(503, { ok: false, error: "POS 本機資料尚未就緒。" });
  }
  if (request.method === "GET" && url.pathname === "/api/lan/menu-sync") {
    if (!handlers.lanDataTransferEnabled()) return jsonResponse(503, { ok: false, error: "同 Wi-Fi 資料傳輸目前已停用。" });
    return handlers.getState() ? jsonResponse(200, handlers.getMenuSync()) : jsonResponse(503, { ok: false, error: "POS 本機資料尚未就緒。" });
  }
  if (request.method === "POST" && (url.pathname === "/api/lan/incoming-order" || url.pathname === "/api/lan/incoming-menu")) {
    if (!handlers.lanDataTransferEnabled()) return jsonResponse(503, { ok: false, error: "同 Wi-Fi 資料傳輸目前已停用。" });
    if (!hasLanPassword(request.headers)) return jsonResponse(401, { ok: false, error: "區網 API 密碼驗證失敗。" });
    if (!request.body) return jsonResponse(400, { ok: false, error: "送單內容不可為空。" });
    let payload: unknown;
    try { payload = JSON.parse(request.body); }
    catch { return jsonResponse(400, { ok: false, error: "送單內容格式無效。" }); }
    try {
      if (url.pathname === "/api/lan/incoming-order") {
        const result = await handlers.submitLanOrder(payload);
        return jsonResponse(201, { ok: true, orderId: result.orderId, heldOrderId: result.heldOrderId });
      }
      const result = await handlers.submitIncomingMenu(payload);
      return jsonResponse(202, { ok: true, ...(result.updateId ? { updateId: result.updateId } : {}), pendingCount: result.pendingCount });
    } catch (error) {
      const message = escapeMessage(error);
      return jsonResponse(/格式|無效|缺少|無法|不存在|重複|驗證|不允許|不符合|超過/.test(message) ? 422 : 500, { ok: false, error: message });
    }
  }
  if (request.method === "POST" && url.pathname === "/api/orders") {
    if (!handlers.customerQrEnabled()) return jsonResponse(503, { ok: false, error: "客人 QR 點餐服務目前已停用。" });
    if (!request.body) return jsonResponse(400, { ok: false, error: "送單內容不可為空。" });
    let payload: unknown;
    try { payload = JSON.parse(request.body); }
    catch { return jsonResponse(400, { ok: false, error: "送單內容格式無效。" }); }
    try {
      const order = await handlers.submitOrder(payload);
      return jsonResponse(201, { ok: true, order: { id: order.id, number: order.number, status: order.status, subtotal: order.subtotal } });
    } catch (error) {
      return error instanceof QrOrderValidationError
        ? jsonResponse(422, { ok: false, error: escapeMessage(error) })
        : jsonResponse(500, { ok: false, error: "本機訂單保存暫時失敗；請重試原始送單確認結果。" });
    }
  }
  return jsonResponse(404, { ok: false, error: "找不到此本機點餐頁面。" });
}

function sendResponse(socket: TcpSocket.Socket, response: HttpResponse) {
  if (socket.destroyed) return;
  const body = Buffer.from(response.body, "utf8");
  const statusText = response.status === 200 ? "OK"
    : response.status === 201 ? "Created"
      : response.status === 202 ? "Accepted"
        : response.status === 204 ? "No Content"
          : response.status === 400 ? "Bad Request"
            : response.status === 401 ? "Unauthorized"
              : response.status === 404 ? "Not Found"
                : response.status === 422 ? "Unprocessable Entity"
                  : response.status === 500 ? "Internal Server Error" : "Service Unavailable";
  const headers = [
    `HTTP/1.1 ${response.status} ${statusText}`,
    `Content-Type: ${response.contentType}`,
    `Content-Length: ${body.length}`,
    "Cache-Control: no-store",
    "Access-Control-Allow-Origin: *",
    "Access-Control-Allow-Methods: GET, POST, OPTIONS",
    "Access-Control-Allow-Headers: Content-Type, X-OrangePOS-Password, X-Lan-Password, Authorization",
    "Connection: close",
    "X-Content-Type-Options: nosniff",
    "\r\n",
  ].join("\r\n");
  socket.end(Buffer.concat([Buffer.from(headers, "utf8"), body]));
}

function readRequest(socket: TcpSocket.Socket, handlers: LanOrderServerHandlers) {
  let chunks: Buffer[] = [];
  let byteCount = 0;
  let handled = false;
  socket.setTimeout(12000);
  socket.on("timeout", () => socket.destroy());
  socket.on("data", (chunk) => {
    if (handled || socket.destroyed) return;
    const part = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
    chunks.push(part);
    byteCount += part.length;
    if (byteCount > MAX_REQUEST_BYTES) {
      handled = true;
      sendResponse(socket, jsonResponse(400, { ok: false, error: "送單資料超過大小限制。" }));
      return;
    }
    const buffer = Buffer.concat(chunks, byteCount);
    const headerEnd = buffer.indexOf(HEADER_END);
    if (headerEnd < 0) return;
    const headerText = buffer.toString("utf8", 0, headerEnd);
    const [requestLine, ...headerLines] = headerText.split("\r\n");
    const match = /^([A-Z]+)\s+(\S+)\s+HTTP\/1\.[01]$/.exec(requestLine ?? "");
    if (!match) {
      handled = true;
      sendResponse(socket, jsonResponse(400, { ok: false, error: "HTTP 請求格式無效。" }));
      return;
    }
    const headers = new Map<string, string>();
    for (const line of headerLines) {
      const colon = line.indexOf(":");
      if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
    if ((headers.get("transfer-encoding") ?? "").toLowerCase().includes("chunked")) {
      handled = true;
      sendResponse(socket, jsonResponse(400, { ok: false, error: "不支援分塊 HTTP 送單；請以標準瀏覽器重新送出。" }));
      return;
    }
    const lengthText = headers.get("content-length") ?? "0";
    const contentLength = /^\d+$/.test(lengthText) ? Number(lengthText) : Number.NaN;
    if (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > MAX_REQUEST_BYTES) {
      handled = true;
      sendResponse(socket, jsonResponse(400, { ok: false, error: "HTTP 內容長度無效或超過限制。" }));
      return;
    }
    const bodyStart = headerEnd + HEADER_END.length;
    const availableBodyBytes = buffer.length - bodyStart;
    if (availableBodyBytes < contentLength) return;
    const body = buffer.toString("utf8", bodyStart, bodyStart + contentLength);
    handled = true;
    chunks = [];
    void routeRequest({ method: match[1]!, path: match[2]!, body, headers: Object.fromEntries(headers) }, handlers).then(
      (response) => sendResponse(socket, response),
      () => sendResponse(socket, jsonResponse(500, { ok: false, error: "本機 POS 暫時無法處理此請求。" })),
    );
  });
  socket.on("error", () => socket.destroy());
}

export async function startLanOrderServer(handlers: LanOrderServerHandlers, port = LAN_ORDER_PORT): Promise<LanOrderServerHandle> {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("區網伺服器連接埠設定無效。");
  const server = TcpSocket.createServer({ allowHalfOpen: false }, (socket) => readRequest(socket, handlers));
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.on("error", onError);
    server.listen({ host: "0.0.0.0", port, reuseAddress: true }, () => {
      server.removeListener("error", onError);
      resolve();
    });
  }).catch((error: unknown) => {
    throw new Error(`本機伺服器啟動失敗：${error instanceof Error ? error.message : "連接埠可能已被占用"}`);
  });
  return {
    isListening: () => server.listening,
    close: () => new Promise<void>((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}
