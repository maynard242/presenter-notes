import { describe, expect, it } from "vitest";
import { markdownExceedsLimit, MAX_MARKDOWN_BYTES, utf8ByteLength } from "../../presenter-notes/src/lib/note-limits";

describe("frontend markdown byte limit", () => {
  it("counts UTF-8 bytes rather than JS string length", () => {
    expect(utf8ByteLength("💡")).toBe(4);
    expect(markdownExceedsLimit("a".repeat(MAX_MARKDOWN_BYTES))).toBe(false);
    expect(markdownExceedsLimit("a".repeat(MAX_MARKDOWN_BYTES + 1))).toBe(true);
    expect(markdownExceedsLimit("💡".repeat(MAX_MARKDOWN_BYTES / 4 + 1))).toBe(true);
  });
});
