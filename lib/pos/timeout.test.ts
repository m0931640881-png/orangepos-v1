import { describe, expect, it } from "vitest";
import { withTimeout } from "./timeout";

describe("withTimeout", () => {
  it("rejects stalled operations with a labeled timeout message", async () => {
    await expect(withTimeout(new Promise<never>(() => undefined), 5, "Firebase 登入")).rejects.toThrow("Firebase 登入逾時");
  });

  it("returns values from work that completes before the timeout", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100, "Firebase 登入")).resolves.toBe("ok");
  });
});
