import { describe, expect, it } from "vitest";
import { getPosLayoutTier } from "./screen-layout";

describe("POS screen layout tiers", () => {
  it("selects large POS mode at 1024 logical pixels and above", () => {
    expect(getPosLayoutTier(1023)).toBe("tablet");
    expect(getPosLayoutTier(1024)).toBe("large");
    expect(getPosLayoutTier(1560)).toBe("large");
  });

  it("keeps tablet and compact layouts below the large-screen breakpoint", () => {
    expect(getPosLayoutTier(768)).toBe("tablet");
    expect(getPosLayoutTier(767)).toBe("compact");
    expect(getPosLayoutTier(Number.NaN)).toBe("compact");
  });
});
