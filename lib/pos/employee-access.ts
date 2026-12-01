import type { Employee } from "./types";

/** Employee login uses the reserved owner number 0000 or the employee's assigned number. */
export function findEmployeeByLoginNumber(employees: Employee[], input: string): Employee | undefined {
  const number = input.trim().toLocaleLowerCase();
  if (!number) return undefined;
  if (number === "0000") return employees.find((employee) => employee.active !== false && employee.role === "owner");
  return employees.find((employee) => employee.active !== false && employee.role !== "owner" && employee.employeeNumber.trim().toLocaleLowerCase() === number);
}

/** Cashiers and viewers authenticate by employee number; owners and managers must verify their four-digit PIN. */
export async function authorizeEmployeeLogin(
  employee: Employee,
  pin: string,
  verifyPin: (employeeId: string, candidatePin: string) => Promise<boolean>,
): Promise<boolean> {
  if (employee.role !== "owner" && employee.role !== "manager") return true;
  if (!/^\d{4}$/.test(pin)) return false;
  return verifyPin(employee.id, pin);
}

/** All active employees, including owners and managers, clock in/out by name. */
export function getAttendanceRoster(employees: Employee[]): Employee[] {
  return employees.filter((employee) => employee.active !== false);
}

/** Historical attendance reports retain all roles and inactive employees. */
export function getAttendanceReportEmployees(employees: Employee[]): Employee[] {
  return employees;
}
