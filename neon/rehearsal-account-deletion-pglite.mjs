/**
 * Synthetic PGlite rehearsal for the FUTURE admin-managed account
 * deletion migration. Local only; no Neon/production data.
 * Run like rehearsal-pglite.mjs (PGlite in a scratch dir, REPO set).
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

let PGlite;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
} catch {
  console.error("Install @electric-sql/pglite in a scratch dir first.");
  process.exit(2);
}
const repo = process.env.REPO ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const sql = (f) => readFileSync(join(repo, "neon", f), "utf8");

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name} ${extra}`); }
};

const db = new PGlite();
await db.exec(`
  create role authenticated; create role anonymous;
  create schema auth;
  create function auth.user_id() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb->>'sub' $$;
`);
await db.exec(sql("schema.sql"));
await db.exec(`
  insert into profiles(user_id, display_name) values ('user-a','A'),('user-b','B');
  insert into habit_entries(user_id, habit_key, entry_date, completed)
    values ('user-a','water','2026-12-01',true),('user-b','water','2026-12-01',true);
`);
await db.exec(sql("migration-phase1.sql"));
await db.exec(sql("migration-account-deletion.sql"));
const q = async (text, params) => (await db.query(text, params)).rows;

// Give A a reset ledger row + a deletion marker, like a real account.
await db.exec(`set role authenticated;
  select set_config('request.jwt.claims','{"sub":"user-a"}',false);`);
await q(`select reset_account_history('delete-test-reset1','user-a',0)`);
const learn = (await q(`select id from habits where source_key='learn'`))[0];
await q(`delete from habits where id=$1`, [learn.id]);
await db.exec(`reset role;`);
check("seeded A markers+ledger",
  (await q(`select count(*)::int c from habit_deletions where user_id='user-a'`))[0].c >= 1 &&
  (await q(`select count(*)::int c from account_resets where user_id='user-a'`))[0].c === 1);

// Client roles must not execute the admin function.
await db.exec(`set role authenticated;
  select set_config('request.jwt.claims','{"sub":"user-a"}',false);`);
let denied = false;
try { await q(`select delete_account_data_admin('user-a','DELETE:user-a')`); }
catch (e) { denied = /permission denied/i.test(e.message); }
check("authenticated cannot execute admin deletion", denied);
await db.exec(`reset role;`);

// Wrong confirmation is refused and deletes nothing.
let refused = false;
try { await q(`select delete_account_data_admin('user-a','yes')`); }
catch (e) { refused = /confirmation mismatch/.test(e.message); }
check("wrong confirmation refused", refused &&
  (await q(`select count(*)::int c from profiles where user_id='user-a'`))[0].c === 1);

// Correct admin deletion erases every public table for A only.
const result = (await q(
  `select delete_account_data_admin('user-a','DELETE:user-a') as r`))[0].r;
check("admin deletion reports counts", result.profiles_deleted === 1 &&
  result.habits_deleted > 0 && result.deletion_markers_deleted >= 1 &&
  result.account_resets_deleted === 1 && result.auth_identity_deleted === false,
  JSON.stringify(result));
for (const table of ["profiles", "habits", "habit_entries",
  "habit_schedule_history", "habit_deletions", "account_resets"]) {
  check(`zero ${table} rows for deleted user`,
    (await q(`select count(*)::int c from ${table} where user_id='user-a'`))[0].c === 0);
}
check("other user untouched",
  (await q(`select count(*)::int c from profiles where user_id='user-b'`))[0].c === 1 &&
  (await q(`select count(*)::int c from habits where user_id='user-b'`))[0].c === 7);

// Idempotent: a second call is a zero-count no-op, not an error.
const again = (await q(
  `select delete_account_data_admin('user-a','DELETE:user-a') as r`))[0].r;
check("second deletion call is zero-count no-op",
  again.profiles_deleted === 0 && again.habits_deleted === 0);

await db.close();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
