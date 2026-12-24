# Migration Guide

## Legacy notes migration (pre-ownership builds)

If you have an existing database from a build before user ownership was enforced, follow these steps to migrate your notes.

### Prerequisites

- Your Neon database URL
- Your Clerk user ID (while signed in, run `window.Clerk?.user?.id` in the browser DevTools Console, or copy it from Clerk Dashboard → Users)

### Steps

1. **Install dependencies** (if not already installed):

```bash
pnpm install --frozen-lockfile
```

2. **Run the migration**:

```bash
DATABASE_URL='postgresql://...' node migrate-legacy-notes.mjs user_YOUR_CLERK_USER_ID
```

This script will:
- Add the `user_id` column if it doesn't exist
- Backfill all existing notes with your user ID
- Enforce `NOT NULL` on `user_id`
- Create owner indexes for efficient listing

3. **Apply the resource guards migration**:

```bash
DATABASE_URL='postgresql://...' pnpm --filter @workspace/db exec node scripts/harden.mjs --apply
DATABASE_URL='postgresql://...' pnpm --filter @workspace/db exec node scripts/harden.mjs --verify
```

4. **Verify**:

```bash
DATABASE_URL='postgresql://...' node check-existing-users.mjs
```

### Reassigning notes between users

If notes are assigned to the wrong user ID, reassign them:

```sql
UPDATE notes SET user_id = 'user_YOUR_ID' WHERE user_id = 'user_OLD_ID';
```

Then merge resource guards:

```sql
UPDATE resource_guards 
SET request_count = request_count + old_count, 
    write_count = write_count + old_write_count
WHERE user_id = 'user_YOUR_ID';

DELETE FROM resource_guards WHERE user_id = 'user_OLD_ID';
```

### Vercel environment variables

After migration, ensure these are set in Vercel:

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Your Neon connection string |
| `AGENT_OWNER_USER_ID` | Your Clerk user ID (`user_YOUR_CLERK_USER_ID`) |
| `AGENT_API_KEY` | Strong random secret for agent/MCP auth |
| `APP_ORIGINS` | Your production origin (e.g., `https://presenter-notes-api-server.vercel.app`) |
| `CLERK_SECRET_KEY` | Clerk backend key |
| `CLERK_PUBLISHABLE_KEY` | Clerk frontend key |
| `VITE_CLERK_PUBLISHABLE_KEY` | Same as above (Vite frontend) |

### Troubleshooting

**"Notes still have NULL user_id"**
- The migration script will fail if any notes remain unowned. Check for notes created after the column was added but before backfill.

**"Resource guards table already exists"**
- The hardening migration is idempotent. Running it again is safe.

**"SSL connection rejected"**
- Neon requires `sslmode=require`. Include it in your `DATABASE_URL`.

---

## Release record

See [docs/releases/2026-10-31-hardening.md](releases/2026-10-31-hardening.md) for the production hardening release evidence and [docs/security-review.md](security-review.md) for security review coverage and limitations.
