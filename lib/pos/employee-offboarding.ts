import type { AttendanceRecord, Employee } from "./types";

export type OffboardingMode = "settlement" | "direct";

export function getEmployeeOffboardingError(
  employee: Employee,
  employees: Employee[],
  attendanceRecords: AttendanceRecord[],
  mode: OffboardingMode,
  currentEmployeeId?: string,
): string | null {
  if (employee.role === "owner") return "店主帳號不可離職刪除。";
  if (employee.active === false) return "此員工帳號已停用。";
  if (employee.id === currentEmployeeId) return "無法離職刪除目前登入中的員工，請由另一位管理者操作。";

  if (employee.role === "manager") {
    const activeManagers = employees.filter((item) => item.role === "manager" && item.active !== false).length;
    if (activeManagers <= 1) return "至少需保留一位店長帳號";
  }

  const employeeRecords = attendanceRecords.filter((record) => record.employeeId === employee.id);
  if (employeeRecords.some((record) => !record.clockOut)) return "此員工尚未下班，請先完成下班打卡後再離職結算。";
  if (mode === "direct" && employeeRecords.length > 0) return "此員工已有打卡紀錄，請使用離職薪資結算流程。";
  return null;
}
