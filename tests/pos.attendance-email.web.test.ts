import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmployeeAttendanceEmail } from "../lib/pos/attendance-email.web";

const payload = {
  fileName: "orangepos-attendance-20261101-20261126.xlsx",
  bytes: new Uint8Array([1, 2, 3]),
  recipients: ["owner@example.com", "accountant@example.com"],
  subject: "橘點 POS 員工工時報表｜2026/11/01 至 2026/11/26",
  body: "統計期間：2026/11/01 至 2026/11/26",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Web employee attendance email", () => {
  it("downloads the XLSX and opens a prefilled mail draft with manual-attachment guidance", async () => {
    const anchor = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
    const appendChild = vi.fn();
    const location = { href: "" };
    const setTimeout = vi.fn();
    const createElement = vi.fn(() => anchor);
    vi.stubGlobal("document", { createElement, body: { appendChild } });
    vi.stubGlobal("window", { location, setTimeout });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:attendance-report");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    const message = await sendEmployeeAttendanceEmail(payload);

    expect(anchor.download).toBe(payload.fileName);
    expect(anchor.href).toBe("blob:attendance-report");
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(location.href).toContain("mailto:owner%40example.com,accountant%40example.com");
    expect(location.href).toContain("subject=");
    expect(message).toContain("手動附加該 Excel");
  });
});
