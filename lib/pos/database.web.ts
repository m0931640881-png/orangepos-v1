import { normalizePosState, type AttendanceRecord, type Order, type OrderStatus, type PosState } from "./types";
import { getOrderStatus, isOpenQrOrder } from "./orders";
import { seedState } from "./seed";

const LEGACY_KEY = "orangepos-local-pos-state-v2";
const LEGACY_MIGRATION_KEY = `${LEGACY_KEY}-branch-migration-v1`;
let activeBranchId: string | null = null;

type LocalDatabaseKeys = { state: string; access: string; orderIndex: string; operationalOrders: string; orderPrefix: string };
function keysFor(branchId: string | null): LocalDatabaseKeys {
  const base = branchId ? `${LEGACY_KEY}-branch:${encodeURIComponent(branchId)}` : LEGACY_KEY;
  return { state: base, access: `${base}-access`, orderIndex: `${base}-order-index`, operationalOrders: `${base}-operational-orders`, orderPrefix: `${base}-order:` };
}
function activeKeys(): LocalDatabaseKeys { return keysFor(activeBranchId); }

/** Select the browser-local POS namespace before any login or database reads. Legacy keys are copied once, never deleted. */
export function setActiveLocalBranchId(branchId: string, migrateLegacy = false): void {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(branchId)) throw new Error("分店 ID 格式無效，無法切換本機資料空間。");
  const localStorage = storage();
  if (!localStorage) return;
  const target = keysFor(branchId);
  const legacy = keysFor(null);
  const targetHasData = [target.state, target.access, target.orderIndex, target.operationalOrders].some((key) => localStorage.getItem(key) !== null)
    || Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).some((key) => key?.startsWith(target.orderPrefix));
  const legacyHasData = [legacy.state, legacy.access, legacy.orderIndex, legacy.operationalOrders].some((key) => localStorage.getItem(key) !== null)
    || Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).some((key) => key?.startsWith(legacy.orderPrefix));
  if (migrateLegacy && !activeBranchId && !localStorage.getItem(LEGACY_MIGRATION_KEY)) {
    if (!targetHasData && legacyHasData) {
      for (const [source, destination] of [[legacy.state, target.state], [legacy.access, target.access], [legacy.orderIndex, target.orderIndex], [legacy.operationalOrders, target.operationalOrders]] as const) {
        const value = localStorage.getItem(source);
        if (value !== null) localStorage.setItem(destination, value);
      }
      const orderKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => Boolean(key?.startsWith(legacy.orderPrefix)));
      for (const key of orderKeys) {
        const value = localStorage.getItem(key);
        if (value !== null) localStorage.setItem(`${target.orderPrefix}${key.slice(legacy.orderPrefix.length)}`, value);
      }
    }
    localStorage.setItem(LEGACY_MIGRATION_KEY, branchId);
  }
  activeBranchId = branchId;
}

export function getActiveLocalBranchId(): string | null { return activeBranchId; }

/** Deletes only the selected merchant's local staff, attendance, POS state and orders. */
export async function resetLocalDatabaseForStore(branchId: string): Promise<void> {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(branchId)) throw new Error("商家 ID 格式無效，無法重置本機資料。");
  const localStorage = storage();
  if (!localStorage) throw new Error("本機儲存不可用，無法建立全新的商家資料空間。");
  const keys = keysFor(branchId);
  const orderKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => Boolean(key?.startsWith(keys.orderPrefix)));
  for (const key of [keys.state, keys.access, keys.orderIndex, keys.operationalOrders, ...orderKeys]) localStorage.removeItem(key);
}

export type LocalAccessState = {
  employees: NonNullable<PosState["employees"]>;
  attendanceRecords: NonNullable<PosState["attendanceRecords"]>;
};

export type LocalOrderQuery = {
  startAt: string;
  endBefore: string;
  status?: OrderStatus | "全部";
  offset?: number;
  limit?: number;
  includeOpenQr?: boolean;
};

export type LocalOrderQueryResult = { orders: Order[]; total: number };
type SaveLocalStateOptions = { replaceOrders?: boolean };
type OrderIndexEntry = { id: string; createdAt: string; mode: string; source?: string; status: OrderStatus };

function storage(): Storage | null {
  return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
}

function accessStateFrom(state: Partial<PosState>): LocalAccessState {
  const employees = Array.isArray(state.employees)
    ? state.employees.filter((employee) => employee && typeof employee.id === "string" && typeof employee.employeeNumber === "string" && typeof employee.name === "string")
    : [];
  const attendanceRecords = Array.isArray(state.attendanceRecords)
    ? state.attendanceRecords.filter((record) => record && typeof record.id === "string" && typeof record.employeeId === "string" && typeof record.clockIn === "string")
    : [];
  return { employees, attendanceRecords };
}

function normalizeAccessState(state: Partial<PosState>): LocalAccessState {
  const accessState = accessStateFrom(state);
  const owner = accessState.employees.find((employee) => employee.role === "owner") ?? accessState.employees[0];
  if (!owner || (owner.role === "owner" && owner.employeeNumber === "0000")) return accessState;
  return {
    ...accessState,
    employees: accessState.employees.map((employee) => employee.id === owner.id
      ? { ...employee, role: "owner", employeeNumber: "0000" }
      : employee),
  };
}

function mergeAttendanceRecords(incoming: AttendanceRecord[], latest: AttendanceRecord[]): AttendanceRecord[] {
  const merged = new Map(latest.map((record) => [record.id, record]));
  for (const record of incoming) {
    const existing = merged.get(record.id);
    if (!existing || record.clockOut || !existing.clockOut) merged.set(record.id, record);
  }
  return [...merged.values()].sort((left, right) => left.clockIn.localeCompare(right.clockIn));
}

function orderKey(id: string): string {
  return `${activeKeys().orderPrefix}${encodeURIComponent(id)}`;
}

function readIndex(): OrderIndexEntry[] {
  const raw = storage()?.getItem(activeKeys().orderIndex);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("本機訂單索引格式無效。");
  return parsed.filter((entry): entry is OrderIndexEntry => Boolean(entry && typeof entry.id === "string" && typeof entry.createdAt === "string" && typeof entry.mode === "string"));
}

function writeIndex(index: OrderIndexEntry[]): void {
  storage()?.setItem(activeKeys().orderIndex, JSON.stringify(index));
}

function writeOrder(order: Order): void {
  const localStorage = storage();
  if (!localStorage) return;
  const key = orderKey(order.id);
  localStorage.setItem(key, JSON.stringify(order));
  const index = readIndex();
  const entry: OrderIndexEntry = {
    id: order.id,
    createdAt: order.createdAt,
    mode: order.mode,
    source: order.source,
    status: getOrderStatus(order),
  };
  const existingIndex = index.findIndex((item) => item.id === order.id);
  if (existingIndex < 0) index.push(entry);
  else index[existingIndex] = entry;
  writeIndex(index);
  updateOperationalOrder(order);
}

function updateOperationalOrder(order: Order): void {
  const localStorage = storage();
  if (!localStorage) return;
  const raw = localStorage.getItem(activeKeys().operationalOrders);
  const orders: Order[] = raw ? JSON.parse(raw) as Order[] : [];
  const next = new Map(orders.map((item) => [item.id, item]));
  if (isOpenQrOrder(order)) next.set(order.id, order);
  else next.delete(order.id);
  localStorage.setItem(activeKeys().operationalOrders, JSON.stringify([...next.values()]));
}

function migrateLegacyOrders(state: Partial<PosState>): Partial<PosState> {
  if (!Array.isArray(state.orders)) return state;
  const localStorage = storage();
  if (!localStorage) return { ...state, orders: [] };
  const existingIndex = readIndex();
  const indexed = new Map(existingIndex.map((entry) => [entry.id, entry]));
  const operational = new Map<string, Order>();
  for (const order of state.orders as Order[]) {
    localStorage.setItem(orderKey(order.id), JSON.stringify(order));
    indexed.set(order.id, { id: order.id, createdAt: order.createdAt, mode: order.mode, source: order.source, status: getOrderStatus(order) });
    if (isOpenQrOrder(order)) operational.set(order.id, order);
  }
  writeIndex([...indexed.values()]);
  if (operational.size) {
    const currentRaw = localStorage.getItem(activeKeys().operationalOrders);
    const current = currentRaw ? JSON.parse(currentRaw) as Order[] : [];
    for (const order of current) operational.set(order.id, order);
    localStorage.setItem(activeKeys().operationalOrders, JSON.stringify([...operational.values()]));
  }
  const migrated = { ...state, orders: [] };
  localStorage.setItem(activeKeys().state, JSON.stringify(migrated));
  return migrated;
}

function readBaseState(): Partial<PosState> | null {
  const raw = storage()?.getItem(activeKeys().state);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Partial<PosState>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("本機 POS 資料格式無效。");
  if (Array.isArray(parsed.orders) && parsed.orders.length) return migrateLegacyOrders(parsed);
  return parsed;
}

function jsonStringEnd(raw: string, start: number): number {
  if (raw[start] !== '"') throw new Error("本機登入資料格式無效。");
  for (let index = start + 1; index < raw.length; index += 1) {
    if (raw[index] === "\\") index += 1;
    else if (raw[index] === '"') return index + 1;
  }
  throw new Error("本機登入資料格式無效。");
}

function jsonValueEnd(raw: string, start: number): number {
  if (raw[start] === '"') return jsonStringEnd(raw, start);
  if (raw[start] === "{" || raw[start] === "[") {
    const closers = [raw[start] === "{" ? "}" : "]"];
    for (let index = start + 1; index < raw.length; index += 1) {
      const character = raw[index];
      if (character === '"') index = jsonStringEnd(raw, index) - 1;
      else if (character === "{" || character === "[") closers.push(character === "{" ? "}" : "]");
      else if (character === "}" || character === "]") {
        if (closers.pop() !== character) throw new Error("本機登入資料格式無效。");
        if (!closers.length) return index + 1;
      }
    }
    throw new Error("本機登入資料格式無效。");
  }
  let end = start;
  while (end < raw.length && raw[end] !== "," && raw[end] !== "}" && !/\s/.test(raw[end])) end += 1;
  if (end === start) throw new Error("本機登入資料格式無效。");
  return end;
}

function extractLegacyAccessFields(raw: string): { employees?: unknown; attendanceRecords?: unknown } {
  let index = 0;
  const skipWhitespace = () => { while (/\s/.test(raw[index] ?? "")) index += 1; };
  skipWhitespace();
  if (raw[index] !== "{") throw new Error("本機登入資料格式無效。");
  index += 1;
  const accessFields: { employees?: unknown; attendanceRecords?: unknown } = {};
  while (index < raw.length) {
    skipWhitespace();
    if (raw[index] === "}") return accessFields;
    const keyEnd = jsonStringEnd(raw, index);
    const key = JSON.parse(raw.slice(index, keyEnd)) as string;
    index = keyEnd;
    skipWhitespace();
    if (raw[index] !== ":") throw new Error("本機登入資料格式無效。");
    index += 1;
    skipWhitespace();
    const valueEnd = jsonValueEnd(raw, index);
    if (key === "employees" || key === "attendanceRecords") {
      accessFields[key] = JSON.parse(raw.slice(index, valueEnd)) as unknown;
    }
    index = valueEnd;
    skipWhitespace();
    if (raw[index] === ",") { index += 1; continue; }
    if (raw[index] === "}") return accessFields;
    throw new Error("本機登入資料格式無效。");
  }
  throw new Error("本機登入資料格式無效。");
}

function readLegacyAccessState(raw: string | null): LocalAccessState | null {
  if (raw === null) return null;
  const fields = extractLegacyAccessFields(raw);
  const employees = fields.employees === undefined ? [] : fields.employees;
  const attendanceRecords = fields.attendanceRecords === undefined ? [] : fields.attendanceRecords;
  if (!Array.isArray(employees)) throw new Error("本機員工資料格式無效，無法登入。");
  if (!Array.isArray(attendanceRecords)) throw new Error("本機考勤資料格式無效，無法登入。");
  return normalizeAccessState({ employees: employees as PosState["employees"], attendanceRecords: attendanceRecords as PosState["attendanceRecords"] });
}

function readAccessState(): LocalAccessState | null {
  const raw = storage()?.getItem(activeKeys().access);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Partial<PosState>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("本機登入資料格式無效。");
  if (parsed.employees !== undefined && !Array.isArray(parsed.employees)) throw new Error("本機員工資料格式無效，無法登入。");
  if (parsed.attendanceRecords !== undefined && !Array.isArray(parsed.attendanceRecords)) throw new Error("本機考勤資料格式無效，無法登入。");
  return normalizeAccessState(parsed);
}

function writeAccessState(state: LocalAccessState): void {
  storage()?.setItem(activeKeys().access, JSON.stringify(state));
}

function orderCountsByMode(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of readIndex()) counts[entry.mode] = (counts[entry.mode] ?? 0) + 1;
  return counts;
}

function operationalOrders(activeQrOrderId?: string): Order[] {
  const localStorage = storage();
  const raw = localStorage?.getItem(activeKeys().operationalOrders);
  const orders = raw ? JSON.parse(raw) as Order[] : [];
  if (activeQrOrderId && !orders.some((order) => order.id === activeQrOrderId)) {
    const activeRaw = localStorage?.getItem(orderKey(activeQrOrderId));
    if (activeRaw) orders.push(JSON.parse(activeRaw) as Order);
  }
  return orders;
}

export async function initLocalDatabase(): Promise<PosState> {
  const localStorage = storage();
  const stored = readBaseState();
  if (!stored) {
    const seed = normalizePosState(seedState);
    await saveLocalState(seed);
    return seed;
  }
  const accessState = readAccessState() ?? normalizeAccessState(stored);
  writeAccessState(accessState);
  const counts = orderCountsByMode();
  const savedNext = stored.pickupNumberNext;
  const nextPickupNumber = (mode: "內用" | "外帶" | "電話") => {
    const saved = savedNext?.[mode];
    return typeof saved === "number" && Number.isSafeInteger(saved) && saved >= 1 ? saved : (counts[mode] ?? 0) + 1;
  };
  const pickupNumberNext = {
    "內用": nextPickupNumber("內用"),
    "外帶": nextPickupNumber("外帶"),
    "電話": nextPickupNumber("電話"),
  };
  return normalizePosState({
    ...seedState,
    ...stored,
    ...accessState,
    pickupNumberNext,
    orders: operationalOrders(stored.activeQrOrderId),
  } as PosState);
}

/** Reads the separate compact staff/attendance snapshot; migrates a legacy state only once. */
export async function loadLocalAccessState(): Promise<LocalAccessState> {
  const existing = readAccessState();
  if (existing) return existing;
  const legacy = readLegacyAccessState(storage()?.getItem(activeKeys().state) ?? null);
  const accessState = legacy ?? normalizeAccessState(seedState);
  writeAccessState(accessState);
  return accessState;
}

/** Saves only the compact employee/attendance snapshot, matching the native SQLite API. */
export async function saveLocalAccessState(state: LocalAccessState): Promise<LocalAccessState> {
  const localStorage = storage();
  if (!localStorage) throw new Error("本機儲存不可用，無法保存員工與店主資料。");
  const normalized = normalizeAccessState(state);
  localStorage.setItem(activeKeys().access, JSON.stringify(normalized));
  return normalized;
}

/** Saves attendance to its own key so login-time clock-in does not rewrite POS or order data. */
export async function recordLocalAttendanceClockIn(employeeId: string, record: AttendanceRecord): Promise<LocalAccessState> {
  const accessState = await loadLocalAccessState();
  const employee = accessState.employees.find((item) => item.id === employeeId && item.active !== false);
  if (!employee) throw new Error("找不到有效員工，請重新選擇。");
  if (accessState.attendanceRecords.some((item) => item.employeeId === employeeId && !item.clockOut)) {
    throw new Error("此員工已有未完成的上班打卡，請先下班打卡。");
  }
  const updated = { employees: accessState.employees, attendanceRecords: [...accessState.attendanceRecords, record] };
  writeAccessState(updated);
  return updated;
}

/** Filters the lightweight index first and reads only the matching order detail keys. */
export async function queryLocalOrders(query: LocalOrderQuery): Promise<LocalOrderQueryResult> {
  const startAt = Date.parse(query.startAt);
  const endBefore = Date.parse(query.endBefore);
  if (!Number.isFinite(startAt) || !Number.isFinite(endBefore) || startAt >= endBefore) {
    throw new Error("訂單查詢日期無效，請重新選擇起訖日期。");
  }
  const matching = readIndex().filter((entry) => {
    const createdAt = Date.parse(entry.createdAt);
    if (!Number.isFinite(createdAt) || createdAt < startAt || createdAt >= endBefore) return false;
    if (!query.includeOpenQr && entry.source === "qr" && (entry.status === "待接單" || entry.status === "已接單")) return false;
    return !query.status || query.status === "全部" || entry.status === query.status;
  }).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const total = matching.length;
  const offset = Math.max(0, Math.floor(query.offset ?? 0));
  const page = Number.isInteger(query.limit) && (query.limit as number) >= 0
    ? matching.slice(offset, offset + (query.limit as number))
    : matching.slice(offset);
  const localStorage = storage();
  const orders = page.flatMap((entry) => {
    const raw = localStorage?.getItem(orderKey(entry.id));
    return raw ? [JSON.parse(raw) as Order] : [];
  });
  return { orders, total };
}

/** Reads every persisted order for a complete USB backup and refuses to silently omit missing details. */
export async function queryAllLocalOrders(): Promise<Order[]> {
  const localStorage = storage();
  if (!localStorage) throw new Error("本機訂單資料庫不可用，無法完整備份歷史訂單。");
  const entries = readIndex().sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return entries.map((entry) => {
    const raw = localStorage.getItem(orderKey(entry.id));
    if (!raw) throw new Error("本機訂單索引含有無法讀取的歷史明細；備份已中止以避免遺漏訂單。");
    return JSON.parse(raw) as Order;
  });
}

export async function getLocalOrderById(orderId: string): Promise<Order | null> {
  const raw = storage()?.getItem(orderKey(orderId));
  return raw ? JSON.parse(raw) as Order : null;
}

/** Saves only the supplied order rows; partial operational snapshots never erase historical records. */
export async function saveLocalState(state: PosState, options: SaveLocalStateOptions = {}): Promise<void> {
  const localStorage = storage();
  if (!localStorage) return;
  const currentAccess = readAccessState();
  const incomingAccess = accessStateFrom(state);
  const accessState = {
    employees: incomingAccess.employees,
    attendanceRecords: mergeAttendanceRecords(incomingAccess.attendanceRecords, currentAccess?.attendanceRecords ?? []),
  };
  const baseState = { ...state, ...accessState, orders: [] };
  localStorage.setItem(activeKeys().state, JSON.stringify(baseState));
  writeAccessState(accessState);

  if (options.replaceOrders) {
    for (const entry of readIndex()) localStorage.removeItem(orderKey(entry.id));
    writeIndex([]);
    localStorage.setItem(activeKeys().operationalOrders, "[]");
  }
  for (const order of state.orders) writeOrder(order);
}
