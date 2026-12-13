# Phase 1 migration rehearsal evidence

This file is the sanitized, repo-local evidence package for Phase 1. It
contains no row-level user data, credentials, connection strings, or
wellness records. Production migration, merge, and deployment remain
separate approvals and are **not cleared** by this document.

## Current corrective SQL under review

- Local branch: `feature/phase1-custom-habits`
- Corrective SQL commits: `1d08c1d`, `04c460c`, CB-05/RC-34
  generation-enforcement round, plus the CB-05 recreated-habit edit
  regression / RC-34 profile insert-delete / RC-34A reset-ack /
  RC-34C reset-serialization round on local HEAD `1e854f0`
  (integrated locally; not pushed — remote remains 127dd3e)
- `neon/migration-phase1.sql` sha256:
  `5118075338b360574f32b5c17779646c26ebc1700497149ae8867670cb0ef749`
- `neon/rollback-phase1.sql` sha256:
  `a0f96783b312174d3a2d9d427a46774b002f4c5c7d0a856d3b5c16ded21d879e`
- Status: local PGlite evidence only. Production migration, merge,
  and deployment are **not cleared**; RC-19 final rehearsal on the
  integrated hash remains a separate gate (below).
- Ephemeral PGlite harness: `neon/rehearsal-pglite.mjs`
  (PGlite is installed only in a scratch directory; it is not a project
  dependency.)
- Latest local harness result: **65 pass, 0 fail**.
  Coverage includes migration apply + idempotent re-run, backfill,
  CB-04 edit/schedule-change, RC-28 closed-period immutability and
  direct-history-delete refusal, RC-23/RC-35 entry LWW, old-client
  `habit_key` compatibility, CB-05 deletion markers, stale-upsert and
  old-UUID rejection, explicit-only source-key re-creation, and
  rename/schedule-edit/pause/restore/retry of a re-created habit and
  of every reset-reseeded default via RPC **without** the re-creation
  flag, RC-27 deleted-default non-resurrection on re-run, RC-34
  generation-authoritative stale rejection (incl. future-stamped),
  profile insert/update/delete tamper refusal (incl. upsert tamper,
  delete+re-insert bypass, ledger/marker tamper, and delete guard
  holding after a simulated `schema.sql` re-grant), legitimate
  profile creation (ensure-profile, settings-first upsert, reset
  RPC), settings upsert/update, authoritative metadata restoration
  after admin profile removal, CB-06 expected user/generation
  session binding, RC-34A older-reset retry ack, RC-34C legacy
  `habit_key` write after reset and reset-serialization lock modes,
  cross-user RLS, and RC-29 rollback refusal/disposable-success
  paths (incl. guard/lock removal and legacy profile policy
  restoration).
- Reproduce: install `@electric-sql/pglite` in a scratch dir (not a
  project dependency), copy `neon/rehearsal-pglite.mjs` there, run
  `REPO=<repo> node rehearsal-pglite.mjs`; expect `65 pass, 0 fail`.

## Behavior fixed in this round

- **CB-05 recreated-habit edits:** the BEFORE INSERT deletion-marker
  trigger also fires for the proposed row of the RPC's
  `INSERT ... ON CONFLICT DO UPDATE`, so editing an explicitly
  re-created (or reset-reseeded) habit was rejected by its retained
  source-key marker. The trigger now distinguishes an existing valid
  identity (same `id` + `user_id` + `source_key` already in `habits`
  = update, allowed with no flag) from a new identity (still requires
  the explicit re-creation flag). Markers are retained; the deleted
  old UUID is rejected absolutely, before and after recreation/reset.
- **RC-34 profile insert/delete:** reset metadata is server-owned on
  every path. Client INSERT of a new profile must carry pristine
  metadata (generation 0, no `reset_at`/`last_reset_id`, settings
  generation 0) or is rejected; if `account_resets` already records
  resets for the user, authoritative metadata is restored from the
  latest reset (stale settings neutralized to defaults) instead of
  regressing. Client DELETE on `profiles` is closed three ways:
  DELETE grant revoked, delete-own policy dropped, and a delete guard
  trigger that refuses client roles even if `schema.sql` is re-run
  (re-run this migration after any `schema.sql` re-run). Grant audit:
  `profiles` = select/insert/update for `authenticated`;
  `habit_deletions` and `account_resets` = select-own only;
  `anonymous` = nothing. Legitimate creation is preserved:
  ensure-profile insert, settings-first upsert, settings
  upsert/update on an existing profile, and reset-RPC creation.
- **RC-34A reset ack:** retrying an older reset id is a no-op whose
  ack returns the historical result (`applied_reset_generation`,
  `applied_reset_at`) plus the current authoritative values
  (`current_reset_generation`, `current_reset_at`); top-level
  `reset_generation`/`reset_at` are the **current** values, so a
  client adopting them never regresses. Fresh resets return the same
  shape with applied = current. Authoritative generation is
  `max(profile, latest account_resets)` and a recreated profile row
  is reconciled up to it before answering.
- **RC-34C concurrent reset vs writes:** statement-level triggers
  take the per-user advisory lock (`habits-max:<user>`, the key the
  reset RPC already holds exclusively) before any row lock: habits
  insert/update/delete exclusive; entry insert/update and profile
  update shared; profile insert shared only when the profile exists
  (first creation is serialized by the PK/row lock and cannot
  deadlock the seed trigger). A writer therefore either commits
  before the reset (its rows are deleted/superseded) or waits and is
  then generation-checked against the new generation. **PGlite
  limit:** a single PGlite instance is one session, so genuine
  multi-connection contention cannot be exercised locally; the
  harness verifies lock modes held during entry write (shared) and
  reset (exclusive) plus sequential interleavings
  (write-then-reset, reset-then-stale-write). Genuine concurrent
  reset-vs-entry/settings/habit sessions must be exercised in the
  RC-19 Neon rehearsal.
- **Legacy client after reset:** a `habit_key` entry write with no
  `reset_generation` defaults to 0 and is rejected with
  `account_reset` after any reset, even with a fresh timestamp — it
  cannot be distinguished from a pre-reset replay. The same write
  declaring the current generation resolves `habit_id` and succeeds.
  Pre-reset (generation 0, no reset yet) old-client writes are
  unaffected.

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
   migration hash that would go to production, including genuine
   multi-connection concurrent reset-vs-entry/settings/habit writes
   (RC-34C), which single-session PGlite cannot exercise.
2. RC-10: age-appropriate privacy / COPPA / health-data review.
3. Independent source review of the corrected branch.
4. Manual E2E: guest import choice, account switching, stale-device
   deletion, overflow retry, signed-in reset, offline sync status,
   second-device sync, visual/accessibility/mobile pass.
5. Separate explicit approvals for production migration and for
   push/merge/deploy. App rollback (retain additive schema) is the
   production recovery path; destructive rollback is disposable-only.
