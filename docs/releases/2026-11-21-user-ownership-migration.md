# User ownership migration — 2026-11-21

## Migration summary

All 25 notes were reassigned to a single owner (`user_3MOLLE1I97bY19gekkjE6eCzJyy`, lt22202@gmail.com).

**Before:**
- `user_3DAYspds9pMH9VYU5IWLx5yLGHx`: 24 notes
- `user_3MOLLE1I97bY19gekkjE6eCzJyy`: 1 note

**After:**
- `user_3MOLLE1I97bY19gekkjE6eCzJyy`: 25 notes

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
- Existing owners: 1 (`user_3MOLLE1I97bY19gekkjE6eCzJyy`: 25 notes)

## Vercel configuration

Ensure `AGENT_OWNER_USER_ID` is set to `user_3MOLLE1I97bY19gekkjE6eCzJyy` in Vercel environment variables.

## Notes

This migration did not modify note contents, only ownership. All 25 notes remain intact with their original titles, events, dates, tags, and markdown content.

See [MIGRATION.md](MIGRATION.md) for the general migration procedure.
