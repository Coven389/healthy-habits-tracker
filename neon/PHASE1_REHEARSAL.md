# Phase 1 migration rehearsal evidence

This file is the sanitized, repo-local evidence package for Phase 1. It
contains no row-level user data, credentials, connection strings, or
wellness records. Production migration, merge, and deployment remain
separate approvals and are **not cleared** by this document.

## Current corrective SQL under review

- Local branch: `feature/phase1-custom-habits`
- Corrective SQL commits: `1d08c1d`, `04c460c` (on top of rehearsal-fix
  commit `debbb07`)
- `neon/migration-phase1.sql` sha256:
  `6948f8c3988b8e38b9f4b970fd8281362a1548b46c86f7f4b463c2200a26bf91`
- `neon/rollback-phase1.sql` sha256:
  `eafac560e71ad74bb08f3c581df3264ffad36f07c5e2e5bc63b3f2a5a3dd955d`
- Ephemeral PGlite harness: `neon/rehearsal-pglite.mjs`
  (PGlite is installed only in a scratch directory; it is not a project
  dependency.)
- Latest local harness result for the hashes above: **19 pass, 0 fail**.
  Coverage includes migration apply + idempotent re-run, backfill,
  CB-04 edit/schedule-change, RC-28 closed-period immutability and
  direct-history-delete refusal, RC-23 stale-entry rejection,
  old-client `habit_key` compatibility, CB-05 deletion markers and
  stale-upsert rejection, explicit-only source-key re-creation,
  RC-27 deleted-default non-resurrection on re-run, cross-user RLS,
  and RC-29 rollback refusal/disposable-success paths.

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
