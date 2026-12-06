import { describe, expect, it } from "vitest";
import { authorizeEmployeeLogin, findEmployeeByLoginNumber, getAttendanceReportEmployees, getAttendanceRoster, upsertOwnerEmployee } from "../lib/pos/employee-access";
import { createAuditEvent, filterAuditEvents } from "../lib/pos/audit";
import { hasPermission } from "../lib/pos/permissions";
import type { Employee } from "../lib/pos/types";

const employees: Employee[] = [
  { id: "owner-1", employeeNumber: "0000", name: "店主", role: "owner", active: true },
  { id: "manager-1", employeeNumber: "0001", name: "店長", role: "manager", active: true },
  { id: "cashier-1", employeeNumber: "0002", name: "收銀員", role: "cashier", active: true },
  { id: "viewer-1", employeeNumber: "0004", name: "唯讀", role: "viewer", active: true },
  { id: "disabled-1", employeeNumber: "0003", name: "已停用", role: "cashier", active: false },
];

describe("employee number login", () => {
  it("upserts an existing owner by reserved 0000 and preserves other employees", () => {
    const result = upsertOwnerEmployee(employees.slice(0, 3), "新店主", () => "unused-id");
    expect(result.created).toBe(false);
    expect(result.owner).toMatchObject({ id: "owner-1", name: "新店主", employeeNumber: "0000", role: "owner", active: true });
    expect(result.employees).toHaveLength(3);
    expect(result.employees.find((employee) => employee.id === "cashier-1")).toEqual(employees[2]);
  });
  it("upserts a legacy 0000 employee as owner or appends an owner without dropping staff", () => {
    const legacy = upsertOwnerEmployee([employees[1], { ...employees[2], employeeNumber: "0000" }], "轉任店主", () => "new-id");
    expect(legacy.owner).toMatchObject({ id: "cashier-1", name: "轉任店主", role: "owner", employeeNumber: "0000" });
    const added = upsertOwnerEmployee([employees[2]], "新店主", () => "new-owner");
    expect(added.created).toBe(true);
    expect(added.employees).toHaveLength(2);
    expect(added.owner.id).toBe("new-owner");
  });
  it("resolves the owner through the reserved 0000 number", () => {
    expect(findEmployeeByLoginNumber(employees, " 0000 ")?.id).toBe("owner-1");
  });
  it("resolves active staff by their own employee number only", () => {
    expect(findEmployeeByLoginNumber(employees, "0001")?.id).toBe("manager-1");
    expect(findEmployeeByLoginNumber(employees, "OWNER-1")).toBeUndefined();
    expect(findEmployeeByLoginNumber(employees, "0003")).toBeUndefined();
  });
  it("requires a four-digit PIN for owner and manager, but not for ordinary employees", async () => {
    const verifier = async (_id: string, pin: string) => pin === "2580";
    expect(await authorizeEmployeeLogin(employees[0], "", verifier)).toBe(false);
    expect(await authorizeEmployeeLogin(employees[0], "2580", verifier)).toBe(true);
    expect(await authorizeEmployeeLogin(employees[1], "2580", verifier)).toBe(true);
    expect(await authorizeEmployeeLogin(employees[2], "", verifier)).toBe(true);
    expect(await authorizeEmployeeLogin(employees[3], "", verifier)).toBe(true);
  });
  it("rejects a missing, malformed, or incorrect administrator PIN", async () => {
    const verifier = async (_id: string, pin: string) => pin === "2580";
    expect(await authorizeEmployeeLogin(employees[1], "", verifier)).toBe(false);
    expect(await authorizeEmployeeLogin(employees[1], "25a0", verifier)).toBe(false);
    expect(await authorizeEmployeeLogin(employees[1], "0000", verifier)).toBe(false);
  });
  it("includes both owner and manager for clock-in while excluding inactive staff", () => {
    expect(getAttendanceRoster(employees).map((employee) => employee.id)).toEqual(["owner-1", "manager-1", "cashier-1", "viewer-1"]);
    expect(getAttendanceReportEmployees(employees).map((employee) => employee.id)).toContain("manager-1");
  });
});

describe("role permissions and local audit filters", () => {
  it("gives the owner full management permissions while a cashier cannot manage staff", () => {
    expect(hasPermission("owner", "settings:manage")).toBe(true);
    expect(hasPermission("owner", "audit:export")).toBe(true);
    expect(hasPermission("cashier", "staff:manage")).toBe(false);
    expect(hasPermission("viewer", "audit:read")).toBe(true);
  });
  it("filters events by employee, action, date, and keyword in newest-first order", () => {
    const oldEvent = createAuditEvent(employees[2], "price.change", "紅茶調價", { targetType: "product", targetId: "tea-1", before: "30", after: "35" });
    oldEvent.occurredAt = "2026-11-27T10:00:00.000Z";
    const newEvent = createAuditEvent(employees[1], "order.return", "訂單 O-12 品項退貨", { targetType: "order", targetId: "O-12" });
    newEvent.occurredAt = "2026-11-28T10:00:00.000Z";
    expect(filterAuditEvents([oldEvent, newEvent], { from: "2026-11-28", to: "2026-11-28", employeeId: "manager-1", action: "order.return", query: "O-12" })).toEqual([newEvent]);
    expect(filterAuditEvents([oldEvent, newEvent], {})).toEqual([newEvent, oldEvent]);
  });
});
