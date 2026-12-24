import { Router, type IRouter, type Request, type Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { logger } from "./lib/logger";
import { checkAgentApiKey } from "./lib/agentAuth";
import {
  agentAuthClientId,
  clearFailedAgentAuth,
  failedAgentAuthRetryAfter,
  recordFailedAgentAuth,
} from "./lib/agentAuthThrottle";
import { consumeBudget } from "./lib/resourceGuards";
import { NOTE_LIMITS, isCalendarDate } from "./lib/noteValidation";
import { ServiceError } from "./lib/errors";
import {
  createNoteFromMarkdown,
  getNoteForUser,
  listEventsForUser,
  listNoteSummariesForUser,
  updateNoteForUser,
} from "./lib/notesService";

const AGENT_API_KEY = process.env.AGENT_API_KEY ?? "";
const AGENT_OWNER_USER_ID = process.env.AGENT_OWNER_USER_ID ?? "";

function ownerNotConfigured() {
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: "Agent owner not configured (AGENT_OWNER_USER_ID is unset).",
      },
    ],
  };
}

async function safeToolCall<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ServiceError)) logger.error("MCP tool failed");
    const text = error instanceof ServiceError
      ? `${error.message}${error.retryAfterSeconds ? ` Retry after ${error.retryAfterSeconds} seconds.` : ""}`
      : "Unable to complete note operation";
    return { isError: true as const, content: [{ type: "text" as const, text }] };
  }
}

function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: "presenter-notes", version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions:
        "Personal presenter notes server. Use these tools to upload and update markdown notes, list events, list/search existing talking points, and retrieve full note content. Notes are organized by event, date, and tags. Deletion stays in the authenticated web UI.",
    },
  );

  server.registerTool(
    "upload_note",
    {
      description:
        "Upload a markdown note to the presenter notes site. Supports YAML frontmatter (title, event, date, tags) at the top of the content. Body fields override frontmatter.",
      inputSchema: {
        filename: z
          .string()
          .min(1).max(NOTE_LIMITS.filename)
          .describe("Filename for the note, e.g. 'aiconf-2025-keynote.md'"),
        content: z
          .string()
          .max(NOTE_LIMITS.contentBytes)
          .refine((value) => Buffer.byteLength(value, "utf8") <= NOTE_LIMITS.contentBytes, "Content exceeds 256 KiB")
          .describe(
            "Full markdown content. May start with YAML frontmatter:\n---\ntitle: My Talk\nevent: AI Conf 2025\ndate: 2025-06-01\ntags: [AI, product]\n---\n\n## Body...",
          ),
        title: z.string().min(1).max(NOTE_LIMITS.title).optional().describe("Optional title (overrides frontmatter)"),
        event: z.string().min(1).max(NOTE_LIMITS.event).optional().describe("Optional event name (overrides frontmatter)"),
        eventDate: z
          .string()
          .refine(isCalendarDate, "Use a valid calendar date (YYYY-MM-DD)")
          .optional()
          .describe("Optional event date in YYYY-MM-DD format (overrides frontmatter)"),
        tags: z.array(z.string().min(1).max(NOTE_LIMITS.tag)).max(NOTE_LIMITS.tags).optional().describe("Optional tags array (overrides frontmatter)"),
      },
    },
    async ({ filename, content, title, event, eventDate, tags }) => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const note = await createNoteFromMarkdown(
        AGENT_OWNER_USER_ID,
        filename,
        content,
        { title, event, eventDate, tags },
      );
      return {
        content: [
          {
            type: "text" as const,
            text: `Uploaded note "${note.title}" (id: ${note.id}) to event "${note.event}".`,
          },
        ],
      };
    }),
  );

  server.registerTool(
    "list_notes",
    {
      description:
        "List presenter notes, optionally filtered by event name and/or tag. Returns metadata and SQL-projected previews, not full bodies. Use limit/offset to page and get_note for full content.",
      inputSchema: {
        event: z
          .string()
          .max(256)
          .optional()
          .describe("Optional event name to filter by (case-insensitive partial match)"),
        tag: z
          .string()
          .min(1)
          .max(NOTE_LIMITS.tag)
          .optional()
          .describe("Optional tag to filter by (case-insensitive exact match)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Max number of results to return (default 25)"),
        offset: z.number().int().min(0).max(100000).optional().describe("Page offset (default 0)"),
      },
    },
    async ({ event, tag, limit, offset }) => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const rows = await listNoteSummariesForUser(AGENT_OWNER_USER_ID, {
        event,
        tag,
        limit: limit ?? 25,
        offset: offset ?? 0,
      });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(rows.notes, null, 2) }],
      };
    }),
  );

  server.registerTool(
    "search_notes",
    {
      description:
        "Search presenter notes across title, event, and content. Optionally filter by tag. Returns matching notes with previews. Use limit/offset to page.",
      inputSchema: {
        query: z.string().min(1).max(256).describe("Search query (case-insensitive substring match)"),
        tag: z
          .string()
          .min(1)
          .max(NOTE_LIMITS.tag)
          .optional()
          .describe("Optional tag to filter by (case-insensitive exact match)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Max number of results to return (default 25)"),
        offset: z.number().int().min(0).max(100000).optional().describe("Page offset (default 0)"),
      },
    },
    async ({ query, tag, limit, offset }) => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const rows = await listNoteSummariesForUser(AGENT_OWNER_USER_ID, {
        search: query,
        tag,
        limit: limit ?? 25,
        offset: offset ?? 0,
      });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(rows.notes, null, 2) }],
      };
    }),
  );

  server.registerTool(
    "list_events",
    {
      description:
        "List distinct event names for the owner's notes, sorted alphabetically (up to 1000). Use these names to filter list_notes.",
      inputSchema: {},
    },
    async () => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const events = await listEventsForUser(AGENT_OWNER_USER_ID);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }],
      };
    }),
  );

  server.registerTool(
    "get_note",
    {
      description:
        "Fetch the full content of a single note by id. Returns the complete markdown body and metadata.",
      inputSchema: {
        id: z
          .number()
          .int()
          .min(1).max(2147483647)
          .describe("Numeric note id (from list_notes or search_notes)"),
      },
    },
    async ({ id }) => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const note = await getNoteForUser(AGENT_OWNER_USER_ID, id);
      if (!note) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: `No note found with id ${id}` }],
        };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(note, null, 2) }] };
    }),
  );

  server.registerTool(
    "update_note",
    {
      description:
        "Update an existing note by numeric id. Only submitted fields change. Pass eventDate: null to clear a date. Does not delete notes.",
      inputSchema: {
        id: z
          .number()
          .int()
          .min(1).max(2147483647)
          .describe("Numeric note id (from list_notes or search_notes)"),
        title: z.string().min(1).max(NOTE_LIMITS.title).optional().describe("Optional replacement title"),
        event: z.string().min(1).max(NOTE_LIMITS.event).optional().describe("Optional replacement event name"),
        eventDate: z
          .string()
          .refine(isCalendarDate, "Use a valid calendar date (YYYY-MM-DD)")
          .nullable()
          .optional()
          .describe("Optional event date in YYYY-MM-DD format, or null to clear the date"),
        tags: z.array(z.string().min(1).max(NOTE_LIMITS.tag)).max(NOTE_LIMITS.tags).optional().describe("Optional replacement tags array"),
        content: z
          .string()
          .max(NOTE_LIMITS.contentBytes)
          .refine((value) => Buffer.byteLength(value, "utf8") <= NOTE_LIMITS.contentBytes, "Content exceeds 256 KiB")
          .optional()
          .describe("Optional replacement markdown content (256 KiB UTF-8 max)"),
        filename: z
          .string()
          .min(1)
          .max(NOTE_LIMITS.filename)
          .nullable()
          .optional()
          .describe("Optional replacement filename, or null to clear it"),
      },
    },
    async ({ id, title, event, eventDate, tags, content, filename }) => safeToolCall(async () => {
      if (!AGENT_OWNER_USER_ID) return ownerNotConfigured();
      const patch = {
        ...(title !== undefined ? { title } : {}),
        ...(event !== undefined ? { event } : {}),
        ...(eventDate !== undefined ? { eventDate } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(content !== undefined ? { content } : {}),
        ...(filename !== undefined ? { filename } : {}),
      };
      if (Object.keys(patch).length === 0) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: "Provide at least one field to update: title, event, eventDate, tags, content, or filename." }],
        };
      }
      const note = await updateNoteForUser(AGENT_OWNER_USER_ID, id, patch);
      if (!note) {
        return {
          isError: true as const,
          content: [{ type: "text" as const, text: `No note found with id ${id}` }],
        };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(note, null, 2) }] };
    }),
  );

  return server;
}

const router: IRouter = Router();

async function handleMcp(req: Request, res: Response): Promise<void> {
  const clientId = agentAuthClientId(req);
  const retryAfter = failedAgentAuthRetryAfter(clientId);
  if (retryAfter) {
    res
      .status(429)
      .set("Retry-After", String(retryAfter))
      .json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Too many failed authentication attempts" },
        id: null,
      });
    return;
  }

  if (!checkAgentApiKey(req, AGENT_API_KEY)) {
    recordFailedAgentAuth(clientId);
    res
      .status(401)
      .set("WWW-Authenticate", 'Bearer realm="presenter-notes"')
      .json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: missing or invalid API key" },
        id: null,
      });
    return;
  }
  clearFailedAgentAuth(clientId);

  try {
    if (AGENT_OWNER_USER_ID) await consumeBudget(AGENT_OWNER_USER_ID, "request");
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.retryAfterSeconds) res.set("Retry-After", String(error.retryAfterSeconds));
      res.status(error.statusCode).json({ jsonrpc: "2.0", error: { code: -32000, message: error.message }, id: null });
    } else {
      logger.error("MCP budget check failed");
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal MCP error" }, id: null });
    }
    return;
  }

  // The SDK dispatches batch entries concurrently. One HTTP budget charge must
  // never authorize an arbitrary number of expensive read operations.
  if (Array.isArray(req.body)) {
    res.status(400).json({ jsonrpc: "2.0", error: { code: -32600, message: "Batch requests are not supported" }, id: null });
    return;
  }

  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    logger.error("MCP request failed");
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP error" },
        id: null,
      });
    }
  }
}

router.post("/mcp", handleMcp);
router.get("/mcp", handleMcp);
router.delete("/mcp", handleMcp);

export default router;
