# Presenter Notes

A personal, login-protected website for storing and organizing presentation talking points. Notes are organized by date and event, with substring search, Markdown rendering, and agent access through a REST upload endpoint and a Model Context Protocol (MCP) server.

Built for speakers who want a quiet, focused space to keep their talks organized, like a well-worn notebook before stepping on stage.

Production: https://presenter-notes-api-server.vercel.app. See the [hardening release record](docs/releases/2026-10-31-hardening.md) for the deployed application commit, migration verification, smoke checks, acceptance, and cleanup status.

## Features

- **Login-protected** with [Clerk](https://clerk.com). Your notes stay yours
- **Markdown notes** with YAML frontmatter (title, event, date, tags), rendered with `react-markdown` + `remark-gfm`
- **Search & filter** across title, event, and content; chip-style event filters combine with search
- **File upload** through the UI (drag-and-drop or file picker)
- **REST endpoint** for any HTTP-capable agent (Replit Agent, Anthropic API tool use, scripts, etc.)
- **MCP server** at `/api/mcp` for Claude Desktop, Cursor, Hermes, and other MCP clients. Tools: `upload_note`, `update_note`, `list_notes`, `search_notes`, `list_events`, `get_note`
- **Bounded browsing** with metadata-only pages, content previews, and Previous/Next controls
- **Mobile-friendly** responsive layout
- **Light and dark mode**, toggled from the header (sun/moon icon) or following the OS preference by default; choice is remembered per-browser
- Warm amber styling, serif headlines, soft background imagery. Calm and focused

## Tech Stack

- **Monorepo**: pnpm workspaces, TypeScript 5.9, Node 24
- **Frontend**: React 19 + Vite 7
- **Backend**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Auth**: Clerk (Replit-managed)
- **API contract**: OpenAPI + Orval codegen → React Query hooks + Zod schemas
- **MCP**: `@modelcontextprotocol/sdk` over Streamable HTTP

## Project Structure

```
artifacts/
  presenter-notes/    # React + Vite frontend (preview path: /)
  api-server/         # Express API (mounted at /api)
  mockup-sandbox/     # Component preview server (design canvas)
lib/
  api-spec/           # OpenAPI spec (single source of truth)
  api-zod/            # Generated Zod schemas
  api-client-react/   # Generated React Query hooks
  db/                 # Drizzle schema + DB client
scripts/              # Shared utility scripts
```

## Local Development

Requires Node 24, pnpm 12 (see `packageManager` in `package.json`), and a PostgreSQL database.

```bash
pnpm install --frozen-lockfile
```

Set environment variables (see [Environment Variables](#environment-variables)). Then run each artifact in its own terminal:

```bash
PORT=3001 pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/presenter-notes run dev
```

The frontend defaults to port 5173. Requests use same-origin `/api` paths: outside Replit, use a reverse proxy routing `/api/*` to the API on port 3001 and other paths to Vite. The bare Vite server does not proxy API requests. Export environment variables into the appropriate shells; the API does not automatically load `.env` files. The development-only sandbox defaults to port 5174 and `BASE_PATH=/`.

Both Vite servers bind to `localhost` by default, overriding the legacy CLI `--host 0.0.0.0`. For deliberate LAN access, set `DEV_SERVER_HOST=0.0.0.0` and provide exact comma-separated `DEV_ALLOWED_HOSTS`; do not expose a dev server as production. A validated `REPLIT_DEV_DOMAIN` is allowed explicitly. Production API origins must be configured separately below.

### Verification

```bash
pnpm test
pnpm run typecheck
pnpm run build
pnpm run security:check
pnpm run vercel-build
```

Default Vitest tests use synthetic identities, ephemeral local HTTP/Vite servers, and mocked database transport. PostgreSQL integration suites are opt-in and skip without `TEST_DATABASE_URL`. They refuse non-loopback hosts or database names not ending in `_test`, create unique temporary schemas, and remove only those schemas afterward. Never supply a production database.

```bash
# Point at an isolated local PostgreSQL test database, not application data:
TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:5432/presenter_notes_test' pnpm test
```

The PostgreSQL suites exercise actual atomic rate windows, separately pooled connections, quota races, rollback, migration idempotency, and service/REST/MCP CRUD. Clerk identity is synthetic in these tests: they do not prove real Clerk login/session integration. `security:check` audits all workspace dependencies and fails for any known vulnerability. See [the security review](docs/security-review.md) for coverage and limitations.

## Environment Variables

| Name | Required | Description |
|------|----------|-------------|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `CLERK_SECRET_KEY` | yes | Clerk backend secret key |
| `CLERK_PUBLISHABLE_KEY` | yes | Clerk frontend publishable key (server-side host derivation) |
| `VITE_CLERK_PUBLISHABLE_KEY` | yes | Same key, exposed to the Vite frontend |
| `AGENT_API_KEY` | yes (for agents) | Shared secret protecting both REST `/api/notes/agent-upload` and MCP `/api/mcp`. Choose any strong random string. |
| `AGENT_OWNER_USER_ID` | yes (for agents) | Clerk user id (placeholder form: `user_YOUR_CLERK_USER_ID`) that owns notes created, read, or updated by the agent surfaces. Required for agent endpoints; if unset, agent uploads return 503 and MCP tools return an error. Find your id while signed in by opening the browser DevTools Console and running `window.Clerk?.user?.id`, or copy it from the Clerk Dashboard Users page. |
| `CORS_ORIGIN` | no | Comma-separated allowlist of origins permitted to make credentialed cross-origin requests (e.g. `https://app.example.com`). Leave unset for single-domain deployments (Vercel/Replit). Same-origin requests do not need CORS. Do not use `*` here; credentialed CORS forbids wildcards. |
| `PORT` | standalone API only | Listener port; not required by the Vercel handler |
| `VITE_CLERK_PROXY_URL` | no | Optional frontend Clerk proxy URL |
| `BASE_PATH` | no | Frontend/sandbox base path; defaults to `/` |
| `APP_ORIGINS` | production API: yes | Exact comma-separated HTTPS public origins, e.g. `https://presenter-notes-api-server.vercel.app`. Forwarded headers can select only an explicitly allowed origin; malformed/multiple values are rejected. Missing/invalid configuration fails closed with 503. Nonproduction also permits loopback HTTP and the exact validated Replit development domain. |
| `DEV_SERVER_HOST` | no | Explicit Vite listen host; default `localhost`. LAN listening must be deliberate. |
| `DEV_ALLOWED_HOSTS` | no | Exact comma-separated additional Vite hostnames; URLs, wildcards, and domain suffix rules are rejected. |
| `TEST_DATABASE_URL` | integration tests only | Disposable loopback PostgreSQL database whose name ends in `_test`; test schemas are created and dropped. |
| `PG_POOL_MAX` | no | PostgreSQL pool size, integer 1 to 50. Defaults to `1` when `VERCEL` is set and `10` otherwise. |

`SESSION_SECRET` is not used. On Replit, Clerk keys are auto-provisioned; set **both** `AGENT_API_KEY` and `AGENT_OWNER_USER_ID` for agent access.

> **Upgrading from a pre-ownership build:** legacy databases need a reviewed migration to add `user_id`, backfill existing notes with the intended owner, and then enforce `NOT NULL`. Back up first. Do not delete existing notes or use a forced schema push as an upgrade shortcut. Builds, deployments, and the post-merge helper do not migrate the database.

## Database

Schema is defined in `lib/db/src/schema/` using Drizzle. To push schema changes during development:

```bash
pnpm --filter @workspace/db run push
```

Tables:
- `notes`: id (serial), user_id (required owner), title, event, event_date (text or null), content (Markdown), tags (text[]), filename (nullable), created_at, updated_at
- `resource_guards`: one row per authenticated owner, with separate request/write minute windows and counters

### Additive hardening migration (existing owner-scoped databases)

Before running this release against an existing database, review `lib/db/migrations/0001_resource_hardening.sql` and apply it explicitly. It creates the guard table and two owner indexes; it does not rewrite notes, backfill ownership, or delete data. Provision a new database's `notes` schema separately first. Load `DATABASE_URL` securely into the command environment; the runner does not load credential files or print connection details.

```bash
pnpm --filter @workspace/db exec node scripts/harden.mjs --apply
pnpm --filter @workspace/db exec node scripts/harden.mjs --verify
```

The runner uses a transaction, migration advisory lock, 5-second lock timeout and 30-second statement timeout. It validates the exact guard columns/defaults/primary key and index definitions, rolls back on mismatch, and reads back committed catalog state. Reapplication is idempotent. Ordinary index creation can briefly block writes; schedule accordingly, and investigate a timeout rather than using a forced schema push. Deploy/build/post-merge never applies it automatically. To roll back application code, leave these additive objects in place; do not drop data or schema as an application rollback shortcut.

### Input, rate and storage policy

- Content/Markdown: **256 KiB UTF-8**, including raw upload frontmatter; JSON envelope: **1 MiB**. Oversized content/envelopes return `413`.
- Title/event: nonblank, at most **256** characters; filename: at most **255**; tags: at most **32**, each nonblank and at most **64** characters. Invalid input returns `400`.
- Dates: real calendar dates in `YYYY-MM-DD`, years `0001` to `9999`, or `null` to clear. Invalid new dates are rejected. Existing malformed dates are not rewritten; the UI displays a safe fallback. Partial updates validate only submitted fields, allowing gradual legacy repairs.
- Authenticated owner budgets: **120 requests/minute**, plus **20 persistence write attempts/minute**, shared across browser and agent access to that owner. PostgreSQL atomic fixed windows survive serverless restarts; `429` responses include `Retry-After: 60`. A fixed-window boundary can allow adjacent bursts; this is not a smooth sliding-window limit.
- MCP accepts one JSON-RPC message per HTTP request; arrays/batches return `400` / `-32600` before tool dispatch, preventing batch reads from bypassing the HTTP request budget.
- Write budget charges commit before note transactions, including quota failures/rollbacks. Invalid input is still charged to the authenticated request budget but may be rejected before the persistence write budget. Unauthenticated traffic creates no budget rows.
- Per owner: **1000 notes**, **100 MiB** total UTF-8 text across title/event/content/date/filename/tags (not physical PostgreSQL storage). Quota failures return `409`. All app creates/updates/deletes take the same owner advisory transaction lock. Existing over-quota owners retain reads/deletes and non-growing updates. No automatic truncation or deletion occurs.
- The controls require the guard migration and fail closed if the database is unavailable. Lock/statement timeouts in resource transactions return safe `503` errors. They do not replace hosting-level protection for unauthenticated traffic, Clerk signup policy, backups, or a global user-count/storage cap.

## API

The contract lives in `lib/api-spec/openapi.yaml`. After editing it, regenerate the client:

```bash
pnpm --filter @workspace/api-spec run codegen
```

The command automatically repairs Orval's split-Zod barrel using `scripts/finalize-codegen.mjs`. Edit the spec/config, not generated schemas. Do not change the API title (`Api`).

### REST endpoints (Clerk session required, except where noted)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/api/notes/page` | Clerk | Metadata/previews; `search`, `event`, `limit` (default 25, max 100), `offset` (default 0, max 100000); `{notes, hasMore}` |
| GET | `/api/notes` | Clerk | Legacy full-content array; `search`, `event`, `limit` (default/max 10), `offset` (max 100000) |
| GET | `/api/notes/:id` | Clerk | Get a single note |
| POST | `/api/notes` | Clerk | Create note from JSON body |
| PATCH | `/api/notes/:id` | Clerk | Update note |
| DELETE | `/api/notes/:id` | Clerk | Delete note |
| POST | `/api/notes/upload` | Clerk | Upload a markdown file (parses frontmatter) |
| GET | `/api/notes/events` | Clerk | List up to 1000 distinct events |
| GET | `/api/notes/stats` | Clerk | Aggregate counts and top events; no full note bodies |
| POST | `/api/notes/agent-upload` | `AGENT_API_KEY` | Programmatic upload from any agent |

### Agent REST upload

Auth is via `Authorization: Bearer <AGENT_API_KEY>` (or `X-API-Key`). Body and
query-string credentials are rejected. Failed agent authentication is throttled
per connecting client: after 10 failures in 60 seconds the endpoint returns
`429` with `Retry-After`.

```bash
curl -X POST https://<your-domain>/api/notes/agent-upload \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <AGENT_API_KEY>' \
  -d '{
    "filename": "my-talk.md",
    "content": "---\ntitle: My Talk\nevent: AI Conf 2025\ndate: 2025-06-01\ntags: [AI, product]\n---\n\n## Opening\n..."
  }'
```

The parser supports a small YAML-like subset: single-line `title`, `event`, `date` (or `eventDate`), and inline/list-style `tags`, not arbitrary YAML. Non-null title/event overrides take precedence; an explicit `eventDate: null` clears even a frontmatter date. Effective fields are validated after parsing. Uploads always create a new note; filenames are not deduplicated.

## MCP Server (for Claude Desktop, Cursor, etc.)

The MCP server is exposed at `POST /api/mcp` using the Streamable HTTP transport in stateless mode. Auth is via the same `AGENT_API_KEY`, sent as a header. Query-param and body-field credentials are rejected because those leak through logs.

**Supported headers:**
- `Authorization: Bearer <AGENT_API_KEY>`
- `X-API-Key: <AGENT_API_KEY>`

Agent reads and writes are scoped to `AGENT_OWNER_USER_ID`. MCP does not accept a caller-supplied user id.

### Tools exposed

| Tool | Purpose |
|------|---------|
| `upload_note` | Upload markdown content, with optional title/event/date/tags overrides |
| `update_note` | Update an existing note by numeric `id`. Partial fields: `title`, `event`, `eventDate` (`null` clears the date), `tags`, `content`, `filename` (`null` clears the filename). Same validation, UTF-8 content limit, owner scope, write budget, and storage quota as REST `PATCH /api/notes/:id`. Errors if no fields are provided or the id is missing for the owner. |
| `list_notes` | Metadata/previews with optional `event` (case-insensitive partial) and `tag` (case-insensitive exact) filters, `limit` (default 25, max 100) and `offset` (max 100000); retains JSON array tool output |
| `search_notes` | Substring search across title, event, content; optional `tag` filter; metadata/previews; `limit` default 25/max 100; `offset` default 0/max 100000 |
| `list_events` | Distinct event names for the agent owner (up to 1000), sorted alphabetically |
| `get_note` | Fetch full content of one note by numeric id |

Note deletion is intentionally omitted from MCP; delete notes in the authenticated web UI.

### Wiring into Claude Desktop

Claude Desktop speaks MCP over stdio, so wrap the remote URL with `mcp-remote`. Edit your Claude Desktop config:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "presenter-notes": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<your-deployed-domain>/api/mcp",
        "--header",
        "Authorization: Bearer <AGENT_API_KEY>"
      ]
    }
  }
}
```

Restart Claude Desktop. The MCP tools will appear in the tool menu, and you can say things like *"upload this markdown to my presenter notes for AI Conf 2025."*

### Wiring into a Streamable HTTP MCP client

Most MCP-aware clients accept the same Streamable HTTP URL directly. Use placeholders only:

```json
{
  "url": "https://<your-deployed-domain>/api/mcp",
  "headers": {
    "Authorization": "Bearer <AGENT_API_KEY>"
  }
}
```

`X-API-Key: <AGENT_API_KEY>` is also accepted.

### Wiring into Hermes

Keep the secret in `~/.hermes/.env` and reference it from `~/.hermes/config.yaml`.

`~/.hermes/.env`:

```bash
PRESENTER_NOTES_AGENT_API_KEY=<AGENT_API_KEY>
```

`~/.hermes/config.yaml`:

```yaml
mcp_servers:
  presenter-notes:
    url: "https://<your-deployed-domain>/api/mcp"
    headers:
      Authorization: "Bearer ${PRESENTER_NOTES_AGENT_API_KEY}"
```

After saving both files, run `/reload mcp` in Hermes so the six tools load.

## Security Notes

- Both the REST agent endpoint and the MCP endpoint use a single shared `AGENT_API_KEY` secret.
- Token comparison is constant-time and does not short-circuit on length mismatch.
- Query-param and body-field auth are intentionally **not** supported. Secrets in URLs or bodies leak through proxy logs, browser history, and referer headers.
- Failed agent authentication is throttled in memory per connecting address (10 failures / 60 seconds, at most 1024 tracked clients) and returns `429` with `Retry-After`.
- All user-facing routes require a valid Clerk session.
- All Drizzle queries use parameter binding.
- All note operations are scoped to the authenticated user, or `AGENT_OWNER_USER_ID` for agents. Missing key/owner configuration fails closed.
- Search uses escaped `ILIKE` substring patterns, not PostgreSQL full-text search. Metadata pages project only 240-character previews in PostgreSQL; full note content is retrieved by ID. Pagination uses a deterministic date/creation/id order, but concurrent changes can shift offset pages; it is not a snapshot cursor.
- Shared service validation, durable PostgreSQL budgets, serialized quotas, safe error responses, and explicit trusted origins apply across supported ingress paths. Direct database writers are outside these application controls.
- Security-review scope, known limitations, and follow-ups are recorded in [docs/security-review.md](docs/security-review.md). Passing checks is not a guarantee that no vulnerabilities exist.

## Deployment

### Vercel (recommended)

The build uses Vercel's [Build Output API](https://vercel.com/docs/build-output-api/v3). `scripts/finalize-vercel.mjs` assembles `.vercel/output/` directly, with the bundled Express app at `functions/api.func/` and the Vite SPA at `static/`. Routing is set explicitly in `config.json`, so there's no reliance on framework auto-detection or filename conventions.

**Steps:**

1. Push the repo to GitHub and import it into Vercel.
2. Leave the framework preset as **Other**. In **Settings → Build & Output Settings**, leave all overrides off. `vercel.json` provides the build and install commands.
3. In **Settings → Environment Variables**, set:
   - `DATABASE_URL`
   - `CLERK_SECRET_KEY`
   - `CLERK_PUBLISHABLE_KEY`
   - `VITE_CLERK_PUBLISHABLE_KEY` (same value)
   - `AGENT_API_KEY` (any strong random string)
   - `AGENT_OWNER_USER_ID` (Clerk user id that owns agent-created and agent-read notes)
   - `APP_ORIGINS` (exact HTTPS production origin, plus any deliberately supported custom domains)
   - `CORS_ORIGIN` (only if the frontend is hosted on a different origin from the API)
   - `PG_POOL_MAX` (optional pool size, integer 1 to 50)
4. Provision a fresh database or apply/verify the reviewed additive migration above for an existing owner-scoped database **before** deploying this release. Deployment does not run migrations or modify existing notes.
5. Deploy. `vercel-build` chains: API bundle → Vite build → `finalize-vercel.mjs` (writes `.vercel/output/`). Preview deployment domains must be explicitly included in that environment's `APP_ORIGINS` if API access is intended; arbitrary Vercel domains are not implicitly trusted.
6. Update your Claude Desktop / Cursor / Hermes / agent config with the deployed URL: `https://<your-app>.vercel.app/api/mcp`.

**Notes:**

- The MCP endpoint runs in stateless Streamable HTTP mode. The function metadata selects Node 24. Configure timeout limits in Vercel function metadata/settings; the source `maxDuration` export alone is not a Build Output API configuration guarantee.
- The Clerk Frontend API proxy runs inside the same function at `/__clerk` (Clerk's registered path; production instances reject any other advertised proxy path with `host_invalid`) and at `/api/__clerk` (compatibility alias). Custom domains work without DNS CNAME setup.
- `.vercel/output/` is generated at build time and gitignored.

### Replit

This app also runs on [Replit Deployments](https://docs.replit.com/category/deployments). After deploying:

1. Set `AGENT_API_KEY` (strong random string), `AGENT_OWNER_USER_ID`, and production `APP_ORIGINS` in the Secrets tab. Replit deployment/custom domains need explicit HTTPS entries; the validated dev domain is trusted only outside production.
2. Apply/verify the reviewed migration separately, then restart the API Server workflow.
3. Update your Claude Desktop / Cursor / agent config with the deployed URL.

## License

MIT
