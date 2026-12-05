import { describe, expect, it } from "vitest";
import { runPosQaSelfTests } from "./qa-self-test";

describe("POS QA self-test center", () => {
  it("runs every isolated sample case and returns a passing summary", () => {
    const results = runPosQaSelfTests();

    expect(results).toHaveLength(10);
    expect(new Set(results.map((result) => result.id)).size).toBe(10);
    expect(results.every((result) => result.title.length > 0 && result.detail.length > 0)).toBe(true);
    expect(results.filter((result) => !result.passed)).toEqual([]);
  });
});
