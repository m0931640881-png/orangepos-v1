import type { EmployeeRole } from "./types";

export type PosPermission =
  | "checkout"
  | "catalog:write"
  | "price:change"
  | "orders:read"
  | "orders:void"
  | "orders:return"
  | "refund:record"
  | "handover:record"
  | "staff:manage"
  | "settings:manage"
  | "audit:read"
  | "audit:export";

const ROLE_PERMISSIONS: Record<EmployeeRole, ReadonlySet<PosPermission>> = {
  owner: new Set(["checkout", "catalog:write", "price:change", "orders:read", "orders:void", "orders:return", "refund:record", "handover:record", "staff:manage", "settings:manage", "audit:read", "audit:export"]),
  manager: new Set(["checkout", "catalog:write", "price:change", "orders:read", "orders:void", "orders:return", "refund:record", "handover:record", "staff:manage", "settings:manage", "audit:read"]),
  cashier: new Set(["checkout", "orders:read"]),
  viewer: new Set(["orders:read", "audit:read"]),
};

export function hasPermission(role: EmployeeRole | undefined, permission: PosPermission): boolean {
  return !!role && ROLE_PERMISSIONS[role].has(permission);
}

export function assertPermission(role: EmployeeRole | undefined, permission: PosPermission): void {
  if (!hasPermission(role, permission)) throw new Error("目前員工角色沒有執行此操作的權限，請聯絡店主或店長。");
}

export function employeeRoleLabel(role: EmployeeRole | undefined): string {
  switch (role) {
    case "owner": return "店主";
    case "manager": return "店長";
    case "viewer": return "唯讀查詢者";
    default: return "收銀員";
  }
}
