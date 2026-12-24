# User ownership migration — 2026-11-21

## Migration summary

All 25 notes were reassigned to a single owner. Live Clerk user ids and account emails are omitted from this public record.

**Before:**
- previous owner A: 24 notes
- previous owner B: 1 note

**After:**
- configured owner: 25 notes

## Changes

1. Reassigned 24 notes from the old user ID to the target user ID
2. Merged resource guards (request/write budgets) from the old user into the target user
3. Deleted the old user's resource guards row

## Verification

```bash
node check-existing-users.mjs
```

Reported:
- Total notes: 25
- Notes with NULL user_id: 0
- Existing owners: 1 (25 notes)

## Vercel configuration

Ensure `AGENT_OWNER_USER_ID` is set to the intended Clerk user id in Vercel environment variables.

## Notes

This migration did not modify note contents, only ownership. All 25 notes remain intact with their original titles, events, dates, tags, and markdown content.

See [MIGRATION.md](MIGRATION.md) for the general migration procedure.
