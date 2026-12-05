import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getAttendanceRoster } from "../lib/pos/employee-access";
import type { Employee } from "../lib/pos/types";

const gateSource = readFileSync(new URL("../components/pos/EmployeeAccessGate.tsx", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../components/pos/EmployeeSelfClockInPanel.tsx", import.meta.url), "utf8");
const rootSource = readFileSync(new URL("../app/(tabs)/index.tsx", import.meta.url), "utf8");

const employees: Employee[] = [
  { id: "active", employeeNumber: "A001", name: "王小明", role: "cashier" },
  { id: "inactive", employeeNumber: "A002", name: "已停用員工", role: "cashier", active: false },
];

describe("登入前員工自助上班打卡", () => {
  it("打卡名冊只列出有效員工", () => {
    expect(getAttendanceRoster(employees).map((employee) => employee.id)).toEqual(["active"]);
  });

  it("登入畫面提供獨立打卡面板，並沿用 POS 本機打卡 handler", () => {
    expect(gateSource).toContain("onClockIn: (employeeId: string) => Promise<void>");
    expect(gateSource).toContain("<EmployeeSelfClockInPanel");
    expect(gateSource).toContain("onClockIn={onClockIn}");
    expect(rootSource).toContain("onClockIn={clockInEmployee}");
  });

  it("要求選擇有效員工，並在已有未下班紀錄時停用重複打卡", () => {
    expect(panelSource).toContain("getAttendanceRoster(employees)");
    expect(panelSource).toContain("validateAttendanceIdentity(attendanceEmployees, selectedEmployeeId)");
    expect(panelSource).toContain("findOpenAttendanceRecord(attendanceRecords, selectedEmployee.id)");
    expect(panelSource).toContain("!selectedEmployee || Boolean(identityError) || Boolean(openRecord)");
    expect(panelSource).toContain("if (!selectedEmployee || openRecord || busy || clockInInFlight.current) return;");
    expect(panelSource).toContain("clockInInFlight.current");
  });

  it("讓其他有效員工打卡時仍可完成 POS 登入", () => {
    expect(gateSource).not.toContain("目前有未下班打卡的員工");
    expect(gateSource).toContain("authorizeEmployeeLogin(employee, password, verifyOwnerPin)");
  });
});
