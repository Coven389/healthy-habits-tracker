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
check("RC-34 retrying older reset after newer is no-op",
  oldRetry.already_applied === true && oldRetry.reset_generation === 1 &&
  (await query(`select count(*)::int c from habit_entries`))[0].c === 1);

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
await db2.close();

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
