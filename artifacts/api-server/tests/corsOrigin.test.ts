import { describe, expect, it } from "vitest";
import { parseCorsOrigins } from "../src/lib/corsOrigin";

describe("CORS allowlist parsing", () => {
  it("keeps same-origin only when unset or blank", () => {
    expect(parseCorsOrigins(undefined)).toBe(false);
    expect(parseCorsOrigins("")).toBe(false);
    expect(parseCorsOrigins("  ,  ")).toBe(false);
  });

  it("accepts exact http(s) origins", () => {
    expect(parseCorsOrigins("https://notes.example.com, http://localhost:5173")).toEqual([
      "https://notes.example.com",
      "http://localhost:5173",
    ]);
  });

  it.each(["*", "https://notes.example.com/app", "https://notes.example.com?x=1", "notes.example.com", "https://user:pass@notes.example.com"])(
    "fails closed on unsafe CORS_ORIGIN %s",
    (value) => {
      expect(parseCorsOrigins(value)).toBe(false);
    },
  );
});
