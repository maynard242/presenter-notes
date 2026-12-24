import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const service = vi.hoisted(() => ({
  createNoteFromMarkdown: vi.fn(),
  getNoteForUser: vi.fn(),
  listEventsForUser: vi.fn(),
  listNotesForUser: vi.fn(),
  listNoteSummariesForUser: vi.fn(),
  updateNoteForUser: vi.fn(),
}));
vi.mock("../src/lib/notesService", () => service);
const budgets = vi.hoisted(() => ({ consumeBudget: vi.fn() }));
vi.mock("../src/lib/resourceGuards", () => budgets);
import { ServiceError } from "../src/lib/errors";
import { AGENT_AUTH_THROTTLE, resetAgentAuthThrottle } from "../src/lib/agentAuthThrottle";
vi.mock("../src/lib/logger", () => ({ logger: { error: vi.fn() } }));

let server: Server;
let base: string;

beforeAll(async () => {
  vi.stubEnv("AGENT_API_KEY", "synthetic-agent-key");
  vi.stubEnv("AGENT_OWNER_USER_ID", "user-agent-owner");
  const { default: router } = await import("../src/mcp");
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", router);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  vi.unstubAllEnvs();
});

beforeEach(() => {
  resetAgentAuthThrottle();
});

async function rpc(
  method: string,
  params: object = {},
  token: string | null = "synthetic-agent-key",
  suffix = "",
) {
  return fetch(`${base}/api/mcp${suffix}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

async function result(res: Response) {
  const text = await res.text();
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  return JSON.parse(data ? data.slice(6) : text);
}

describe("MCP security boundary", () => {
  it.each([0, 2, 100])("rejects a %i-entry batch without dispatching any tool", async (count) => {
    const body = Array.from({ length: count }, (_, index) => ({ jsonrpc: "2.0", id: index + 1, method: "tools/call", params: { name: "get_note", arguments: { id: 1 } } }));
    const res = await fetch(`${base}/api/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer synthetic-agent-key" }, body: JSON.stringify(body) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: -32600, message: "Batch requests are not supported" } });
    expect(budgets.consumeBudget).toHaveBeenCalledExactlyOnceWith("user-agent-owner", "request");
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });
  it("projects metadata and propagates bounded pagination to the owner-scoped service", async () => {
    service.listNoteSummariesForUser.mockResolvedValue({ notes: [{ id: 1, preview: "preview" }], hasMore: false });
    const res = await rpc("tools/call", { name: "list_notes", arguments: { limit: 10, offset: 20 } });
    expect(res.status).toBe(200);
    expect(service.listNoteSummariesForUser).toHaveBeenCalledWith("user-agent-owner", { event: undefined, tag: undefined, limit: 10, offset: 20 });
    expect(JSON.parse((await result(res)).result.content[0].text)).toEqual([{ id: 1, preview: "preview" }]);
  });
  it("enforces the authenticated request budget before invoking tools", async () => {
    budgets.consumeBudget.mockRejectedValueOnce(new ServiceError(429, "Request budget exceeded", 60));
    const res = await rpc("tools/list");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect((await result(res)).error.message).toBe("Request budget exceeded");
  });
  it("never returns raw SQL or unexpected exception messages from a tool", async () => {
    service.getNoteForUser.mockRejectedValueOnce(new Error("SELECT synthetic-private-data"));
    const res = await rpc("tools/call", { name: "get_note", arguments: { id: 1 } });
    const response = (await result(res)).result;
    expect(response.isError).toBe(true);
    expect(response.content[0].text).toBe("Unable to complete note operation");
  });
  it.each([null, "wrong-key"])(
    "rejects unauthorized requests: %s",
    async (token) => {
      expect((await rpc("tools/list", {}, token)).status).toBe(401);
      for (const fn of Object.values(service))
        expect(fn).not.toHaveBeenCalled();
    },
  );

  it("throttles a burst of failed MCP authentications and recovers after reset", async () => {
    for (let i = 0; i < AGENT_AUTH_THROTTLE.maxFailures; i += 1) {
      expect((await rpc("tools/list", {}, "wrong-key")).status).toBe(401);
    }
    const blocked = await rpc("tools/list");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await result(blocked)).error.message).toBe("Too many failed authentication attempts");
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();

    resetAgentAuthThrottle();
    expect((await rpc("tools/list")).status).toBe(200);
  });

  it("does not accept keys in URLs", async () => {
    expect(
      (await rpc("tools/list", {}, null, "?apiKey=synthetic-agent-key")).status,
    ).toBe(401);
  });

  it("initializes the upgraded SDK transport", async () => {
    const res = await rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "regression-test", version: "1" },
    });
    expect(res.status).toBe(200);
    expect((await result(res)).result.serverInfo.name).toBe("presenter-notes");
  });

  it("exposes only the intended six tools and never delete_note", async () => {
    const res = await rpc("tools/list");
    expect(res.status).toBe(200);
    const names = (await result(res)).result.tools
      .map((tool: { name: string }) => tool.name)
      .sort();
    expect(names).toEqual(["get_note", "list_events", "list_notes", "search_notes", "update_note", "upload_note"]);
    expect(names).not.toContain("delete_note");
  });

  it("scopes tool reads to the configured owner", async () => {
    service.getNoteForUser.mockResolvedValue(null);
    const res = await rpc("tools/call", {
      name: "get_note",
      arguments: { id: 42, userId: "user-victim" },
    });
    expect(res.status).toBe(200);
    expect(service.getNoteForUser).toHaveBeenCalledWith("user-agent-owner", 42);
    expect((await result(res)).result.isError).toBe(true);
  });

  it("rejects oversized UTF-8 tool content before storage", async () => {
    const res = await rpc("tools/call", {
      name: "upload_note",
      arguments: { filename: "talk.md", content: "💡".repeat(70_000) },
    });
    expect(res.status).toBe(200);
    expect((await result(res)).result.isError).toBe(true);
    expect(service.createNoteFromMarkdown).not.toHaveBeenCalled();
  });
  it("bounds list results before executing storage queries", async () => {
    const res = await rpc("tools/call", {
      name: "list_notes",
      arguments: { limit: 101 },
    });
    expect(res.status).toBe(200);
    expect((await result(res)).result.isError).toBe(true);
    expect(service.listNoteSummariesForUser).not.toHaveBeenCalled();
  });

  it("passes tag filters through list_notes and search_notes", async () => {
    service.listNoteSummariesForUser.mockResolvedValue({ notes: [{ id: 2, preview: "tagged" }], hasMore: false });
    const listed = await rpc("tools/call", { name: "list_notes", arguments: { event: "Summit", tag: "AI", limit: 5, offset: 10 } });
    expect(listed.status).toBe(200);
    expect(service.listNoteSummariesForUser).toHaveBeenCalledWith("user-agent-owner", {
      event: "Summit", tag: "AI", limit: 5, offset: 10,
    });
    const searched = await rpc("tools/call", { name: "search_notes", arguments: { query: "opening", tag: "AI", limit: 5, offset: 15 } });
    expect(searched.status).toBe(200);
    expect(service.listNoteSummariesForUser).toHaveBeenLastCalledWith("user-agent-owner", {
      search: "opening", tag: "AI", limit: 5, offset: 15,
    });
  });

  it("defaults search_notes offset to 0 and rejects out-of-range offsets", async () => {
    service.listNoteSummariesForUser.mockResolvedValue({ notes: [], hasMore: false });
    const ok = await rpc("tools/call", { name: "search_notes", arguments: { query: "talk" } });
    expect(ok.status).toBe(200);
    expect(service.listNoteSummariesForUser).toHaveBeenCalledWith("user-agent-owner", {
      search: "talk", tag: undefined, limit: 25, offset: 0,
    });
    const bad = await rpc("tools/call", { name: "search_notes", arguments: { query: "talk", offset: 100001 } });
    expect((await result(bad)).result.isError).toBe(true);
    expect(service.listNoteSummariesForUser).toHaveBeenCalledTimes(1);
  });

  it("lists distinct events for the configured owner", async () => {
    service.listEventsForUser.mockResolvedValue(["AI Conf", "Summit"]);
    const res = await rpc("tools/call", { name: "list_events", arguments: { userId: "user-victim" } });
    expect(res.status).toBe(200);
    expect(service.listEventsForUser).toHaveBeenCalledWith("user-agent-owner");
    expect(JSON.parse((await result(res)).result.content[0].text)).toEqual(["AI Conf", "Summit"]);
  });

  it("partially updates a note through the owner-scoped service", async () => {
    service.updateNoteForUser.mockResolvedValue({ id: 7, title: "Revised", event: "Summit", content: "# New" });
    const res = await rpc("tools/call", {
      name: "update_note",
      arguments: { id: 7, title: "Revised", userId: "user-victim" },
    });
    expect(res.status).toBe(200);
    expect(service.updateNoteForUser).toHaveBeenCalledWith("user-agent-owner", 7, { title: "Revised" });
    expect(JSON.parse((await result(res)).result.content[0].text)).toMatchObject({ id: 7, title: "Revised" });
  });

  it("clears eventDate when update_note receives null", async () => {
    service.updateNoteForUser.mockResolvedValue({ id: 7, eventDate: null });
    const res = await rpc("tools/call", { name: "update_note", arguments: { id: 7, eventDate: null } });
    expect(res.status).toBe(200);
    expect(service.updateNoteForUser).toHaveBeenCalledWith("user-agent-owner", 7, { eventDate: null });
    expect((await result(res)).result.isError).toBeFalsy();
  });

  it("rejects update_note when no updatable fields are provided", async () => {
    const res = await rpc("tools/call", { name: "update_note", arguments: { id: 7 } });
    expect(res.status).toBe(200);
    const response = (await result(res)).result;
    expect(response.isError).toBe(true);
    expect(response.content[0].text).toMatch(/at least one field/i);
    expect(service.updateNoteForUser).not.toHaveBeenCalled();
  });

  it("returns a clear error when update_note cannot find the owner note", async () => {
    service.updateNoteForUser.mockResolvedValue(null);
    const res = await rpc("tools/call", { name: "update_note", arguments: { id: 99, title: "Missing" } });
    expect(res.status).toBe(200);
    const response = (await result(res)).result;
    expect(response.isError).toBe(true);
    expect(response.content[0].text).toBe("No note found with id 99");
  });

  it("rejects invalid and oversized UTF-8 update_note content before storage", async () => {
    const oversized = await rpc("tools/call", {
      name: "update_note",
      arguments: { id: 7, content: "💡".repeat(70_000) },
    });
    expect(oversized.status).toBe(200);
    expect((await result(oversized)).result.isError).toBe(true);
    const invalidDate = await rpc("tools/call", {
      name: "update_note",
      arguments: { id: 7, eventDate: "2025-02-30" },
    });
    expect((await result(invalidDate)).result.isError).toBe(true);
    expect(service.updateNoteForUser).not.toHaveBeenCalled();
  });
});
