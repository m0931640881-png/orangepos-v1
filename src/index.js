const MAX_MENU_BYTES = 1_000_000;
const MAX_ORDER_BYTES = 64_000;
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const encoder = new TextEncoder();

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const clampText = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const normalizeLogin = (value) => String(value ?? "").trim().toLowerCase();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const fromB64url = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - text.length % 4) % 4)), (char) => char.charCodeAt(0));
const json = (value, status = 200, extra = {}) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra } });
const fail = (status, message) => json({ error: message }, status);
const nowSeconds = () => Math.floor(Date.now() / 1000);
const randomHex = (length = 16) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (value) => value.toString(16).padStart(2, "0")).join("");

export function normalizeStoreId(value) {
  const id = clampText(value, 80).toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) ? id : "";
}

export function validateMenuRecord(value) {
  if (!isRecord(value) || !Array.isArray(value.categories) || !Array.isArray(value.products) || !Array.isArray(value.groups)) return false;
  if (value.categories.length > 200 || value.products.length > 5000 || value.groups.length > 300) return false;
  const categories = new Set();
  for (const row of value.categories) {
    if (!isRecord(row) || typeof row.id !== "string" || !row.id.trim() || row.id.length > 120 || typeof row.name !== "string" || row.name.length > 160 || typeof row.color !== "string" || typeof row.sort !== "number" || !Number.isFinite(row.sort) || categories.has(row.id)) return false;
    categories.add(row.id);
  }
  const groups = new Map();
  for (const row of value.groups) {
    if (!isRecord(row) || typeof row.id !== "string" || !row.id.trim() || row.id.length > 120 || typeof row.name !== "string" || row.name.length > 160 || typeof row.required !== "boolean" || typeof row.multi !== "boolean" || !Array.isArray(row.options) || row.options.length > 100 || groups.has(row.id)) return false;
    const optionIds = new Set();
    for (const option of row.options) {
      if (!isRecord(option) || typeof option.id !== "string" || !option.id.trim() || option.id.length > 120 || typeof option.name !== "string" || option.name.length > 160 || typeof option.price !== "number" || !Number.isFinite(option.price) || option.price < 0 || optionIds.has(option.id)) return false;
      optionIds.add(option.id);
    }
    groups.set(row.id, row);
  }
  const products = new Set();
  for (const row of value.products) {
    if (!isRecord(row) || typeof row.id !== "string" || !row.id.trim() || row.id.length > 120 || typeof row.name !== "string" || row.name.length > 160 || typeof row.subtitle !== "string" || typeof row.price !== "number" || !Number.isFinite(row.price) || row.price < 0 || typeof row.categoryId !== "string" || !categories.has(row.categoryId) || !Array.isArray(row.groupIds) || row.groupIds.length > 40 || row.groupIds.some((id) => typeof id !== "string" || !groups.has(id)) || typeof row.active !== "boolean" || products.has(row.id)) return false;
    products.add(row.id);
  }
  return value.updatedAt === undefined || (typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt));
}

/** Validate customer input against the current D1 menu and compute all prices server-side. */
export function validateCustomerOrder(menu, input) {
  if (!validateMenuRecord(menu)) throw new Error("店家菜單尚未準備完成，請稍後再試。");
  if (!isRecord(input) || typeof input.clientRequestId !== "string" || !/^[A-Za-z0-9_-]{8,120}$/.test(input.clientRequestId)) throw new Error("訂單識別碼無效，請重新整理後再試。");
  if (input.mode !== "內用" && input.mode !== "外帶") throw new Error("用餐方式無效。");
  const tableName = clampText(input.tableName, 40);
  if (input.mode === "內用" && !tableName) throw new Error("內用訂單必須填寫桌號。");
  const note = clampText(input.note, 300);
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50) throw new Error("訂單必須包含 1 至 50 個品項。");
  const products = new Map(menu.products.map((product) => [product.id, product]));
  const groups = new Map(menu.groups.map((group) => [group.id, group]));
  let totalAmount = 0;
  const lines = input.lines.map((line) => {
    if (!isRecord(line) || typeof line.productId !== "string" || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99 || !Array.isArray(line.choices) || line.choices.length > 40) throw new Error("訂單品項格式無效。");
    const product = products.get(line.productId);
    if (!product || product.active !== true) throw new Error("訂單包含不存在或已停售的商品，請重新載入菜單。");
    const allowedGroupIds = new Set(product.groupIds);
    const selections = new Map();
    let optionTotal = 0;
    const choices = line.choices.map((choice) => {
      if (!isRecord(choice) || typeof choice.groupId !== "string" || typeof choice.optionId !== "string" || !Number.isInteger(choice.quantity) || choice.quantity < 1 || choice.quantity > 99) throw new Error("客製選項格式無效。");
      const group = groups.get(choice.groupId);
      if (!group || !allowedGroupIds.has(group.id)) throw new Error("訂單包含不適用於商品的客製群組。");
      if (!group.multi && choice.quantity !== 1) throw new Error(`客製群組「${group.name}」為單選，份數必須為 1。`);
      const key = group.id;
      const ids = selections.get(key) ?? new Set();
      if (ids.has(choice.optionId)) throw new Error("同一客製選項不可重複提交。");
      ids.add(choice.optionId);
      selections.set(key, ids);
      if (!group.multi && ids.size > 1) throw new Error(`客製群組「${group.name}」只能選一項。`);
      const option = group.options.find((item) => item.id === choice.optionId);
      if (!option) throw new Error("訂單包含不存在的客製選項。");
      optionTotal += option.price * choice.quantity;
      return { groupId: group.id, optionId: option.id, quantity: choice.quantity, optionPrice: option.price };
    });
    for (const groupId of product.groupIds) {
      const group = groups.get(groupId);
      if (group?.required && !selections.has(groupId)) throw new Error(`商品「${product.name}」必須選擇「${group.name}」。`);
    }
    const lineAmount = (product.price + optionTotal) * line.quantity;
    totalAmount += lineAmount;
    return { productId: product.id, productName: product.name, unitPrice: product.price, quantity: line.quantity, choices, lineAmount };
  });
  if (!Number.isSafeInteger(Math.round(totalAmount)) || totalAmount < 0 || totalAmount > 100_000_000) throw new Error("訂單金額超出可接受範圍。");
  return { clientRequestId: input.clientRequestId, mode: input.mode, ...(input.mode === "內用" ? { tableName } : {}), note, lines, totalAmount: Math.round(totalAmount) };
}

function corsHeaders() {
  return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Admin-Token", "Access-Control-Max-Age": "86400" };
}
async function bodyJson(request, limit) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > limit) throw new Error("請求內容過大。");
  const text = await request.text();
  if (encoder.encode(text).byteLength > limit) throw new Error("請求內容過大。");
  try { return JSON.parse(text); } catch { throw new Error("請求內容不是有效 JSON。"); }
}
function requireDb(env) {
  if (!env.DB || typeof env.DB.prepare !== "function") throw new Error("Cloudflare D1 binding DB 尚未設定。請依部署說明完成 pos-db 綁定。");
  return env.DB;
}
async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" }, key, 256);
  return `pbkdf2$310000$${b64url(salt)}$${b64url(bits)}`;
}
async function verifyPassword(password, encoded) {
  const parts = String(encoded ?? "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2" || parts[1] !== "310000") return false;
  try {
    const salt = fromB64url(parts[2]);
    const expected = fromB64url(parts[3]);
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const actual = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" }, key, 256);
    if (actual.byteLength !== expected.byteLength) return false;
    const actualBytes = new Uint8Array(actual);
    let difference = 0;
    for (let index = 0; index < actualBytes.length; index += 1) difference |= actualBytes[index] ^ expected[index];
    return difference === 0;
  } catch { return false; }
}
async function hmacKey(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Worker secret SESSION_SECRET 未設定或少於 32 個字元。");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function issueToken(storeId, deviceId, secret) {
  const header = b64url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = b64url(encoder.encode(JSON.stringify({ sub: storeId, did: deviceId, iat: nowSeconds(), exp: nowSeconds() + TOKEN_TTL_SECONDS })));
  const data = `${header}.${payload}`;
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(data));
  return `${data}.${b64url(signature)}`;
}
async function auth(request, env) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const [header, payload, signature, extra] = token.split(".");
  if (!header || !payload || !signature || extra) return null;
  try {
    const data = `${header}.${payload}`;
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), fromB64url(signature), encoder.encode(data));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!normalizeStoreId(claims.sub) || typeof claims.did !== "string" || !claims.did || !Number.isInteger(claims.exp) || claims.exp <= nowSeconds()) return null;
    return { storeId: claims.sub, deviceId: claims.did };
  } catch { return null; }
}
async function requireAuth(request, env, db) {
  const session = await auth(request, env);
  if (!session) return { response: fail(401, "登入工作階段無效或已過期，請重新登入。") };
  const store = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(session.storeId).first();
  if (!store || !store.is_active) return { response: fail(403, "此商家帳號已刪除或停用。") };
  return { session, store };
}
function publicStore(row) {
  const lastSeen = Number(row.last_seen ?? 0);
  return { storeId: row.store_id, username: row.username, storeName: row.store_name, isActive: Boolean(row.is_active), enableScan: Boolean(row.enable_scan), customerOrderingEnabled: Boolean(row.customer_ordering_enabled), isOpen: Boolean(row.is_open), online: Boolean(row.online && Date.now() - lastSeen < 60_000), maxDevices: row.max_devices, updatedAt: row.updated_at, lastSeen };
}
async function updateDevicePresence(db, session) {
  const stamp = Date.now();
  await db.prepare("UPDATE store_devices SET last_seen = ? WHERE store_id = ? AND device_id = ?").bind(stamp, session.storeId, session.deviceId).run();
  await db.prepare("UPDATE stores SET online = 1, last_seen = ?, updated_at = ? WHERE store_id = ?").bind(stamp, stamp, session.storeId).run();
}
async function issueLoginResponse(db, env, row, deviceId) {
  const token = await issueToken(row.store_id, deviceId, env.SESSION_SECRET);
  return json({ token, expiresIn: TOKEN_TTL_SECONDS, store: publicStore(row) });
}
async function api(request, env) {
  const db = requireDb(env);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  const method = request.method.toUpperCase();

  if (method === "GET" && path === "health") return json({ ok: true, service: "orangepos-d1-worker", timestamp: Date.now() });

  if (method === "POST" && path === "auth/register") {
    const input = await bodyJson(request, 16_000);
    const storeName = clampText(input?.storeName, 120);
    const storeId = normalizeStoreId(input?.storeId ?? input?.username);
    const username = normalizeLogin(input?.username ?? storeId);
    const password = typeof input?.password === "string" ? input.password : "";
    const deviceId = clampText(input?.deviceId, 160);
    if (!storeName) return fail(400, "請輸入商家名稱。");
    if (!storeId || !/^[a-z0-9]+$/.test(storeId) || username !== storeId) return fail(400, "商家帳號僅可使用英文字母與數字。");
    if (password.length < 4 || password.length > 256) return fail(400, "商家密碼需為 4 至 256 個字元。");
    if (!deviceId) return fail(400, "裝置識別碼無效。");
    const stamp = Date.now();
    const passwordHash = await hashPassword(password);
    try {
      await db.prepare("INSERT INTO stores (store_id, username, store_name, password_hash, is_active, enable_scan, customer_ordering_enabled, is_open, online, max_devices, created_at, updated_at, last_seen) VALUES (?, ?, ?, ?, 1, 0, 0, 0, 1, 1, ?, ?, ?)").bind(storeId, username, storeName, passwordHash, stamp, stamp, stamp).run();
      await db.prepare("INSERT INTO store_devices (store_id, device_id, device_name, bound_at, last_seen) VALUES (?, ?, ?, ?, ?)").bind(storeId, deviceId, "未命名裝置", stamp, stamp).run();
    } catch (error) {
      const detail = String(error?.message ?? error);
      if (/UNIQUE|constraint/i.test(detail)) return fail(409, "此商家帳號已存在，請改用登入或其他帳號。");
      throw error;
    }
    const created = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(storeId).first();
    return issueLoginResponse(db, env, created, deviceId);
  }

  if (method === "POST" && path === "auth/login") {
    const input = await bodyJson(request, 16_000);
    const username = normalizeLogin(input?.username);
    const password = typeof input?.password === "string" ? input.password : "";
    const deviceId = clampText(input?.deviceId, 160);
    if (!username || !password || !deviceId) return fail(400, "請輸入商家帳號、密碼及有效裝置識別碼。");
    const row = await db.prepare("SELECT * FROM stores WHERE lower(trim(store_id)) = ? OR lower(trim(username)) = ? LIMIT 1").bind(username, username).first();
    if (!row) return fail(404, "商家帳號不存在，請重新登入或聯絡總部。");
    if (!await verifyPassword(password, row.password_hash)) return fail(401, "商家密碼錯誤。");
    if (!row.is_active) return fail(403, "此商家帳號已停用。");
    return issueLoginResponse(db, env, row, deviceId);
  }

  if (method === "POST" && path === "store/device") {
    const session = await auth(request, env);
    if (!session) return fail(401, "登入工作階段無效或已過期，請重新登入。");
    const input = await bodyJson(request, 4000);
    const deviceId = clampText(input?.deviceId, 160);
    if (deviceId !== session.deviceId) return fail(403, "裝置識別碼與登入工作階段不符。");
    const row = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(session.storeId).first();
    if (!row || !row.is_active) return fail(403, "此商家帳號已刪除或停用。");
    const existing = await db.prepare("SELECT device_id FROM store_devices WHERE store_id = ? AND device_id = ?").bind(session.storeId, deviceId).first();
    if (!existing) {
      const count = await db.prepare("SELECT COUNT(*) AS count FROM store_devices WHERE store_id = ?").bind(session.storeId).first();
      if (Number(count?.count ?? 0) >= Number(row.max_devices ?? 1)) return fail(409, `此商家已達授權台數上限（目前 ${count.count} / ${row.max_devices} 台）。`);
      const stamp = Date.now();
      await db.prepare("INSERT INTO store_devices (store_id, device_id, device_name, bound_at, last_seen) VALUES (?, ?, ?, ?, ?)").bind(session.storeId, deviceId, "未命名裝置", stamp, stamp).run();
    }
    await updateDevicePresence(db, session);
    return json({ store: publicStore(row) });
  }

  if (method === "GET" && path === "store") {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    await updateDevicePresence(db, verified.session);
    const row = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(verified.session.storeId).first();
    return json({ store: publicStore(row) });
  }

  if (method === "POST" && path === "store/presence") {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    await updateDevicePresence(db, verified.session);
    return json({ ok: true, lastSeen: Date.now() });
  }

  if (method === "PATCH" && path === "store") {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    const input = await bodyJson(request, 4000);
    const changes = {};
    if (input?.isOpen !== undefined) {
      if (typeof input.isOpen !== "boolean") return fail(400, "isOpen 必須為布林值。");
      changes.is_open = input.isOpen ? 1 : 0;
    }
    if (input?.customerOrderingEnabled !== undefined) {
      if (typeof input.customerOrderingEnabled !== "boolean") return fail(400, "customerOrderingEnabled 必須為布林值。");
      changes.customer_ordering_enabled = input.customerOrderingEnabled ? 1 : 0;
    }
    if (!Object.keys(changes).length) return fail(400, "沒有可更新的商家設定。");
    const fields = Object.keys(changes).map((key) => `${key} = ?`).join(", ");
    await db.prepare(`UPDATE stores SET ${fields}, updated_at = ? WHERE store_id = ?`).bind(...Object.values(changes), Date.now(), verified.session.storeId).run();
    const row = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(verified.session.storeId).first();
    return json({ store: publicStore(row) });
  }

  if (method === "GET" && path === "menu") {
    const storeId = normalizeStoreId(url.searchParams.get("storeId"));
    if (!storeId) return fail(400, "請提供有效 storeId。");
    const row = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(storeId).first();
    if (!row || !row.is_active) return fail(404, "找不到有效商家。");
    const session = await auth(request, env);
    const authorized = session?.storeId === storeId;
    if (!authorized && (!row.enable_scan || !row.customer_ordering_enabled || !row.is_open)) return fail(403, "店家目前未開放線上點餐。");
    const savedMenu = await db.prepare("SELECT menu_json, updated_at FROM store_menus WHERE store_id = ?").bind(storeId).first();
    let menu = null;
    if (savedMenu) {
      try { menu = JSON.parse(savedMenu.menu_json); } catch { return fail(500, "D1 菜單資料格式損毀。"); }
    }
    return json({ store: publicStore(row), menu: validateMenuRecord(menu) ? { ...menu, updatedAt: savedMenu.updated_at } : null });
  }

  if (method === "PUT" && path === "menu") {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    const input = await bodyJson(request, MAX_MENU_BYTES);
    const menu = input?.storeId === undefined ? input?.menu : input.menu;
    const requestedId = input?.storeId === undefined ? verified.session.storeId : normalizeStoreId(input.storeId);
    if (requestedId !== verified.session.storeId) return fail(403, "無權修改其他商家的菜單。");
    if (!validateMenuRecord(menu) || !menu.categories.length || !menu.products.length) return fail(400, "菜單格式無效；需包含有效分類、商品與客製群組。");
    const serialized = JSON.stringify(menu);
    if (encoder.encode(serialized).byteLength > MAX_MENU_BYTES) return fail(413, "菜單超過 1 MB，請減少圖片或品項資料。");
    const stamp = Date.now();
    const saved = { ...menu, updatedAt: stamp };
    await db.prepare("INSERT INTO store_menus (store_id, menu_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(store_id) DO UPDATE SET menu_json = excluded.menu_json, updated_at = excluded.updated_at").bind(verified.session.storeId, JSON.stringify(saved), stamp).run();
    return json({ menu: saved, updatedAt: stamp });
  }

  if (method === "GET" && path === "orders") {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    await db.prepare("DELETE FROM orders WHERE store_id = ? AND status <> 'pending'").bind(verified.session.storeId).run();
    const result = await db.prepare("SELECT order_id, client_request_id, store_id, created_at, updated_at, status, mode, table_name, note, lines_json, total_amount, pos_order_id, order_number FROM orders WHERE store_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 500").bind(verified.session.storeId).all();
    const orders = (result.results ?? []).flatMap((row) => {
      try {
        const lines = JSON.parse(row.lines_json);
        return [{ id: row.order_id, clientRequestId: row.client_request_id, storeId: row.store_id, createdAt: row.created_at, updatedAt: row.updated_at, status: row.status, mode: row.mode, ...(row.table_name ? { tableName: row.table_name } : {}), note: row.note, lines, totalAmount: row.total_amount, ...(row.pos_order_id ? { posOrderId: row.pos_order_id } : {}), ...(row.order_number ? { orderNumber: row.order_number } : {}) }];
      } catch { return []; }
    });
    return json({ orders });
  }

  if (method === "POST" && path === "orders") {
    const input = await bodyJson(request, MAX_ORDER_BYTES);
    const storeId = normalizeStoreId(input?.storeId);
    if (!storeId) return fail(400, "訂單缺少有效商家 ID。");
    const store = await db.prepare("SELECT * FROM stores WHERE store_id = ?").bind(storeId).first();
    if (!store || !store.is_active) return fail(404, "找不到有效商家。");
    if (!store.enable_scan || !store.customer_ordering_enabled || !store.is_open) return fail(403, "店家目前未開放線上點餐。");
    const savedMenu = await db.prepare("SELECT menu_json FROM store_menus WHERE store_id = ?").bind(storeId).first();
    let menu;
    try { menu = savedMenu ? JSON.parse(savedMenu.menu_json) : null; } catch { menu = null; }
    let validated;
    try { validated = validateCustomerOrder(menu, input); }
    catch (error) { return fail(400, error.message || "訂單內容驗證失敗。"); }
    const createdAt = Date.now();
    const orderId = validated.clientRequestId;
    const result = await db.prepare("INSERT OR IGNORE INTO orders (order_id, client_request_id, store_id, created_at, updated_at, status, mode, table_name, note, lines_json, total_amount) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)").bind(orderId, validated.clientRequestId, storeId, createdAt, createdAt, validated.mode, validated.tableName ?? null, validated.note, JSON.stringify(validated.lines), validated.totalAmount).run();
    const row = await db.prepare("SELECT order_id, client_request_id, store_id, created_at, updated_at, status, mode, table_name, note, lines_json, total_amount, pos_order_id, order_number FROM orders WHERE store_id = ? AND client_request_id = ?").bind(storeId, validated.clientRequestId).first();
    if (!row) return fail(500, "訂單未能寫入 D1，請稍後重試。");
    let lines;
    try { lines = JSON.parse(row.lines_json); } catch { return fail(500, "訂單寫入後無法讀取。"); }
    return json({ order: { id: row.order_id, clientRequestId: row.client_request_id, storeId: row.store_id, createdAt: row.created_at, updatedAt: row.updated_at, status: row.status, mode: row.mode, ...(row.table_name ? { tableName: row.table_name } : {}), note: row.note, lines, totalAmount: row.total_amount }, duplicate: !result.meta?.changes }, 201);
  }

  const orderMatch = path.match(/^orders\/([A-Za-z0-9_-]{8,120})$/);
  if (method === "DELETE" && orderMatch) {
    const verified = await requireAuth(request, env, db);
    if (verified.response) return verified.response;
    const deleted = await db.prepare("DELETE FROM orders WHERE store_id = ? AND order_id = ?").bind(verified.session.storeId, orderMatch[1]).run();
    return json({ ok: true, deleted: Boolean(deleted.meta?.changes) });
  }
  if (path.startsWith("admin/")) return adminApi(request, env, db, path, method);
  return fail(404, "找不到 API 路徑。");
}

async function adminApi(request, env, db, path, method) {
  const supplied = request.headers.get("x-admin-token") ?? "";
  if (!env.ADMIN_TOKEN || supplied.length < 32 || supplied !== env.ADMIN_TOKEN) return fail(401, "管理 API 授權失敗。");
  if (method === "GET" && path === "admin/stores") {
    const result = await db.prepare("SELECT store_id, username, store_name, is_active, enable_scan, customer_ordering_enabled, is_open, online, max_devices, created_at, updated_at, last_seen FROM stores ORDER BY created_at DESC LIMIT 2000").all();
    return json({ stores: (result.results ?? []).map(publicStore) });
  }
  const menuMatch = path.match(/^admin\/menu\/([a-z0-9][a-z0-9_-]{0,79})$/);
  if (menuMatch) {
    const storeId = menuMatch[1];
    if (method === "GET") {
      const row = await db.prepare("SELECT menu_json, updated_at FROM store_menus WHERE store_id = ?").bind(storeId).first();
      if (!row) return json({ menu: null });
      try { return json({ menu: { ...JSON.parse(row.menu_json), updatedAt: row.updated_at } }); }
      catch { return fail(500, "D1 菜單資料格式損毀。"); }
    }
    if (method === "PUT") {
      const input = await bodyJson(request, MAX_MENU_BYTES);
      if (!validateMenuRecord(input?.menu) || !input.menu.categories.length || !input.menu.products.length) return fail(400, "菜單格式無效；需包含有效分類與商品。");
      const stamp = Date.now();
      const menu = { ...input.menu, updatedAt: stamp };
      const serialized = JSON.stringify(menu);
      if (encoder.encode(serialized).byteLength > MAX_MENU_BYTES) return fail(413, "菜單超過 1 MB。");
      const exists = await db.prepare("SELECT store_id FROM stores WHERE store_id = ?").bind(storeId).first();
      if (!exists) return fail(404, "找不到商家帳號。");
      await db.prepare("INSERT INTO store_menus (store_id, menu_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(store_id) DO UPDATE SET menu_json = excluded.menu_json, updated_at = excluded.updated_at").bind(storeId, serialized, stamp).run();
      return json({ menu });
    }
    if (method === "DELETE") {
      await db.prepare("DELETE FROM store_menus WHERE store_id = ?").bind(storeId).run();
      return json({ ok: true });
    }
  }
  const match = path.match(/^admin\/stores\/([a-z0-9][a-z0-9_-]{0,79})$/);
  const devicesMatch = path.match(/^admin\/stores\/([a-z0-9][a-z0-9_-]{0,79})\/devices(?:\/([^/]+))?$/);
  if (devicesMatch) {
    const storeId = devicesMatch[1];
    const deviceId = devicesMatch[2] ? decodeURIComponent(devicesMatch[2]) : "";
    if (method === "DELETE" && !deviceId) {
      await db.prepare("DELETE FROM store_devices WHERE store_id = ?").bind(storeId).run();
      await db.prepare("UPDATE stores SET online = 0, updated_at = ? WHERE store_id = ?").bind(Date.now(), storeId).run();
      return json({ ok: true });
    }
    if (deviceId && method === "DELETE") {
      await db.prepare("DELETE FROM store_devices WHERE store_id = ? AND device_id = ?").bind(storeId, deviceId).run();
      return json({ ok: true });
    }
    if (deviceId && method === "PATCH") {
      const input = await bodyJson(request, 4000);
      const name = clampText(input?.deviceName, 100);
      if (!name) return fail(400, "裝置名稱不可空白。");
      const result = await db.prepare("UPDATE store_devices SET device_name = ? WHERE store_id = ? AND device_id = ?").bind(name, storeId, deviceId).run();
      if (!result.meta?.changes) return fail(404, "找不到裝置綁定。");
      return json({ ok: true });
    }
  }
  if (!match) return fail(404, "找不到管理 API 路徑。");
  const storeId = match[1];
  if (method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM orders WHERE store_id = ?").bind(storeId),
      db.prepare("DELETE FROM store_menus WHERE store_id = ?").bind(storeId),
      db.prepare("DELETE FROM store_devices WHERE store_id = ?").bind(storeId),
      db.prepare("DELETE FROM stores WHERE store_id = ?").bind(storeId),
    ]);
    return json({ ok: true });
  }
  if (method === "PATCH") {
    const input = await bodyJson(request, 4000);
    const allowed = { isActive: "is_active", enableScan: "enable_scan", customerOrderingEnabled: "customer_ordering_enabled", isOpen: "is_open", maxDevices: "max_devices" };
    const changes = [];
    for (const [key, column] of Object.entries(allowed)) {
      if (input?.[key] === undefined) continue;
      if (key === "maxDevices") {
        if (!Number.isInteger(input[key]) || input[key] < 1 || input[key] > 100) return fail(400, "maxDevices 須為 1 至 100 的整數。");
        changes.push([column, input[key]]);
      } else {
        if (typeof input[key] !== "boolean") return fail(400, `${key} 必須為布林值。`);
        changes.push([column, input[key] ? 1 : 0]);
      }
    }
    if (!changes.length) return fail(400, "沒有可更新的商家設定。");
    const assignments = changes.map(([column]) => `${column} = ?`).join(", ");
    const result = await db.prepare(`UPDATE stores SET ${assignments}, updated_at = ? WHERE store_id = ?`).bind(...changes.map(([, value]) => value), Date.now(), storeId).run();
    if (!result.meta?.changes) return fail(404, "找不到商家帳號。");
    const row = await db.prepare("SELECT store_id, username, store_name, is_active, enable_scan, customer_ordering_enabled, is_open, online, max_devices, created_at, updated_at, last_seen FROM stores WHERE store_id = ?").bind(storeId).first();
    return json({ store: publicStore(row) });
  }
  return fail(405, "不支援此管理 API 方法。");
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders();
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    let response;
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try { response = await api(request, env); }
      catch (error) {
        console.error("Worker API request failed", error);
        response = fail(500, error instanceof Error ? error.message : "Worker API 發生未預期錯誤。");
      }
      const merged = new Headers(response.headers);
      for (const [key, value] of Object.entries(headers)) merged.set(key, value);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
    }
    if (env.ASSETS?.fetch) return env.ASSETS.fetch(request);
    return fail(404, "找不到靜態資產；請執行 pnpm build:web 或確認 Workers Static Assets 設定。");
  },
};
