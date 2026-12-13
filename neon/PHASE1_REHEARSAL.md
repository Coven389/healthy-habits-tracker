# Phase 1 migration rehearsal evidence

This file is the sanitized, repo-local evidence package for Phase 1. It
contains no row-level user data, credentials, connection strings, or
wellness records. Production migration, merge, and deployment remain
separate approvals and are **not cleared** by this document.

## Current corrective SQL under review

- Local branch: `feature/phase1-custom-habits`
- Corrective SQL commits: `1d08c1d`, `04c460c`, plus CB-05/RC-34
  generation-enforcement round on local HEAD after `5b94c25`
  (remote review head `321549f` predates this round; not pushed)
- `neon/migration-phase1.sql` sha256:
  `6d51686efc5c4ce9fa04295749ec2c26cbbc886b215c33c378b2a6876564122f`
- `neon/rollback-phase1.sql` sha256:
  `bb5f63f4fcb2be1834f663463f947f087ed60763037e7536dde66c3b4ca6d248`
- Ephemeral PGlite harness: `neon/rehearsal-pglite.mjs`
  (PGlite is installed only in a scratch directory; it is not a project
  dependency.)
- Latest local harness result for the hashes above: **36 pass, 0 fail** (unit tests 34/34).
  Coverage includes migration apply + idempotent re-run, backfill,
  CB-04 edit/schedule-change, RC-28 closed-period immutability and
  direct-history-delete refusal, RC-23 stale-entry rejection,
  old-client `habit_key` compatibility, CB-05 deletion markers and
  stale-upsert rejection, explicit-only source-key re-creation,
  RC-27 deleted-default non-resurrection on re-run, cross-user RLS,
  RC-29 rollback refusal/disposable-success paths, CB-05 marker
  retention + old-UUID rejection after recreation and after reset,
  RC-34 generation-authoritative stale rejection (incl. future-stamped),
  reset-metadata tamper refusal, CB-06 expected user/generation
  session binding, and older-reset retry no-op after a newer reset.
- Reproduce: install `@electric-sql/pglite` in a scratch dir (not a
  project dependency), copy `neon/rehearsal-pglite.mjs` there, run
  `REPO=<repo> node rehearsal-pglite.mjs`; expect `36 pass, 0 fail`.

## Real-Neon rehearsal already completed (2026-12-13)

The earlier migration version was rehearsed on a short-lived Neon
branch before the CB-04..06 / RC-23..32 corrective round. That evidence
remains valid for the architecture and for the defects it found, but it
does **not** substitute for a final rehearsal of the current hashes
above (RC-19).

- Project: `ancient-shape-99718824` (dedicated Healthy Habits project)
- Production branch `br-floral-cake-aqbv0mu7` was never targeted.
- Rehearsal branch `rehearsal-phase1-20261213`
  (`br-polished-hill-aq9cik1n`) was created 18:22 UTC and deleted
  18:27 UTC; the branch list afterwards confirmed only production
  remained.
- Migration sha256 at rehearsal time began `3c892ce5…` and ended
  `…f703`; rollback began `955d82ff…` and ended `…7d1f1b`. Those are
  superseded by the current hashes above.
- Main script: 41/43 checks passed; the two failures were one RPC
  defect, fixed and re-tested 3/3. Migration re-apply after fixes
  succeeded.
- Reconciliation: profile/entry aggregate counts unchanged, zero
  unresolved `habit_id`, seven defaults + seven history periods seeded
  for the existing user.
- Real JWT/Data API path tested; unauthenticated, invalid, and
  expired/tampered JWTs were rejected.
- Two-account RLS isolation passed, including cross-user read/update/
  delete/insert/transfer and composite-FK attachment attempts.
- Genuine concurrent sessions at 19 active habits: create, restore,
  unpause, and import each produced exactly one success, ending at 20.
  Concurrent schedule-history writes produced zero overlaps.
- Old-client `habit_key` writes resolved `habit_id`; a custom habit
  survived old-client sync writes.
- Destructive rollback was refused with custom history present; the
  app-rollback write path on the expanded schema worked.
- Three defects found and fixed in `debbb07`: RPC JWT-claim user check
  (schema `auth` USAGE), RPC history defaults, and idempotent seeding
  at max-20.

## RC-21 — rehearsal data handling

- Schema-only Neon branching was blocked (HTTP 412) by the legacy
  `anonymous` web-access role, so the completed rehearsal used a
  short-lived production-data fork only after explicit authorization
  for that specific branch and immediate deletion afterwards.
- The rehearsal branch was treated as production-sensitive: it was
  never connected to the public app, never used for staging, and was
  deleted in the same session with post-deletion verification that
  only the production branch remained.
- Reporting used aggregate counts only. No row-level production data,
  habit names, entry contents, email addresses, tokens, or connection
  strings were printed, logged, committed, or included in reports.
- Auth tests used synthetic `example.com` accounts created inside the
  rehearsal branch only; they disappeared with the branch.
- Future rehearsals must prefer synthetic data. Any new
  production-data fork requires fresh, explicit authorization naming
  the branch purpose and deletion step; it must be short-lived,
  access-restricted, aggregate-only in reporting, and deleted with
  verification immediately after use. A permanent production clone
  must not be kept as staging.
- The final RC-19 rehearsal of the current migration hash still
  requires separate authorization. Do not create a Neon branch from
  this document alone.

## Remaining gates

1. RC-19: complete final-version regression rehearsal in a fresh,
   separately authorized isolated Neon environment, tied to the exact
   migration hash that would go to production.
2. RC-10: age-appropriate privacy / COPPA / health-data review.
3. Independent source review of the corrected branch.
4. Manual E2E: guest import choice, account switching, stale-device
   deletion, overflow retry, signed-in reset, offline sync status,
   second-device sync, visual/accessibility/mobile pass.
5. Separate explicit approvals for production migration and for
   push/merge/deploy. App rollback (retain additive schema) is the
   production recovery path; destructive rollback is disposable-only.
