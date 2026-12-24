import { describe, expect, it } from "vitest";
import { safeEqual } from "../src/lib/safeEqual";

describe("constant-time secret compare", () => {
  it("accepts identical secrets and rejects different values or lengths", () => {
    expect(safeEqual("synthetic-agent-key", "synthetic-agent-key")).toBe(true);
    expect(safeEqual("synthetic-agent-key", "synthetic-agent-kez")).toBe(false);
    expect(safeEqual("short", "much-longer-secret")).toBe(false);
    expect(safeEqual("", "synthetic-agent-key")).toBe(false);
  });
});
