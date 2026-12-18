# Database standardization — 2026-11-21

## Summary

All 26 notes were standardized for consistent titles, dates, and tags.

## Changes

1. **Titles:** Cleaned and standardized (removed formatting artifacts, concise descriptive names)
2. **Dates:** All `event_date` fields populated (extracted from original titles/filenames)
3. **Tags:** Standardized taxonomy applied:
   - `work/*` — event type (panel, interview, podcast, keynote, demo, speech, talk, q&a)
   - `ai/*` — topics (sea-lion, safety, industry, development, governance, singapore, asean, ag)
   - `loc/*` — locations (singapore, new-york, london, bangkok, manila, barcelona, kenya, kuala-lumpur, taiwan, bellagio)
   - `year/*` — year
4. **Event types:** Standardized (Panel, Interview, Talk, Podcast, Keynote, Demo, Speech, Q&A)

## Organization

Notes are now queryable by `event_date DESC` for chronological display (newest first):

| Month | Count |
|-------|-------|
| December 2026 | 1 |
| November 2026 | 1 |
| October 2026 | 8 |
| September 2026 | 8 |
| July 2026 | 1 |
| June 2026 | 2 |
| May 2026 | 4 |
| April 2026 | 1 |

## Notes

This standardization did not modify markdown content, only metadata (title, event_date, tags, event type). All original speaking notes remain intact.

See [MIGRATION.md](MIGRATION.md) for the general migration procedure.
