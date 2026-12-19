# Account deletion runbook (admin-managed)

Status: **prepared, not enabled in production.** The future SQL is
`migration-account-deletion.sql`, deliberately separate from the
rehearsed Phase 1 migration (hash unchanged). Applying it, and any
production deletion, needs Niyi + adult-admin authorization and a
verified target. Synthetic PGlite rehearsal:
`rehearsal-account-deletion-pglite.mjs` (12/12, 2026-12-18).

## Why admin-managed

`habit_deletions` / `account_resets` are select-only for clients and
profile DELETE is revoked (RC-34), so the browser cannot erase an
account. Never expose owner/service credentials to the client, and
never grant `delete_account_data_admin` to `authenticated` or
`anonymous` (the rehearsal proves client execution is denied).

## Request intake

1. Requests arrive via the privacy contact in `/privacy`
   (**placeholder until the adult admin completes it — release
   blocker**) or, for a parent/guardian, the same contact.
2. Verify the requester controls the account email (reply from that
   address or a signed-in session). For a parental request about a
   child, follow the adult-admin/legal-approved verification in the
   RC-10 review; collect the minimum proof and delete proof copies
   promptly. Do not ask for passwords or ID images by default.
3. Offer an export first (Dashboard JSON/CSV). Confirm they want
   full account erasure, not history reset (reset keeps the account).
4. Record date, requester type (self/parent), and completion in the
   admin log — no habit content in the log.

## Execution (adult admin, verified production target)

1. Confirm project/branch/database identity in the Neon console
   before any write. Stop if anything differs from expectation.
2. Delete or disable the **Neon Auth identity first** (user,
   sessions, provider links) so the person cannot sign in again and
   recreate a profile mid-procedure. If Neon Auth deletion is not
   enabled/available, stop and escalate — deleting app data alone
   is not account deletion.
3. Run the app-data cascade in one statement:
   `select delete_account_data_admin('<user_id>', 'DELETE:<user_id>');`
   It deletes habit entries, habits (+ schedule history by cascade),
   deletion markers, reset ledger, and profile, and returns counts.
4. Verify zero rows for that `user_id` in `profiles`, `habits`,
   `habit_entries`, `habit_schedule_history`, `habit_deletions`,
   `account_resets`, and confirm the auth user is gone.
5. Tell the requester to clear site data on their devices (local
   guest/account caches, saved/read articles, sync queues) — server
   deletion cannot reach browser storage.
6. Confirm completion to the requester, including the backup note
   below. Target turnaround: set by adult admin/legal (suggest
   30 days maximum; sooner for a child-data request).

## Backups and retention

Deleted rows may persist in Neon point-in-time restore / branch
snapshots until they expire (free-plan restore window was 6 hours
at last check; any pre-migration snapshot branch must have its own
deletion date). Do not restore a snapshot containing a deleted
account without re-running this procedure. The exact backup-expiry
window must be confirmed by the adult admin and stated in the final
privacy policy — currently a placeholder.

## Under-13 discovery

If the operator learns an account holder is under 13: pause further
collection, notify the adult admin immediately, and follow the
RC-10 actual-knowledge procedure (parental consent or deletion via
this runbook). Guest mode remains available without an account.
