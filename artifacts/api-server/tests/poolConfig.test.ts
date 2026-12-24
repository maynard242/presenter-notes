import { describe, expect, it } from "vitest";
import { resolvePoolMax } from "../../../lib/db/src/poolConfig";

describe("PostgreSQL pool sizing", () => {
  it("uses a conservative default on Vercel and a larger standalone default", () => {
    expect(resolvePoolMax({})).toBe(10);
    expect(resolvePoolMax({ VERCEL: "1" })).toBe(1);
  });

  it("honors a bounded PG_POOL_MAX override", () => {
    expect(resolvePoolMax({ PG_POOL_MAX: "3", VERCEL: "1" })).toBe(3);
    expect(resolvePoolMax({ PG_POOL_MAX: "0" })).toBe(10);
    expect(resolvePoolMax({ PG_POOL_MAX: "999", VERCEL: "1" })).toBe(1);
  });
});
