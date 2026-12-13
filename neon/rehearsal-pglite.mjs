/**
 * Ephemeral-Postgres (PGlite) rehearsal for the Phase 1 migration.
 * Local only: no Neon, no production data, no spend. PGlite is NOT a
 * project dependency; install it in a scratch dir and run from there:
 *   mkdir /tmp/pglite && cd /tmp/pglite && npm init -y
 *   npm i @electric-sql/pglite
 *   cp <repo>/neon/rehearsal-pglite.mjs . && REPO=<repo> node rehearsal-pglite.mjs
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

let PGlite;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
} catch {
  console.error("Install @electric-sql/pglite in a scratch dir first (see header).");
  process.exit(2);
}
const repo = process.env.REPO ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const sql = (f) => readFileSync(join(repo, "neon", f), "utf8");

let pass = 0, fail = 0;
function check(name, ok, extra = "") {
  if (ok) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name} ${extra}`); }
}
async function expectFail(db, name, fn, match) {
  try { await fn(); check(name, false, "(succeeded, expected failure)"); }
  catch (e) { check(name, !match || String(e.message).includes(match), e.message); }
}

async function freshDb() {
  const db = new PGlite();
  await db.exec(`
    create role authenticated; create role anonymous;
    create schema auth;
    create function auth.user_id() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb->>'sub' $$;
  `);
  await db.exec(sql("schema.sql"));
  return db;
}
const q = (db) => async (text, params) => (await db.query(text, params)).rows;
async function asUser(db, user) {
  await db.exec(`set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${user}"}', false);`);
}
const dateStr = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

const db = await freshDb();
const query = q(db);
await db.exec(`
  insert into profiles(user_id, display_name, created_at)
    values ('user-a','A','2026-11-01'),('user-b','B','2026-11-01');
  insert into habit_entries(user_id, habit_key, entry_date, completed, created_at)
    values ('user-a','water','2026-11-02',true,'2026-11-02');
`);
await db.exec(sql("migration-phase1.sql"));
check("migration applies", (await query(`select count(*)::int c from habits`))[0].c === 14);
await db.exec(sql("migration-phase1.sql"));
check("migration idempotent re-run", (await query(`select count(*)::int c from habits`))[0].c === 14);
check("backfill resolved", (await query(
  `select count(*)::int c from habit_entries where habit_id is null`))[0].c === 0);

await asUser(db, "user-a");
const water = (await query(`select * from habits where source_key='water'`))[0];
const hist = await query(`select * from habit_schedule_history where habit_id=$1`, [water.id]);
const habitJson = (over = {}) => JSON.stringify({
  ...water, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7,
  updated_at: new Date(Date.now() + 60000).toISOString(), ...over,
});
const histJson = (rows) => JSON.stringify(rows.map((h) => ({
  user_id: h.user_id, habit_id: h.habit_id,
  effective_from: dateStr(h.effective_from),
  effective_until: h.effective_until ? dateStr(h.effective_until) : null,
  schedule_days: h.schedule_days, target_per_week: h.target_per_week, state: h.state,
})));

// CB-04: edit without schedule change, then change schedule.
await query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,'user-a',0)`,
  [habitJson({ name: "Drink more water" }), histJson(hist)]);
check("CB-04 edit same schedule succeeds",
  (await query(`select name from habits where id=$1`, [water.id]))[0].name === "Drink more water");
const today = dateStr(new Date());
const closed = { ...hist[0], effective_until: today };
const open = { ...hist[0], effective_from: today, effective_until: null,
  schedule_days: [1,3,5], target_per_week: 3 };
if (dateStr(hist[0].effective_from) < today) {
  await query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,'user-a',0)`,
    [habitJson({ schedule_days: [1,3,5], target_per_week: 3,
      updated_at: new Date(Date.now() + 120000).toISOString() }),
     histJson([closed, open])]);
  check("CB-04 schedule change succeeds",
    (await query(`select count(*)::int c from habit_schedule_history where habit_id=$1`,
      [water.id]))[0].c === 2);
  // RC-28: closed period immutable + direct delete refused.
  await expectFail(db, "RC-28 closed period immutable", () =>
    query(`update habit_schedule_history set target_per_week=1
           where habit_id=$1 and effective_until is not null`, [water.id]),
    "immutable");
  await expectFail(db, "RC-28 direct history delete refused", () =>
    query(`delete from habit_schedule_history where habit_id=$1`, [water.id]));
}

// RC-23: entry LWW — newer uncheck beats older check replay.
await query(`insert into habit_entries(user_id,habit_id,habit_key,entry_date,completed,updated_at)
  values ('user-a',$1,'water','2026-12-10',false,'2026-12-10T20:00:00Z')
  on conflict (user_id,habit_id,entry_date) do update
    set completed=excluded.completed, updated_at=excluded.updated_at`, [water.id]);
await query(`insert into habit_entries(user_id,habit_id,habit_key,entry_date,completed,updated_at)
  values ('user-a',$1,'water','2026-12-10',true,'2026-12-10T08:00:00Z')
  on conflict (user_id,habit_id,entry_date) do update
    set completed=excluded.completed, updated_at=excluded.updated_at`, [water.id]);
check("RC-23 stale true does not overwrite newer false",
  (await query(`select completed from habit_entries where entry_date='2026-12-10'`))[0].completed === false);

// Old-client compat write.
await query(`insert into habit_entries(user_id,habit_key,entry_date,completed)
  values ('user-a','sleep','2026-12-10',true)`);
check("old-client habit_key write resolves habit_id",
  (await query(`select habit_id is not null ok from habit_entries where habit_key='sleep'`))[0].ok);

// CB-05: delete, stale upsert rejected, explicit recreate (new UUID) allowed.
const sleep = (await query(`select * from habits where source_key='sleep'`))[0];
const sleepHist = await query(`select * from habit_schedule_history where habit_id=$1`, [sleep.id]);
await query(`delete from habits where id=$1`, [sleep.id]);
check("CB-05 deletion marker recorded",
  (await query(`select count(*)::int c from habit_deletions where habit_id=$1`, [sleep.id]))[0].c === 1);
await expectFail(db, "CB-05 stale upsert rejected", () =>
  query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,'user-a',0)`,
    [JSON.stringify({ ...sleep, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7,
       updated_at: new Date(Date.now() + 180000).toISOString() }),
     histJson(sleepHist)]), "habit_deleted");
const newId = crypto.randomUUID();
await expectFail(db, "CB-05 source recreate without explicit flag rejected", () =>
  query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,'user-a',0)`,
    [JSON.stringify({ ...sleep, id: newId, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7 }),
     JSON.stringify([{ user_id: "user-a", habit_id: newId, effective_from: today,
       effective_until: null, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7, state: "active" }])]),
  "habit_deleted");
await query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,true,false,'user-a',0)`,
  [JSON.stringify({ ...sleep, id: newId, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7,
     created_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
   JSON.stringify([{ user_id: "user-a", habit_id: newId, effective_from: today,
     effective_until: null, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7, state: "active" }])]);
check("CB-05 explicit recreate with flag + new UUID allowed",
  (await query(`select count(*)::int c from habits where id=$1`, [newId]))[0].c === 1);
check("CB-05 old UUID marker retained after recreation",
  (await query(`select count(*)::int c from habit_deletions where habit_id=$1`, [sleep.id]))[0].c === 1);

// CB-05 regression: editing the explicitly re-created habit via the
// RPC (INSERT ... ON CONFLICT DO UPDATE) must NOT be rejected by the
// retained source-key marker, and must NOT need the re-creation flag.
const fetchHabit = async (id) =>
  (await query(`select * from habits where id=$1`, [id]))[0];
const fetchHist = async (id) =>
  query(`select * from habit_schedule_history where habit_id=$1 order by effective_from`, [id]);
let editStamp = Date.now() + 300000;
async function rpcEdit(id, over, histOver, gen = 0) {
  const row = await fetchHabit(id);
  const rows = (await fetchHist(id)).map((h) =>
    h.effective_until ? h : { ...h, ...histOver });
  editStamp += 60000;
  return query(
    `select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,$3,$4) as id`,
    [JSON.stringify({ ...row, updated_at: new Date(editStamp).toISOString(), ...over }),
     histJson(rows), row.user_id, gen]);
}
await rpcEdit(newId, { name: "Sleep well" }, {});
check("CB-05 rename recreated habit via RPC without flag",
  (await fetchHabit(newId)).name === "Sleep well");
await rpcEdit(newId, { schedule_days: [1,3,5], target_per_week: 3 },
  { schedule_days: [1,3,5], target_per_week: 3 });
check("CB-05 schedule edit recreated habit via RPC without flag",
  (await fetchHabit(newId)).target_per_week === 3 &&
  (await fetchHist(newId)).length === 1);
await rpcEdit(newId, {}, { state: "paused" });
check("CB-05 pause recreated habit via RPC without flag",
  (await fetchHabit(newId)).paused_at !== null);
await rpcEdit(newId, {}, { state: "active" });
check("CB-05 restore recreated habit via RPC without flag",
  (await fetchHabit(newId)).paused_at === null);
await rpcEdit(newId, { name: "Sleep well" }, {});
check("CB-05 retry ordinary update of recreated habit, no flag, marker retained",
  (await fetchHabit(newId)).name === "Sleep well" &&
  (await query(`select count(*)::int c from habit_deletions
                where user_id='user-a' and source_key='sleep'`))[0].c >= 1);
await expectFail(db, "CB-05 outdated write to old UUID after recreation rejected", () =>
  query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,true,false,'user-a',0)`,
    [JSON.stringify({ ...sleep, schedule_days: [0,1,2,3,4,5,6], target_per_week: 7,
       updated_at: new Date(Date.now() + 240000).toISOString() }),
     histJson(sleepHist)]), "habit_deleted");

// RC-27: deleted default not resurrected by migration re-run / seeding.
const learn = (await query(`select * from habits where source_key='learn'`))[0];
await query(`delete from habits where id=$1`, [learn.id]);
await db.exec(`reset role;`);
await db.exec(sql("migration-phase1.sql"));
await asUser(db, "user-a");
check("RC-27 migration re-run does not resurrect deleted default",
  (await query(`select count(*)::int c from habits where source_key='learn'`))[0].c === 0);

// RC-35: entry tie resolves to false; far-future stamp clamped.
await asUser(db, "user-a");
const waterNow = (await query(`select * from habits where source_key='water'`))[0];
await query(`insert into habit_entries(user_id,habit_id,habit_key,entry_date,completed,updated_at)
  values ('user-a',$1,'water','2026-12-11',true,'2999-01-01T00:00:00Z')
  on conflict (user_id,habit_id,entry_date) do update
    set completed=excluded.completed, updated_at=excluded.updated_at`, [waterNow.id]);
const clamped = (await query(
  `select updated_at from habit_entries where entry_date='2026-12-11'`))[0];
check("RC-35 far-future entry stamp clamped to server time",
  new Date(clamped.updated_at).getTime() < Date.now() + 60_000);
await query(`insert into habit_entries(user_id,habit_id,habit_key,entry_date,completed,updated_at)
  values ('user-a',$1,'water','2026-12-11',false,$2)
  on conflict (user_id,habit_id,entry_date) do update
    set completed=excluded.completed, updated_at=excluded.updated_at`,
  [waterNow.id, new Date(clamped.updated_at).toISOString()]);
await query(`insert into habit_entries(user_id,habit_id,habit_key,entry_date,completed,updated_at)
  values ('user-a',$1,'water','2026-12-11',true,$2)
  on conflict (user_id,habit_id,entry_date) do update
    set completed=excluded.completed, updated_at=excluded.updated_at`,
  [waterNow.id, new Date(clamped.updated_at).toISOString()]);
check("RC-35 identical-stamp tie resolves to false, retry is no-op",
  (await query(`select completed from habit_entries where entry_date='2026-12-11'`))[0].completed === false);

// RC-34: account reset generation + stale-upload guards + idempotency.
const preResetHabit = waterNow;
const reset1 = (await query(
  `select reset_account_history('reset-test-0001','user-a',0) as r`))[0].r;
check("RC-34 reset bumps generation and reseeds defaults",
  reset1.reset_generation === 1 &&
  (await query(`select count(*)::int c from habits`))[0].c === 7 &&
  (await query(`select count(*)::int c from habit_entries`))[0].c === 0);
await expectFail(db, "RC-34 pre-reset stale habit upsert rejected", () =>
  query(`select upsert_habit_with_history($1::jsonb,$2::jsonb,false,false,'user-a',0)`,
    [JSON.stringify({ ...preResetHabit, schedule_days: [0,1,2,3,4,5,6],
       target_per_week: 7, updated_at: "2026-12-01T00:00:00.000Z" }),
     JSON.stringify([{ user_id: "user-a", habit_id: preResetHabit.id,
       effective_from: "2026-11-01", effective_until: null,
       schedule_days: [0,1,2,3,4,5,6], target_per_week: 7, state: "active" }])]),
  "account_reset");
await expectFail(db, "RC-34 pre-reset stale entry rejected", () =>
  query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at)
         values ('user-a','water','2026-12-01',true,'2026-12-01T00:00:00Z')`),
  "account_reset");
await query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
  values ('user-a','water',$1,true,now(),1)`, [today]);
check("RC-34 post-reset entry accepted",
  (await query(`select count(*)::int c from habit_entries`))[0].c === 1);
const resetRetry = (await query(
  `select reset_account_history('reset-test-0001','user-a',0) as r`))[0].r;
check("RC-34 reset retry idempotent, post-reset data preserved",
  resetRetry.already_applied === true && resetRetry.reset_generation === 1 &&
  resetRetry.applied_reset_generation === 1 &&
  resetRetry.current_reset_generation === 1 &&
  (await query(`select count(*)::int c from habit_entries`))[0].c === 1);
await expectFail(db, "RC-34 stale settings write rejected", () =>
  query(`update profiles set week_start=0, updated_at='2026-12-01T00:00:00Z'
         where user_id='user-a'`), "account_reset");
// Generation, not timestamps: future-stamped pre-reset entry still rejected.
await expectFail(db, "RC-34 future-stamped gen-0 entry rejected post-reset", () =>
  query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
         values ('user-a','water','2026-12-02',true,now()+interval '1 day',0)`),
  "account_reset");
await expectFail(db, "RC-34 reset metadata tamper rejected", () =>
  query(`update profiles set reset_generation=99 where user_id='user-a'`),
  "server-owned");
await expectFail(db, "CB-06 reset wrong expected user rejected", () =>
  query(`select reset_account_history('reset-test-0002','user-b',1)`),
  "session mismatch");
await expectFail(db, "CB-06 reset wrong expected generation rejected", () =>
  query(`select reset_account_history('reset-test-0002','user-a',0)`),
  "generation mismatch");
check("CB-05 deletion markers retained through reset",
  (await query(`select count(*)::int c from habit_deletions where habit_id=$1`, [sleep.id]))[0].c === 1);
const reset2 = (await query(
  `select reset_account_history('reset-test-0002','user-a',1) as r`))[0].r;
check("RC-34 second reset applies at generation 2", reset2.reset_generation === 2);
await query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
  values ('user-a','water',$1,true,now(),2)`, [today]);
const oldRetry = (await query(
  `select reset_account_history('reset-test-0001','user-a',0) as r`))[0].r;
// RC-34A: older-reset retry is a no-op whose ack carries the
// historical applied result AND the current authoritative
// generation/reset_at; top-level fields are current, never regressed.
check("RC-34A retrying older reset returns historical + current, no regression",
  oldRetry.already_applied === true &&
  oldRetry.applied_reset_generation === 1 &&
  new Date(oldRetry.applied_reset_at).getTime() ===
    new Date(reset1.reset_at).getTime() &&
  oldRetry.current_reset_generation === 2 &&
  new Date(oldRetry.current_reset_at).getTime() ===
    new Date(reset2.reset_at).getTime() &&
  oldRetry.reset_generation === 2 &&
  (await query(`select reset_generation from profiles where user_id='user-a'`))[0]
    .reset_generation === 2 &&
  (await query(`select count(*)::int c from habit_entries`))[0].c === 1);

// CB-05: every reset-reseeded default (new UUIDs, retained markers for
// previously deleted source keys) is editable via RPC with no flag.
const reseeded = await query(`select * from habits order by source_key`);
for (const h of reseeded) {
  await rpcEdit(h.id, { name: `${h.name} (gen2)` }, {}, 2);
}
check("CB-05 edit each reset-reseeded default via RPC without flag",
  reseeded.length === 7 &&
  (await query(`select count(*)::int c from habits where name like '%(gen2)'`))[0].c === 7);

// RC-34C legacy client after reset: a habit_key write with no
// generation (defaults to 0) is indistinguishable from a pre-reset
// replay and is rejected even with a fresh timestamp; the same write
// declaring the current generation resolves habit_id and succeeds.
await expectFail(db, "RC-34C legacy habit_key write after reset rejected", () =>
  query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at)
         values ('user-a','kindness',$1,true,now())`, [today]),
  "account_reset");
await query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
  values ('user-a','kindness',$1,true,now(),2)`, [today]);
check("RC-34C habit_key write with current generation resolves habit_id",
  (await query(`select habit_id is not null ok from habit_entries
                where habit_key='kindness'`))[0].ok);

// RC-34C lock evidence (single-session PGlite cannot run genuine
// multi-connection concurrency; see PHASE1_REHEARSAL.md). Verify the
// serialization locks are actually taken: entry write holds the
// per-user advisory lock SHARED, reset holds it EXCLUSIVE, both to
// transaction end. Sequential interleavings are covered above
// (write-then-reset deleted, reset-then-stale-write rejected).
await query(`begin`);
await query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
  values ('user-a','move',$1,true,now(),2)`, [today]);
const entryLocks = await query(
  `select mode from pg_locks where locktype='advisory'
     and pid = pg_backend_pid() and granted`);
await query(`rollback`);
check("RC-34C entry write holds shared reset-serialization lock",
  entryLocks.some((l) => l.mode === "ShareLock"));
await query(`begin`);
await query(`select reset_account_history('reset-test-0003','user-a',2)`);
const resetLocks = await query(
  `select mode from pg_locks where locktype='advisory'
     and pid = pg_backend_pid() and granted`);
await query(`rollback`);
check("RC-34C reset holds exclusive lock; rollback leaves generation 2",
  resetLocks.some((l) => l.mode === "ExclusiveLock") &&
  (await query(`select reset_generation from profiles where user_id='user-a'`))[0]
    .reset_generation === 2);

// RC-34 profile insert/delete bypass + legitimate creation paths.
await asUser(db, "user-c");
await query(`insert into profiles(user_id, display_name) values ('user-c','C')`);
check("RC-34 legitimate profile creation seeds defaults at generation 0",
  (await query(`select reset_generation from profiles where user_id='user-c'`))[0]
    .reset_generation === 0 &&
  (await query(`select count(*)::int c from habits where user_id='user-c'`))[0].c === 7);
await query(`insert into profiles(user_id, week_start, daily_goal, timezone,
               updated_at, settings_reset_generation)
             values ('user-c', 0, 3, 'America/New_York', now(), 0)
             on conflict (user_id) do update set
               week_start = excluded.week_start,
               daily_goal = excluded.daily_goal,
               timezone = excluded.timezone,
               updated_at = excluded.updated_at,
               settings_reset_generation = excluded.settings_reset_generation`);
check("RC-34 legitimate settings upsert on existing profile",
  (await query(`select week_start from profiles where user_id='user-c'`))[0]
    .week_start === 0);
await query(`update profiles set week_start = 6, settings_reset_generation = 0,
               updated_at = now() where user_id = 'user-c'`);
check("RC-34 legitimate settings update",
  (await query(`select week_start from profiles where user_id='user-c'`))[0]
    .week_start === 6);
await query(`insert into profiles(user_id, display_name) values ('user-c','Other')
             on conflict (user_id) do nothing`);
check("RC-34 ensure-profile ignore-duplicates is a no-op",
  (await query(`select display_name from profiles where user_id='user-c'`))[0]
    .display_name === "C");
await asUser(db, "user-f");
await query(`insert into profiles(user_id, week_start, daily_goal, timezone,
               updated_at, settings_reset_generation)
             values ('user-f', 0, null, 'America/New_York', now(), 0)
             on conflict (user_id) do update set
               week_start = excluded.week_start,
               settings_reset_generation = excluded.settings_reset_generation`);
check("RC-34 legitimate settings-first profile creation seeds defaults",
  (await query(`select count(*)::int c from habits where user_id='user-f'`))[0].c === 7);
await asUser(db, "user-g");
const rpcCreated = (await query(
  `select reset_account_history('reset-test-g001','user-g',0) as r`))[0].r;
check("RC-34 reset RPC creates missing profile and reseeds",
  rpcCreated.reset_generation === 1 &&
  (await query(`select count(*)::int c from habits where user_id='user-g'`))[0].c === 7);
await asUser(db, "user-d");
await expectFail(db, "RC-34 profile insert with forged generation rejected", () =>
  query(`insert into profiles(user_id, reset_generation) values ('user-d', 99)`),
  "server-owned");
await expectFail(db, "RC-34 profile insert with forged reset_at/id rejected", () =>
  query(`insert into profiles(user_id, reset_at, last_reset_id)
         values ('user-d', now(), 'forged-reset')`),
  "server-owned");
await expectFail(db, "RC-34 profile insert with forged settings generation rejected", () =>
  query(`insert into profiles(user_id, settings_reset_generation)
         values ('user-d', 5)`),
  "server-owned");
await asUser(db, "user-a");
await expectFail(db, "RC-34 profile delete by client rejected", () =>
  query(`delete from profiles where user_id='user-a'`),
  "permission denied");
check("RC-34 delete+reinsert bypass closed: generation unchanged",
  (await query(`select reset_generation from profiles where user_id='user-a'`))[0]
    .reset_generation === 2);
await expectFail(db, "RC-34 profile upsert tampering reset metadata rejected", () =>
  query(`insert into profiles(user_id, reset_generation) values ('user-a', 99)
         on conflict (user_id) do update
           set reset_generation = excluded.reset_generation`),
  "server-owned");
await expectFail(db, "RC-34 profile update tampering last_reset_id rejected", () =>
  query(`update profiles set last_reset_id='forged-reset' where user_id='user-a'`),
  "server-owned");
await expectFail(db, "RC-34 account_resets insert by client rejected", () =>
  query(`insert into account_resets(user_id, reset_id, reset_generation)
         values ('user-a','forged-reset',99)`),
  "permission denied");
await expectFail(db, "CB-05 habit_deletions delete by client rejected", () =>
  query(`delete from habit_deletions where user_id='user-a'`),
  "permission denied");
// Admin removes the profile row; client re-creation must restore the
// authoritative reset metadata from account_resets, not regress to 0.
await asUser(db, "user-e");
await query(`insert into profiles(user_id, display_name) values ('user-e','E')`);
await query(`select reset_account_history('reset-test-e001','user-e',0)`);
await db.exec(`reset role;`);
await query(`delete from profiles where user_id='user-e'`);
await asUser(db, "user-e");
await query(`insert into profiles(user_id, display_name) values ('user-e','E2')`);
const restored = (await query(
  `select reset_generation, last_reset_id, week_start, daily_goal
   from profiles where user_id='user-e'`))[0];
check("RC-34 re-created profile restores authoritative reset metadata",
  restored.reset_generation === 1 &&
  restored.last_reset_id === "reset-test-e001" &&
  restored.week_start === 1 && restored.daily_goal === null);
await expectFail(db, "RC-34 stale gen-0 entry still rejected after profile re-creation", () =>
  query(`insert into habit_entries(user_id,habit_key,entry_date,completed,updated_at,reset_generation)
         values ('user-e','water',$1,true,now(),0)`, [today]),
  "account_reset");

// Defense in depth: even if schema.sql is re-run and re-grants
// profile DELETE + the delete-own policy, the delete guard refuses.
await db.exec(`reset role;
  grant delete on public.profiles to authenticated;
  create policy "profiles_delete_own" on public.profiles
    for delete to authenticated using ((select auth.user_id()) = user_id);`);
await asUser(db, "user-a");
await expectFail(db, "RC-34 profile delete guard holds after schema re-grant", () =>
  query(`delete from profiles where user_id='user-a'`),
  "not permitted");
await db.exec(`reset role;
  revoke delete on public.profiles from authenticated;
  drop policy if exists "profiles_delete_own" on public.profiles;`);
await asUser(db, "user-a");

// Cross-user isolation.
await asUser(db, "user-b");
check("RLS: B cannot read A's habits",
  (await query(`select count(*)::int c from habits where user_id='user-a'`))[0].c === 0);
await expectFail(db, "RLS: B cannot insert as A", () =>
  query(`insert into habits(user_id,name) values ('user-a','x')`));

// RC-29 rollback refusals (custom data present + no disposable flag).
await db.exec(`reset role;`);
await expectFail(db, "RC-29 rollback refused without disposable confirmation",
  () => db.exec(sql("rollback-phase1.sql")), "refused");
await db.exec(`rollback;`);
await expectFail(db, "RC-29 rollback refused with Phase 1 data present", async () => {
  await db.exec(`set healthy_habits.allow_destructive_rollback = 'disposable';`);
  await db.exec(sql("rollback-phase1.sql"));
}, "refused");
await db.close();

// RC-29 disposable success path on a clean migrated DB.
const db2 = await freshDb();
await db2.exec(`insert into profiles(user_id) values ('solo');`);
await db2.exec(sql("migration-phase1.sql"));
await db2.exec(`set healthy_habits.allow_destructive_rollback = 'disposable';`);
await db2.exec(sql("rollback-phase1.sql"));
const q2 = q(db2);
check("RC-29 disposable rollback restores legacy schema",
  (await q2(`select count(*)::int c from information_schema.tables
              where table_name in ('habits','habit_schedule_history','habit_deletions')`))[0].c === 0);
check("RC-29 rollback drops Phase 1 guards/locks, restores profile delete policy",
  (await q2(`select count(*)::int c from pg_proc
              where proname in ('profiles_insert_guard','profiles_delete_guard',
                                'account_reset_statement_lock')`))[0].c === 0 &&
  (await q2(`select count(*)::int c from pg_policies
              where tablename='profiles' and policyname='profiles_delete_own'`))[0].c === 1);
await db2.close();

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
