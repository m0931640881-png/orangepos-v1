import type { AuditEvent, Employee, PosState } from "./types";

export type AuditFilter = {
  from?: string;
  to?: string;
  employeeId?: string;
  action?: string;
  query?: string;
};

export function createAuditEvent(
  employee: Employee,
  action: AuditEvent["action"],
  summary: string,
  details: Partial<Pick<AuditEvent, "targetType" | "targetId" | "reason" | "before" | "after" | "result">> = {},
): AuditEvent {
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
    occurredAt: new Date().toISOString(),
    employeeId: employee.id,
    employeeName: employee.name,
    role: employee.role ?? "cashier",
    action,
    summary,
    ...details,
  };
}

export function appendAuditEvent(state: PosState, event: AuditEvent): PosState {
  return { ...state, auditEvents: [...(state.auditEvents ?? []), event] };
}

export function filterAuditEvents(events: AuditEvent[], filter: AuditFilter): AuditEvent[] {
  const fromTime = filter.from ? Date.parse(`${filter.from}T00:00:00`) : Number.NEGATIVE_INFINITY;
  const toTime = filter.to ? Date.parse(`${filter.to}T23:59:59.999`) : Number.POSITIVE_INFINITY;
  const query = filter.query?.trim().toLocaleLowerCase() ?? "";
  return events.filter((event) => {
    const time = Date.parse(event.occurredAt);
    if (Number.isFinite(fromTime) && time < fromTime) return false;
    if (Number.isFinite(toTime) && time > toTime) return false;
    if (filter.employeeId && event.employeeId !== filter.employeeId) return false;
    if (filter.action && !event.action.toLocaleLowerCase().includes(filter.action.toLocaleLowerCase())) return false;
    if (query && ![event.summary, event.employeeName, event.targetId, event.reason, event.before, event.after].filter(Boolean).join(" ").toLocaleLowerCase().includes(query)) return false;
    return true;
  }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function getAuditEmployeeOptions(events: AuditEvent[], employees: Employee[]): Array<{ id: string; name: string }> {
  const known = new Map(employees.map((employee) => [employee.id, employee.name]));
  const eventActors = new Map(events.map((event) => [event.employeeId, event.employeeName]));
  const actors = new Map<string, string>(eventActors);
  known.forEach((name, id) => actors.set(id, name));
  return [...actors].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));
}
