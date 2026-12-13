-- Healthy Habits Tracker — Phase 1 migration (custom habits/goals/insights)
-- EXPAND step of expand-and-contract (CB-03). Additive + backward compatible:
-- the old client (habit_key writes) keeps working via the compatibility
-- trigger; habit_key is dropped only in Phase 1.1 with separate approval.
-- Idempotent, single transaction. Rehearse on a Neon branch first.
-- Rollback: neon/rollback-phase1.sql (app rollback retaining this additive
-- schema is preferred; destructive rollback refuses if custom history exists).

begin;

-- ---------------------------------------------------------------------------
-- habits: definitions as data. Composite ownership: UNIQUE(user_id, id)
-- lets child tables use composite FKs proving same-account ownership (CB-02).
-- ---------------------------------------------------------------------------
create table if not exists public.habits (
  id              uuid primary key default gen_random_uuid(),
  user_id         text not null default (auth.user_id()),
  name            text not null check (char_length(btrim(name)) between 1 and 60),
  description     text not null default '' check (char_length(description) <= 200),
  icon            text not null default 'sparkles' check (icon in (
                    'footprints','dumbbell','bike','person-standing','heart-pulse',
                    'activity','timer','target','salad','apple','carrot','utensils',
                    'coffee','egg','fish','milk','droplets','glass-water','sun','leaf',
                    'tree-pine','wind','waves','mountain','sprout','flower-2','moon',
                    'bed','alarm-clock','bath','shower-head','book-open','pencil',
                    'notebook-pen','brain','music','palette','graduation-cap','code',
                    'languages','guitar','heart','hand-heart','users','message-circle',
                    'sparkles','star','calendar-check','backpack','briefcase','pill',
                    'stethoscope')),
  color           text not null default 'teal'
                  check (color in ('teal','blue','violet','amber','rose','green','slate')),
  category        text not null default 'Custom'
                  check (category in ('Mindset','Body','Food','Mind','Rest','Heart','Custom')),
  source          text not null default 'custom'
                  check (source in ('default','custom','article')),
  source_key      text,
  schedule_days   smallint[] not null default '{0,1,2,3,4,5,6}'
                  check (schedule_days <@ array[0,1,2,3,4,5,6]::smallint[]
                         and cardinality(schedule_days) between 1 and 7),
  target_per_week smallint not null default 7
                  check (target_per_week between 1 and 7
                         and target_per_week <= cardinality(schedule_days)),
  time_of_day     time,
  sort_order      integer not null default 0,
  paused_at       timestamptz,
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (paused_at is null or archived_at is null),
  unique (user_id, id)
);

-- No duplicate schedule days (RC-03); array check above bounds values/count.
create or replace function public.habits_validate_schedule()
returns trigger language plpgsql as $$
begin
  if (select count(*) from (select distinct unnest(new.schedule_days)) d)
       <> cardinality(new.schedule_days) then
    raise exception 'schedule_days must not contain duplicates';
  end if;
  return new;
end $$;
drop trigger if exists habits_validate_schedule on public.habits;
create trigger habits_validate_schedule
  before insert or update of schedule_days on public.habits
  for each row execute function public.habits_validate_schedule();

create unique index if not exists habits_user_source_key_uidx
  on public.habits (user_id, source_key) where source_key is not null;
create index if not exists habits_user_active_idx
  on public.habits (user_id, archived_at, paused_at, sort_order);

-- ---------------------------------------------------------------------------
-- habit_schedule_history: effective-dated schedule/state (CB-01).
-- effective_until is exclusive; null = current period. Closed periods are
-- never rewritten, so historical streaks/percentages are immutable.
-- ---------------------------------------------------------------------------
create table if not exists public.habit_schedule_history (
  id              uuid primary key default gen_random_uuid(),
  user_id         text not null default (auth.user_id()),
  habit_id        uuid not null,
  effective_from  date not null,
  effective_until date,
  schedule_days   smallint[] not null
                  check (schedule_days <@ array[0,1,2,3,4,5,6]::smallint[]
                         and cardinality(schedule_days) between 1 and 7),
  target_per_week smallint not null
                  check (target_per_week between 1 and 7
                         and target_per_week <= cardinality(schedule_days)),
  state           text not null check (state in ('active','paused','archived')),
  created_at      timestamptz not null default now(),
  check (effective_until is null or effective_until > effective_from),
  unique (user_id, habit_id, effective_from),
  foreign key (user_id, habit_id)
    references public.habits (user_id, id) on delete cascade
);
create index if not exists habit_schedule_history_lookup_idx
  on public.habit_schedule_history (user_id, habit_id, effective_from);

-- Non-overlapping periods per habit, serialized per habit (CB-01).
create or replace function public.habit_history_no_overlap()
returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('habit-history:' || new.habit_id::text));
  if exists (
    select 1 from public.habit_schedule_history h
    where h.habit_id = new.habit_id
      and h.id <> new.id
      and daterange(h.effective_from, h.effective_until, '[)')
          && daterange(new.effective_from, new.effective_until, '[)')
  ) then
    raise exception 'schedule history periods must not overlap';
  end if;
  return new;
end $$;
drop trigger if exists habit_history_no_overlap on public.habit_schedule_history;
create trigger habit_history_no_overlap
  before insert or update on public.habit_schedule_history
  for each row execute function public.habit_history_no_overlap();

-- ---------------------------------------------------------------------------
-- Max 20 active habits, concurrency-safe (CB-02): per-user advisory
-- transaction lock serializes create/restore/unpause/import/sync paths.
-- ---------------------------------------------------------------------------
create or replace function public.habits_enforce_max_active()
returns trigger language plpgsql as $$
declare
  active_count integer;
begin
  -- Idempotent seed/re-run: inserting an already-existing source_key row
  -- will ON CONFLICT DO NOTHING; do not let the cap abort the re-run when
  -- the user is already at 20 active (found in Neon rehearsal 2026-12-13).
  if tg_op = 'INSERT' and new.source_key is not null and exists (
    select 1 from public.habits
    where user_id = new.user_id and source_key = new.source_key
  ) then
    return new;
  end if;
  if new.paused_at is null and new.archived_at is null then
    perform pg_advisory_xact_lock(hashtext('habits-max:' || new.user_id));
    select count(*) into active_count
    from public.habits
    where user_id = new.user_id
      and paused_at is null and archived_at is null
      and id <> new.id;
    if active_count >= 20 then
      raise exception 'max_active_habits_exceeded'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists habits_enforce_max_active on public.habits;
create trigger habits_enforce_max_active
  before insert or update of paused_at, archived_at, user_id on public.habits
  for each row execute function public.habits_enforce_max_active();

-- ---------------------------------------------------------------------------
-- profiles: settings (week start Monday default, daily goal off default).
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists week_start smallint not null default 1
    check (week_start in (0,1,6)),
  add column if not exists daily_goal smallint
    check (daily_goal is null or daily_goal between 1 and 20),
  add column if not exists timezone text;

-- ---------------------------------------------------------------------------
-- Seed the 7 defaults for every existing user (profiles ∪ entry owners).
-- Legacy history interpretation (CB-01): defaults were daily from the
-- user's earliest entry (or today); one open history period records that.
-- ---------------------------------------------------------------------------
insert into public.habits
  (user_id, name, description, icon, color, category, source, source_key,
   schedule_days, target_per_week, time_of_day, sort_order, created_at)
select u.user_id, d.name, d.description, d.icon, d.color, d.category,
       'default', d.source_key, '{0,1,2,3,4,5,6}', 7, d.time_of_day,
       d.sort_order, coalesce(u.first_entry, now())
from (
  select user_id, min(created_at) as first_entry from (
    select user_id, created_at from public.profiles
    union all
    select user_id, created_at from public.habit_entries
  ) s group by user_id
) u
cross join (values
  ('water','Drink water','Have a full glass of water to stay hydrated.','droplets','blue','Body','08:00'::time,0),
  ('move','Move your body','Walk, stretch, dance, or exercise for at least 20 minutes.','footprints','green','Body','09:00'::time,1),
  ('healthy-meal','Eat something healthy','Include fruit or vegetables in at least one meal.','salad','green','Food','12:30'::time,2),
  ('fresh-air','Get fresh air & sunlight','Spend a few minutes outside, even a short walk counts.','sun','amber','Mind','15:00'::time,3),
  ('learn','Learn something new','Read, practise a skill, or watch something educational.','book-open','violet','Mind','17:00'::time,4),
  ('kindness','Do something kind','Help someone, say thank you, or send an encouraging message.','heart','rose','Heart','18:30'::time,5),
  ('sleep','Wind down for sleep','Screens off and lights low at least 30 minutes before bed.','moon','violet','Rest','21:30'::time,6)
) as d(source_key, name, description, icon, color, category, time_of_day, sort_order)
on conflict (user_id, source_key) where source_key is not null do nothing;

insert into public.habit_schedule_history
  (user_id, habit_id, effective_from, effective_until, schedule_days,
   target_per_week, state)
select h.user_id, h.id, h.created_at::date, null, h.schedule_days,
       h.target_per_week, 'active'
from public.habits h
where not exists (
  select 1 from public.habit_schedule_history hh where hh.habit_id = h.id
);

-- Seed defaults for new profiles (security definer; conflict-safe).
create or replace function public.seed_default_habits()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  insert into public.habits
    (user_id, name, description, icon, color, category, source, source_key,
     schedule_days, target_per_week, time_of_day, sort_order)
  select new.user_id, d.name, d.description, d.icon, d.color, d.category,
         'default', d.source_key, '{0,1,2,3,4,5,6}', 7, d.time_of_day, d.sort_order
  from (values
    ('water','Drink water','Have a full glass of water to stay hydrated.','droplets','blue','Body','08:00'::time,0),
    ('move','Move your body','Walk, stretch, dance, or exercise for at least 20 minutes.','footprints','green','Body','09:00'::time,1),
    ('healthy-meal','Eat something healthy','Include fruit or vegetables in at least one meal.','salad','green','Food','12:30'::time,2),
    ('fresh-air','Get fresh air & sunlight','Spend a few minutes outside, even a short walk counts.','sun','amber','Mind','15:00'::time,3),
    ('learn','Learn something new','Read, practise a skill, or watch something educational.','book-open','violet','Mind','17:00'::time,4),
    ('kindness','Do something kind','Help someone, say thank you, or send an encouraging message.','heart','rose','Heart','18:30'::time,5),
    ('sleep','Wind down for sleep','Screens off and lights low at least 30 minutes before bed.','moon','violet','Rest','21:30'::time,6)
  ) as d(source_key, name, description, icon, color, category, time_of_day, sort_order)
  on conflict (user_id, source_key) where source_key is not null do nothing;

  insert into public.habit_schedule_history
    (user_id, habit_id, effective_from, schedule_days, target_per_week, state)
  select h.user_id, h.id, current_date, h.schedule_days, h.target_per_week, 'active'
  from public.habits h
  where h.user_id = new.user_id
    and not exists (
      select 1 from public.habit_schedule_history hh where hh.habit_id = h.id);
  return new;
end $$;
drop trigger if exists profiles_seed_default_habits on public.profiles;
create trigger profiles_seed_default_habits
  after insert on public.profiles
  for each row execute function public.seed_default_habits();

-- ---------------------------------------------------------------------------
-- habit_entries: add habit_id, backfill, composite FK (CB-02), keep
-- habit_key nullable for old clients (CB-03 contract step is Phase 1.1).
-- ---------------------------------------------------------------------------
alter table public.habit_entries add column if not exists habit_id uuid;

update public.habit_entries e
set habit_id = h.id
from public.habits h
where h.user_id = e.user_id and h.source_key = e.habit_key
  and e.habit_id is null;

do $$
declare unresolved integer;
begin
  select count(*) into unresolved
  from public.habit_entries where habit_id is null;
  if unresolved > 0 then
    raise exception 'phase1 backfill unresolved entries: %', unresolved;
  end if;
end $$;

alter table public.habit_entries alter column habit_id set not null;
alter table public.habit_entries alter column habit_key drop not null;

-- Drop the legacy 7-key check (custom habits have no habit_key).
do $$
declare c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'public.habit_entries'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) ilike '%habit_key%';
  if c is not null then
    execute format('alter table public.habit_entries drop constraint %I', c);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'habit_entries_habit_owner_fk') then
    alter table public.habit_entries
      add constraint habit_entries_habit_owner_fk
      foreign key (user_id, habit_id)
      references public.habits (user_id, id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint
                 where conname = 'habit_entries_user_habit_date_key') then
    alter table public.habit_entries
      add constraint habit_entries_user_habit_date_key
      unique (user_id, habit_id, entry_date);
  end if;
end $$;
create index if not exists habit_entries_habit_date_idx
  on public.habit_entries (habit_id, entry_date desc);

-- Old-client compatibility (CB-03): habit_key-only writes resolve habit_id;
-- new-client writes dual-fill habit_key for default habits. Runs BEFORE
-- NOT NULL / FK checks. Unknown habit_key raises instead of corrupting.
create or replace function public.habit_entries_compat()
returns trigger language plpgsql as $$
declare
  resolved uuid;
  resolved_key text;
begin
  if new.habit_id is null and new.habit_key is not null then
    select id into resolved from public.habits
    where user_id = new.user_id and source_key = new.habit_key;
    if resolved is null then
      raise exception 'unknown habit_key % for user', new.habit_key;
    end if;
    new.habit_id := resolved;
  elsif new.habit_id is not null and new.habit_key is null then
    select source_key into resolved_key from public.habits
    where user_id = new.user_id and id = new.habit_id and source = 'default';
    new.habit_key := resolved_key;
  end if;
  return new;
end $$;
drop trigger if exists habit_entries_compat on public.habit_entries;
create trigger habit_entries_compat
  before insert or update on public.habit_entries
  for each row execute function public.habit_entries_compat();

-- ---------------------------------------------------------------------------
-- Privileges + RLS: authenticated only, own-row, plus entry ownership
-- exists-check as defense in depth behind the composite FK (CB-02/RC-01).
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.habits to authenticated;
grant select, insert, update, delete on public.habit_schedule_history to authenticated;
revoke all on public.habits from anonymous;
revoke all on public.habit_schedule_history from anonymous;

alter table public.habits enable row level security;
alter table public.habit_schedule_history enable row level security;

drop policy if exists "habits_select_own" on public.habits;
drop policy if exists "habits_insert_own" on public.habits;
drop policy if exists "habits_update_own" on public.habits;
drop policy if exists "habits_delete_own" on public.habits;
create policy "habits_select_own" on public.habits
  for select to authenticated using ((select auth.user_id()) = user_id);
create policy "habits_insert_own" on public.habits
  for insert to authenticated with check ((select auth.user_id()) = user_id);
create policy "habits_update_own" on public.habits
  for update to authenticated
  using ((select auth.user_id()) = user_id)
  with check ((select auth.user_id()) = user_id);
create policy "habits_delete_own" on public.habits
  for delete to authenticated using ((select auth.user_id()) = user_id);

drop policy if exists "habit_history_select_own" on public.habit_schedule_history;
drop policy if exists "habit_history_insert_own" on public.habit_schedule_history;
drop policy if exists "habit_history_update_own" on public.habit_schedule_history;
drop policy if exists "habit_history_delete_own" on public.habit_schedule_history;
create policy "habit_history_select_own" on public.habit_schedule_history
  for select to authenticated using ((select auth.user_id()) = user_id);
create policy "habit_history_insert_own" on public.habit_schedule_history
  for insert to authenticated with check ((select auth.user_id()) = user_id);
create policy "habit_history_update_own" on public.habit_schedule_history
  for update to authenticated
  using ((select auth.user_id()) = user_id)
  with check ((select auth.user_id()) = user_id);
create policy "habit_history_delete_own" on public.habit_schedule_history
  for delete to authenticated using ((select auth.user_id()) = user_id);

drop policy if exists "habit_entries_insert_own" on public.habit_entries;
drop policy if exists "habit_entries_update_own" on public.habit_entries;
create policy "habit_entries_insert_own" on public.habit_entries
  for insert to authenticated
  with check (
    (select auth.user_id()) = user_id
    and (habit_id is null or exists (
      select 1 from public.habits h
      where h.id = habit_id and h.user_id = (select auth.user_id())))
  );
create policy "habit_entries_update_own" on public.habit_entries
  for update to authenticated
  using ((select auth.user_id()) = user_id)
  with check (
    (select auth.user_id()) = user_id
    and exists (
      select 1 from public.habits h
      where h.id = habit_id and h.user_id = (select auth.user_id()))
  );

-- RC-17: atomic habit + schedule-history upsert (one transaction).
-- security invoker: RLS + composite FKs + triggers still apply.
-- NOTE (Neon rehearsal 2026-12-13): authenticated has EXECUTE on
-- auth.user_id() but no USAGE on schema auth, so calling it inside a
-- security-invoker function raises 42501. Read the JWT sub claim from
-- the PostgREST request settings instead. Explicit column lists with
-- coalesce preserve defaults for fields the client omits (history
-- id/created_at), which jsonb_populate_recordset would null out.
create or replace function public.upsert_habit_with_history(p_habit jsonb, p_history jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare
  v_user text := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub');
  h public.habits := jsonb_populate_record(null::public.habits, p_habit);
begin
  if v_user is null or h.user_id is distinct from v_user then
    raise exception 'habit user_id must match authenticated user';
  end if;
  insert into public.habits
    (id, user_id, name, description, icon, color, category, source,
     source_key, schedule_days, target_per_week, time_of_day, sort_order,
     paused_at, archived_at, created_at, updated_at)
  values
    (coalesce(h.id, gen_random_uuid()), h.user_id, h.name,
     coalesce(h.description, ''), coalesce(h.icon, 'sparkles'),
     coalesce(h.color, 'teal'), coalesce(h.category, 'Custom'),
     coalesce(h.source, 'custom'), h.source_key,
     coalesce(h.schedule_days, '{0,1,2,3,4,5,6}'),
     coalesce(h.target_per_week, 7), h.time_of_day,
     coalesce(h.sort_order, 0), h.paused_at, h.archived_at,
     coalesce(h.created_at, now()), coalesce(h.updated_at, now()))
  on conflict (id) do update set
    name = excluded.name, description = excluded.description,
    icon = excluded.icon, color = excluded.color, category = excluded.category,
    schedule_days = excluded.schedule_days, target_per_week = excluded.target_per_week,
    time_of_day = excluded.time_of_day, sort_order = excluded.sort_order,
    paused_at = excluded.paused_at, archived_at = excluded.archived_at,
    updated_at = excluded.updated_at
  where public.habits.user_id = v_user;
  insert into public.habit_schedule_history
    (id, user_id, habit_id, effective_from, effective_until,
     schedule_days, target_per_week, state, created_at)
  select coalesce(r.id, gen_random_uuid()), r.user_id, r.habit_id,
         r.effective_from, r.effective_until, r.schedule_days,
         r.target_per_week, r.state, coalesce(r.created_at, now())
  from jsonb_populate_recordset(null::public.habit_schedule_history, p_history) r
  on conflict (user_id, habit_id, effective_from) do update set
    effective_until = excluded.effective_until,
    schedule_days = excluded.schedule_days,
    target_per_week = excluded.target_per_week, state = excluded.state;
end $$;
revoke all on function public.upsert_habit_with_history(jsonb, jsonb) from public, anonymous;
grant execute on function public.upsert_habit_with_history(jsonb, jsonb) to authenticated;

commit;

-- After applying: refresh the Data API schema cache (Neon console/API),
-- or PostgREST will 404 the new tables.
