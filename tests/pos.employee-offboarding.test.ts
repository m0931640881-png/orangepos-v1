import { describe, expect, it } from "vitest";
import { getEmployeeOffboardingError } from "../lib/pos/employee-offboarding";
import type { AttendanceRecord, Employee } from "../lib/pos/types";

const manager: Employee = { id: "manager-1", employeeNumber: "1001", name: "店長甲", role: "manager", active: true };
const cashier: Employee = { id: "cashier-1", employeeNumber: "1002", name: "員工乙", role: "cashier", active: true };
const closedShift: AttendanceRecord = { id: "shift-1", employeeId: cashier.id, clockIn: "2026-12-08T01:00:00.000Z", clockOut: "2026-12-08T09:00:00.000Z" };

 describe("employee offboarding guard", () => {
  it("prevents removing the final active manager", () => {
    expect(getEmployeeOffboardingError(manager, [manager], [], "settlement")).toBe("至少需保留一位店長帳號");
  });

  it("allows removing one manager when another active manager remains", () => {
    const secondManager: Employee = { ...manager, id: "manager-2", employeeNumber: "1003", name: "店長丙" };
    expect(getEmployeeOffboardingError(manager, [manager, secondManager], [], "settlement")).toBeNull();
  });

  it("allows direct removal only for a newcomer with no attendance history", () => {
    expect(getEmployeeOffboardingError(cashier, [manager, cashier], [], "direct")).toBeNull();
    expect(getEmployeeOffboardingError(cashier, [manager, cashier], [closedShift], "direct")).toContain("離職薪資結算");
  });

  it("blocks an employee with an open shift and prevents self-removal", () => {
    const openShift: AttendanceRecord = { id: "shift-open", employeeId: cashier.id, clockIn: "2026-12-08T01:00:00.000Z" };
    expect(getEmployeeOffboardingError(cashier, [manager, cashier], [openShift], "settlement")).toContain("尚未下班");
    expect(getEmployeeOffboardingError(cashier, [manager, cashier], [], "settlement", cashier.id)).toContain("目前登入");
  });
});
