import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const panelSource = readFileSync(new URL("../components/pos/EmployeeAttendancePanel.tsx", import.meta.url), "utf8");

function handlerBody(name: string): string {
  const match = panelSource.match(new RegExp(`const ${name} = async \\(\\) => \\{([\\s\\S]*?)\\n  \\};`));
  if (!match) throw new Error(`找不到 ${name} handler`);
  return match[1];
}

describe("employee attendance panel Email boundaries", () => {
  it("keeps clock-out limited to saving a clock-out and a local completion notice", () => {
    const clockOut = handlerBody("clockOut");
    expect(clockOut).toContain("onClockOut()");
    expect(clockOut).not.toMatch(/sendEmployeeAttendanceEmail|buildEmployeeAttendanceWorkbook|getAttendanceEmail/);
  });

  it("starts the Email flow only from the explicit period report action", () => {
    const createReport = handlerBody("createReportAndEmail");
    expect(createReport).toContain("buildEmployeeAttendanceWorkbook");
    expect(createReport).toContain("sendEmployeeAttendanceEmail");
  });
});
