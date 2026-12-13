# Phase 1 migration rehearsal — 2026-12-13 (local, ephemeral Postgres)

Method: PGlite (WASM Postgres) in /tmp, Neon stubs (`auth.user_id()` from a
session setting, `authenticated`/`anonymous` roles), production-like seed
(2 users, 4 entries), then `migration-phase1.sql`. No production/Neon branch
touched. Neon-branch rehearsal still required before production approval.

Result: **18/18 assertions passed**
- 7 defaults + history seeded per user; entries preserved and backfilled
- Migration re-run is a no-op (idempotent)
- Old-client `habit_key`-only write resolves `habit_id` (compat trigger)
- Custom habit entry keeps `habit_key` null
- Composite FK blocks cross-user entry attachment (CB-02)
- Upsert on (user_id, habit_id, entry_date) idempotent (RC-02)
- Overlapping schedule-history period rejected (CB-01)
- 21st active habit rejected; paused habit allowed (max-20 trigger)
- RLS as `authenticated`: user B sees only own habits/entries, cannot write
  on A's habit or insert as A (RC-01)
- New profile seeds 7 defaults via trigger
- Destructive rollback refuses while custom history exists (CB-03)

Not covered locally: true concurrent max-20 race (single-connection engine;
advisory xact lock serializes per user — verify on Neon branch), Data API
schema-cache refresh, real JWT role path.
