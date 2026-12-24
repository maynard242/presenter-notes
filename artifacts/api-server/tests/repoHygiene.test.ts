import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../..");

describe("public-repo secret and PII hygiene", () => {
  it.each([
    "check-existing-users.mjs",
    "migrate-legacy-notes.mjs",
    "docs/releases/2026-11-21-user-ownership-migration.md",
  ])("does not embed personal emails or live Clerk user ids in %s", async (relative) => {
    const text = await readFile(path.join(root, relative), "utf8");
    expect(text).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(text).not.toMatch(/user_[A-Za-z0-9]{20,}/);
  });

  it("rejects a malformed Clerk owner id before connecting", () => {
    const result = spawnSync(process.execPath, ["migrate-legacy-notes.mjs", "not-a-user"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: "postgresql://postgres@127.0.0.1:1/should_not_connect" },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Clerk user id");
    expect(result.stderr).not.toContain("should_not_connect");
    expect(result.stderr).not.toMatch(/ECONNREFUSED|connect/i);
  });
});
