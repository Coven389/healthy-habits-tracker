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
  reset_generation integer not null default 0,
  check (paused_at is null or archived_at is null),
  unique (user_id, id)
);

-- No duplicate schedule days (RC-03); array check above bounds values/count.
create or replace function public.habits_validate_schedule()
returns trigger language plpgsql set search_path = '' as $$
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

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'habits_source_key_shape') then
    alter table public.habits add constraint habits_source_key_shape check (
      (source = 'default' and source_key in
        ('water','move','healthy-meal','fresh-air','learn','kindness','sleep'))
      or (source = 'article' and source_key ~ '^[a-z0-9][a-z0-9-]{0,79}$')
      or (source = 'custom' and source_key is null));
  end if;
end $$;

alter table public.habits
  add column if not exists reset_generation integer not null default 0;
create unique index if not exists habits_user_source_key_uidx
  on public.habits (user_id, source_key) where source_key is not null;
create index if not exists habits_user_active_idx
  on public.habits (user_id, archived_at, paused_at, sort_order);

-- ---------------------------------------------------------------------------
-- habit_deletions: durable server-side deletion markers (CB-05). A stale
-- device upserting a deleted habit UUID is rejected FOREVER (account
-- lifecycle); explicit source-key re-creation uses a new UUID and does
-- NOT delete markers — UUID protection is separate from source-key
-- recreation permission. Seeding never resurrects a deleted default.
-- ---------------------------------------------------------------------------
create table if not exists public.habit_deletions (
  user_id    text not null,
  habit_id   uuid not null,
  source_key text,
  deleted_at timestamptz not null default now(),
  primary key (user_id, habit_id)
);
create index if not exists habit_deletions_source_idx
  on public.habit_deletions (user_id, source_key) where source_key is not null;

create or replace function public.habits_record_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.habit_deletions (user_id, habit_id, source_key, deleted_at)
  values (old.user_id, old.id, old.source_key, now())
  on conflict (user_id, habit_id) do update
    set source_key = excluded.source_key, deleted_at = excluded.deleted_at;
  return old;
end $$;
drop trigger if exists habits_record_deletion on public.habits;
create trigger habits_record_deletion
  after delete on public.habits
  for each row execute function public.habits_record_deletion();

create or replace function public.habits_block_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('habits-max:' || new.user_id));
  if exists (select 1 from public.habit_deletions d
             where d.user_id = new.user_id and d.habit_id = new.id) then
    raise exception 'habit_deleted' using errcode = 'check_violation';
  end if;
  -- CB-05 regression fix: BEFORE INSERT triggers also fire for the
  -- proposed row of INSERT ... ON CONFLICT DO UPDATE, which is how the
  -- RPC edits an existing habit. If this exact identity (same id +
  -- user + source_key) already exists in habits, this is an update of
  -- a valid (possibly explicitly re-created / reset-reseeded) habit,
  -- not a new identity: allow it without the re-creation flag. The
  -- retained source-key marker still blocks any genuinely new UUID
  -- for that source_key, and the old-UUID marker above is absolute.
  if exists (select 1 from public.habits h
             where h.id = new.id and h.user_id = new.user_id
               and h.source_key is not distinct from new.source_key) then
    return new;
  end if;
  -- Source-key re-creation must be explicit (editor/article-add via RPC
  -- flag), never automatic via merge/seed/sync replay (CB-05/RC-27).
  if new.source_key is not null and exists (
    select 1 from public.habit_deletions d
    where d.user_id = new.user_id and d.source_key = new.source_key
  ) then
    if coalesce(current_setting('healthy_habits.allow_source_recreate', true), '')
         in (new.source_key, '*') then
      -- Permission only: markers (incl. old UUID) are retained (CB-05).
      null;
    else
      raise exception 'habit_deleted' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists habits_block_deleted on public.habits;
create trigger habits_block_deleted
  before insert on public.habits
  for each row execute function public.habits_block_deleted();

create or replace function public.habits_identity_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.user_id, new.source, new.source_key, new.created_at)
       is distinct from (old.user_id, old.source, old.source_key, old.created_at) then
    raise exception 'habit identity fields are immutable';
  end if;
  return new;
end $$;
drop trigger if exists habits_identity_immutable on public.habits;
create trigger habits_identity_immutable
  before update on public.habits
  for each row execute function public.habits_identity_immutable();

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

-- History invariants on every mutation path (CB-04, RC-28): non-overlapping
-- periods, unique weekdays, closed periods immutable, direct history
-- deletion only via habit deletion cascade. The overlap check excludes
-- the row being updated by identity (id OR natural key), so the RPC
-- upsert of an existing period (client omits history id) is not rejected
-- as overlapping itself (CB-04).
create or replace function public.habit_history_no_overlap()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- Cascade from habit deletion: parent row is already gone.
    if exists (select 1 from public.habits h where h.id = old.habit_id) then
      if old.effective_until is not null and old.effective_until <= current_date then
        raise exception 'closed schedule history is immutable';
      end if;
      raise exception 'schedule history is deleted only with its habit';
    end if;
    return old;
  end if;
  perform pg_advisory_xact_lock(hashtext('habit-history:' || new.habit_id::text));
  if (select count(*) from (select distinct unnest(new.schedule_days)) d)
       <> cardinality(new.schedule_days) then
    raise exception 'schedule_days must not contain duplicates';
  end if;
  if tg_op = 'UPDATE'
     and (new.user_id, new.habit_id, new.effective_from)
         is distinct from (old.user_id, old.habit_id, old.effective_from) then
    raise exception 'schedule history identity fields are immutable';
  end if;
  if tg_op = 'UPDATE'
     and old.effective_until is not null
     and old.effective_until <= current_date
     and (new.effective_from, new.effective_until, new.schedule_days,
          new.target_per_week, new.state)
         is distinct from
         (old.effective_from, old.effective_until, old.schedule_days,
          old.target_per_week, old.state) then
    raise exception 'closed schedule history is immutable';
  end if;
  if exists (
    select 1 from public.habit_schedule_history h
    where h.habit_id = new.habit_id
      and h.id <> new.id
      and not (h.user_id = new.user_id
               and h.effective_from = new.effective_from)
      and daterange(h.effective_from, h.effective_until, '[)')
          && daterange(new.effective_from, new.effective_until, '[)')
  ) then
    raise exception 'schedule history periods must not overlap';
  end if;
  return new;
end $$;
drop trigger if exists habit_history_no_overlap on public.habit_schedule_history;
create trigger habit_history_no_overlap
  before insert or update or delete on public.habit_schedule_history
  for each row execute function public.habit_history_no_overlap();

-- ---------------------------------------------------------------------------
-- Max 20 active habits, concurrency-safe (CB-02): per-user advisory
-- transaction lock serializes create/restore/unpause/import/sync paths.
-- ---------------------------------------------------------------------------
create or replace function public.habits_enforce_max_active()
returns trigger language plpgsql set search_path = '' as $$
declare
  active_count integer;
begin
  -- Serialize per user FIRST (RC-27): the source_key existence check and
  -- the cap count must both happen under the lock, or concurrent seeding
  -- + creation can race past 20 / duplicate.
  perform pg_advisory_xact_lock(hashtext('habits-max:' || new.user_id));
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
  before insert or update of paused_at, archived_at, user_id, source_key on public.habits
  for each row execute function public.habits_enforce_max_active();

-- ---------------------------------------------------------------------------
-- profiles: settings (week start Monday default, daily goal off default).
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists week_start smallint not null default 1
    check (week_start in (0,1,6)),
  add column if not exists daily_goal smallint
    check (daily_goal is null or daily_goal between 1 and 20),
  add column if not exists timezone text,
  -- RC-34: account-reset generation. reset_at is the server cutoff;
  -- guards below reject pre-reset stale uploads from other devices.
  add column if not exists reset_generation integer not null default 0,
  add column if not exists reset_at timestamptz,
  add column if not exists last_reset_id text,
  add column if not exists settings_reset_generation integer not null default 0;

-- Every reset ever applied (RC-34): retrying ANY prior reset id is a
-- no-op, not just the most recent. Select-own only for clients.
create table if not exists public.account_resets (
  user_id text not null,
  reset_id text not null,
  reset_generation integer not null,
  reset_at timestamptz not null default now(),
  primary key (user_id, reset_id)
);
insert into public.account_resets (user_id, reset_id, reset_generation, reset_at)
select user_id, last_reset_id, reset_generation, coalesce(reset_at, now())
from public.profiles where last_reset_id is not null
on conflict (user_id, reset_id) do nothing;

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
where not exists (
  select 1 from public.habit_deletions del
  where del.user_id = u.user_id and del.source_key = d.source_key)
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
-- RC-18 hardening: SECURITY DEFINER with empty search_path, fully
-- qualified names, EXECUTE revoked from client roles below (trigger-only).
create or replace function public.seed_default_habits()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  active_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('habits-max:' || new.user_id));
  select count(*) into active_count from public.habits
  where user_id = new.user_id and paused_at is null and archived_at is null;
  insert into public.habits
    (user_id, name, description, icon, color, category, source, source_key,
     schedule_days, target_per_week, time_of_day, sort_order, reset_generation)
  select new.user_id, d.name, d.description, d.icon, d.color, d.category,
         'default', d.source_key, '{0,1,2,3,4,5,6}', 7, d.time_of_day, d.sort_order,
         coalesce((select p.reset_generation from public.profiles p
                   where p.user_id = new.user_id), 0)
  from (values
    ('water','Drink water','Have a full glass of water to stay hydrated.','droplets','blue','Body','08:00'::time,0),
    ('move','Move your body','Walk, stretch, dance, or exercise for at least 20 minutes.','footprints','green','Body','09:00'::time,1),
    ('healthy-meal','Eat something healthy','Include fruit or vegetables in at least one meal.','salad','green','Food','12:30'::time,2),
    ('fresh-air','Get fresh air & sunlight','Spend a few minutes outside, even a short walk counts.','sun','amber','Mind','15:00'::time,3),
    ('learn','Learn something new','Read, practise a skill, or watch something educational.','book-open','violet','Mind','17:00'::time,4),
    ('kindness','Do something kind','Help someone, say thank you, or send an encouraging message.','heart','rose','Heart','18:30'::time,5),
    ('sleep','Wind down for sleep','Screens off and lights low at least 30 minutes before bed.','moon','violet','Rest','21:30'::time,6)
  ) as d(source_key, name, description, icon, color, category, time_of_day, sort_order)
  where not exists (
    select 1 from public.habit_deletions del
    where del.user_id = new.user_id and del.source_key = d.source_key)
    and not exists (
    select 1 from public.habits ex
    where ex.user_id = new.user_id and ex.source_key = d.source_key)
  order by d.sort_order
  limit greatest(0, 20 - active_count)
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
alter table public.habit_entries
  add column if not exists reset_generation integer not null default 0;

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
returns trigger language plpgsql set search_path = '' as $$
declare
  resolved uuid;
  resolved_key text;
begin
  if new.habit_id is null and new.habit_key is not null then
    select id into resolved from public.habits
    where user_id = new.user_id and source_key = new.habit_key
      and source = 'default';
    if resolved is null then
      raise exception 'unknown habit_key % for user', new.habit_key;
    end if;
    new.habit_id := resolved;
  end if;
  if new.habit_id is not null then
    -- Always derive habit_key from the habit row; a supplied mismatched
    -- key is overwritten, never trusted (RC-28).
    select case when source = 'default' then source_key else null end
      into resolved_key
    from public.habits
    where user_id = new.user_id and id = new.habit_id;
    new.habit_key := resolved_key;
  end if;
  return new;
end $$;
drop trigger if exists habit_entries_compat on public.habit_entries;
create trigger habit_entries_compat
  before insert or update on public.habit_entries
  for each row execute function public.habit_entries_compat();

-- RC-23: completion is last-write-wins by client mutation time. A stale
-- device replaying an older completed=true must not overwrite a newer
-- intentional uncheck (completed=false), and vice versa.
create or replace function public.habit_entries_lww_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.updated_at is null then
    new.updated_at := now();
  end if;
  -- RC-35: wrong device clocks must not win forever; clamp far-future
  -- stamps to server time (5-minute skew allowance).
  if new.updated_at > now() then
    new.updated_at := now();
  end if;
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return old;
    end if;
    -- RC-35 deterministic tie: identical stamps resolve to
    -- completed=false everywhere; retries are no-ops.
    if new.updated_at = old.updated_at
       and not (old.completed = true and new.completed = false) then
      return old;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists habit_entries_lww_guard on public.habit_entries;
create trigger habit_entries_lww_guard
  before insert or update on public.habit_entries
  for each row execute function public.habit_entries_lww_guard();

-- Deferred continuity + definition agreement (RC-28): at commit, every
-- habit has contiguous history periods, exactly one open period, and the
-- open period agrees with the habit definition. Deferred so the atomic
-- RPC (habit first, history second) and seeding pass in one transaction.
create or replace function public.habit_history_continuity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_habit uuid;
  h public.habits;
  bad integer;
begin
  if tg_table_name = 'habits' then
    v_habit := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    v_habit := case when tg_op = 'DELETE' then old.habit_id else new.habit_id end;
  end if;
  select * into h from public.habits where id = v_habit;
  if not found then return null; end if; -- habit deleted; cascade owns cleanup
  select count(*) into bad from (
    select effective_from, effective_until,
           lag(effective_until) over (order by effective_from) as prev_until,
           count(*) filter (where effective_until is null) over () as open_count
    from public.habit_schedule_history where habit_id = v_habit
  ) p
  where p.open_count <> 1
     or (p.prev_until is not null and p.prev_until <> p.effective_from);
  if bad > 0 or not exists (
    select 1 from public.habit_schedule_history hh
    where hh.habit_id = v_habit and hh.effective_until is null
      and hh.schedule_days = h.schedule_days
      and hh.target_per_week = h.target_per_week
      and hh.state = case when h.archived_at is not null then 'archived'
                          when h.paused_at is not null then 'paused'
                          else 'active' end
  ) then
    raise exception 'schedule history must be contiguous with one open period agreeing with the habit definition';
  end if;
  return null;
end $$;
drop trigger if exists habit_history_continuity_habits on public.habits;
create constraint trigger habit_history_continuity_habits
  after insert or update on public.habits
  deferrable initially deferred
  for each row execute function public.habit_history_continuity();
drop trigger if exists habit_history_continuity_history on public.habit_schedule_history;
create constraint trigger habit_history_continuity_history
  after insert or update or delete on public.habit_schedule_history
  deferrable initially deferred
  for each row execute function public.habit_history_continuity();


-- ---------------------------------------------------------------------------
-- RC-34: account reset generation + pre-reset stale-upload guards.
-- "Reset account history" is cross-device; "clear device cache" is
-- client-local and never reaches the server. Guards reject habit /
-- entry / settings writes whose declared reset_generation differs
-- from the profile's current generation (device timestamps are never
-- trusted), so a stale offline device cannot restore reset history.
-- A legacy client that sends no generation defaults to 0 and is
-- therefore rejected after any reset until it updates; that is
-- intentional, since its writes cannot be distinguished from a
-- pre-reset replay. Explicit guest-import/editor paths may set
-- healthy_habits.allow_pre_reset.
-- ---------------------------------------------------------------------------
create or replace function public.account_reset_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v_gen integer;
begin
  select coalesce(reset_generation,0) into v_gen from public.profiles
  where user_id = new.user_id;
  v_gen := coalesce(v_gen, 0);
  if coalesce(current_setting('healthy_habits.allow_pre_reset', true), '') = '1' then
    -- Explicit consented guest import: adopt current generation, keep
    -- original timestamps (no cutoff lifting).
    new.reset_generation := v_gen;
    return new;
  end if;
  if coalesce(new.reset_generation, 0) <> v_gen then
    raise exception 'account_reset' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists habits_account_reset_guard on public.habits;
create trigger habits_account_reset_guard
  before insert or update on public.habits
  for each row execute function public.account_reset_guard();
drop trigger if exists habit_entries_account_reset_guard on public.habit_entries;
create trigger habit_entries_account_reset_guard
  before insert or update on public.habit_entries
  for each row execute function public.account_reset_guard();

create or replace function public.profiles_reset_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('healthy_habits.reset_rpc', true), '') = '1' then
    return new;
  end if;
  -- Reset metadata is server-owned: ordinary profile writes cannot
  -- change generation/reset_at/last_reset_id (RC-34).
  if (new.reset_generation, new.reset_at, new.last_reset_id)
       is distinct from (old.reset_generation, old.reset_at, old.last_reset_id) then
    raise exception 'account_reset metadata is server-owned'
      using errcode = 'check_violation';
  end if;
  -- Settings writes must declare the generation they were made under;
  -- a PATCH omitting it is also caught by its pre-reset stamp.
  if coalesce(new.settings_reset_generation,0) <> coalesce(old.reset_generation,0)
     or (old.reset_at is not null
         and coalesce(new.updated_at, now()) <= old.reset_at
         and (new.week_start, new.daily_goal, new.timezone)
             is distinct from (old.week_start, old.daily_goal, old.timezone)) then
    raise exception 'account_reset' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists profiles_reset_guard on public.profiles;
create trigger profiles_reset_guard
  before update on public.profiles
  for each row execute function public.profiles_reset_guard();

-- RC-34 profile insert bypass: profiles_reset_guard above only policed
-- UPDATE. A client could INSERT a fresh profile carrying forged reset
-- metadata, or DELETE its profile and re-INSERT at generation 0 so
-- pre-reset stale uploads pass the generation guard again. Close both:
--  * INSERT (client roles): reset metadata is server-owned. For a
--    genuinely new profile it must be pristine (generation 0, no
--    reset_at/last_reset_id, settings generation 0); explicit forged
--    values are rejected. If account_resets already records resets for
--    this user (e.g. an admin removed the profile row), the
--    authoritative metadata is restored from the latest reset instead
--    of regressing, and stale settings are neutralized to defaults
--    unless they declare the current generation. A proposed row whose
--    user_id already exists is the INSERT ... ON CONFLICT DO UPDATE
--    settings/ensure-profile path: it passes through here and the
--    UPDATE guard polices the actual update.
--  * DELETE (client roles): refused outright (grant + policy also
--    revoked below). No client flow deletes a profile; account
--    deletion is an admin/auth-provider action under a non-client
--    role, which this guard permits.
-- Security INVOKER on purpose: the guard must see current_user =
-- 'authenticated' (a definer function would see its owner instead).
-- Its reads are own-row under RLS (profiles / account_resets
-- select-own), which is exactly the row being inserted.
create or replace function public.profiles_insert_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_latest public.account_resets;
begin
  if current_user not in ('authenticated', 'anonymous') then
    return new; -- migration / admin / security-definer RPC paths
  end if;
  if exists (select 1 from public.profiles p where p.user_id = new.user_id) then
    return new; -- ON CONFLICT proposed row; UPDATE guard applies
  end if;
  select * into v_latest from public.account_resets
  where user_id = new.user_id
  order by reset_generation desc limit 1;
  if found then
    if coalesce(new.reset_generation, 0) not in (0, v_latest.reset_generation)
       or (new.reset_at is not null
           and new.reset_at is distinct from v_latest.reset_at)
       or (new.last_reset_id is not null
           and new.last_reset_id is distinct from v_latest.reset_id)
       or coalesce(new.settings_reset_generation, 0)
            not in (0, v_latest.reset_generation) then
      raise exception 'account_reset metadata is server-owned'
        using errcode = 'check_violation';
    end if;
    if coalesce(new.settings_reset_generation, 0) <> v_latest.reset_generation then
      new.week_start := 1;
      new.daily_goal := null;
      new.timezone := null;
    end if;
    new.reset_generation := v_latest.reset_generation;
    new.reset_at := v_latest.reset_at;
    new.last_reset_id := v_latest.reset_id;
    new.settings_reset_generation := v_latest.reset_generation;
    return new;
  end if;
  if coalesce(new.reset_generation, 0) <> 0
     or new.reset_at is not null
     or new.last_reset_id is not null
     or coalesce(new.settings_reset_generation, 0) <> 0 then
    raise exception 'account_reset metadata is server-owned'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists profiles_insert_guard on public.profiles;
create trigger profiles_insert_guard
  before insert on public.profiles
  for each row execute function public.profiles_insert_guard();

create or replace function public.profiles_delete_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anonymous') then
    raise exception 'profile deletion is not permitted for client roles'
      using errcode = 'insufficient_privilege';
  end if;
  return old;
end $$;
drop trigger if exists profiles_delete_guard on public.profiles;
create trigger profiles_delete_guard
  before delete on public.profiles
  for each row execute function public.profiles_delete_guard();

-- RC-34C concurrent reset vs writes: serialize on the per-user
-- advisory lock the reset RPC already takes exclusively
-- ('habits-max:<user>'). Statement-level triggers acquire it BEFORE
-- any row lock, so lock ordering is consistent everywhere:
--   * habits insert/update/delete: EXCLUSIVE (same key/mode the RPC,
--     block-deleted and max-active triggers already use; re-entrant
--     within a transaction that already holds it).
--   * habit_entries insert/update, profiles update: SHARED. A writer
--     either commits before the reset starts (reset then deletes /
--     supersedes its rows) or waits for the reset and its row guard
--     then reads the NEW generation and rejects stale writes. No
--     write can slip a pre-reset row past a concurrent reset.
--   * profiles insert: SHARED only when the profile already exists
--     (settings/ensure upsert); first creation takes no shared lock,
--     so the seed trigger's exclusive lock cannot deadlock against a
--     concurrent creator waiting on the profile PK. Creation vs
--     reset is serialized by the PK + profile row lock, and the
--     insert guard restores authoritative reset metadata.
-- Writers with no JWT claim (migration/admin) skip the lock; their
-- row guards still apply. History writes need no lock: the composite
-- FK key-share vs reset's habit delete already serializes them.
create or replace function public.account_reset_statement_lock()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_user text := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub');
begin
  if v_user is null then
    return null;
  end if;
  if tg_table_name = 'profiles' and tg_op = 'INSERT'
     and not exists (select 1 from public.profiles p
                     where p.user_id = v_user) then
    return null;
  end if;
  if tg_argv[0] = 'exclusive' then
    perform pg_advisory_xact_lock(hashtext('habits-max:' || v_user));
  else
    perform pg_advisory_xact_lock_shared(hashtext('habits-max:' || v_user));
  end if;
  return null;
end $$;
drop trigger if exists habits_reset_lock on public.habits;
create trigger habits_reset_lock
  before insert or update or delete on public.habits
  for each statement execute function public.account_reset_statement_lock('exclusive');
drop trigger if exists habit_entries_reset_lock on public.habit_entries;
create trigger habit_entries_reset_lock
  before insert or update on public.habit_entries
  for each statement execute function public.account_reset_statement_lock('shared');
drop trigger if exists profiles_reset_lock on public.profiles;
create trigger profiles_reset_lock
  before update on public.profiles
  for each statement execute function public.account_reset_statement_lock('shared');
drop trigger if exists profiles_reset_lock_insert on public.profiles;
create trigger profiles_reset_lock_insert
  before insert on public.profiles
  for each statement execute function public.account_reset_statement_lock('shared');

-- Seed defaults for one user (used by reset; trigger path unchanged).
create or replace function public.seed_defaults_for_user(p_user text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  active_count integer;
  v_gen integer;
begin
  perform pg_advisory_xact_lock(hashtext('habits-max:' || p_user));
  -- Reset reseed is explicit recreation: retained deletion markers for
  -- old UUIDs stay, source-key permission granted for this seed only.
  perform set_config('healthy_habits.allow_source_recreate', '*', true);
  select coalesce(reset_generation,0) into v_gen from public.profiles where user_id=p_user;
  select count(*) into active_count from public.habits
  where user_id = p_user and paused_at is null and archived_at is null;
  insert into public.habits
    (user_id, name, description, icon, color, category, source, source_key,
     schedule_days, target_per_week, time_of_day, sort_order, reset_generation)
  select p_user, d.name, d.description, d.icon, d.color, d.category,
         'default', d.source_key, '{0,1,2,3,4,5,6}', 7, d.time_of_day, d.sort_order, coalesce(v_gen,0)
  from (values
    ('water','Drink water','Have a full glass of water to stay hydrated.','droplets','blue','Body','08:00'::time,0),
    ('move','Move your body','Walk, stretch, dance, or exercise for at least 20 minutes.','footprints','green','Body','09:00'::time,1),
    ('healthy-meal','Eat something healthy','Include fruit or vegetables in at least one meal.','salad','green','Food','12:30'::time,2),
    ('fresh-air','Get fresh air & sunlight','Spend a few minutes outside, even a short walk counts.','sun','amber','Mind','15:00'::time,3),
    ('learn','Learn something new','Read, practise a skill, or watch something educational.','book-open','violet','Mind','17:00'::time,4),
    ('kindness','Do something kind','Help someone, say thank you, or send an encouraging message.','heart','rose','Heart','18:30'::time,5),
    ('sleep','Wind down for sleep','Screens off and lights low at least 30 minutes before bed.','moon','violet','Rest','21:30'::time,6)
  ) as d(source_key, name, description, icon, color, category, time_of_day, sort_order)
  where not exists (
    select 1 from public.habits ex
    where ex.user_id = p_user and ex.source_key = d.source_key)
  order by d.sort_order
  limit greatest(0, 20 - active_count)
  on conflict (user_id, source_key) where source_key is not null do nothing;
  insert into public.habit_schedule_history
    (user_id, habit_id, effective_from, schedule_days, target_per_week, state)
  select h.user_id, h.id, current_date, h.schedule_days, h.target_per_week, 'active'
  from public.habits h
  where h.user_id = p_user
    and not exists (
      select 1 from public.habit_schedule_history hh where hh.habit_id = h.id);
end $$;

-- Idempotent account reset (RC-34/CB-06): server compares expected
-- account + generation with the authenticated JWT session; ANY prior
-- reset id retry is a no-op via account_resets. Deletion markers are
-- retained (old UUIDs stay invalid); reseeded defaults get new UUIDs.
drop function if exists public.reset_account_history(text);
create or replace function public.reset_account_history(
  p_reset_id text, p_expected_user text, p_expected_generation integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user text := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub');
  v_profile public.profiles;
  v_prior public.account_resets;
  v_latest public.account_resets;
  v_current_generation integer;
  v_current_reset_at timestamptz;
  v_now timestamptz := now();
begin
  if v_user is null or p_expected_user is distinct from v_user then
    raise exception 'reset session mismatch' using errcode = 'check_violation';
  end if;
  if p_reset_id is null or length(p_reset_id) < 8 then
    raise exception 'reset id required';
  end if;
  perform pg_advisory_xact_lock(hashtext('habits-max:' || v_user));
  insert into public.profiles (user_id) values (v_user)
  on conflict (user_id) do nothing;
  select * into v_profile from public.profiles
  where user_id = v_user for update;
  select * into v_prior from public.account_resets
  where user_id = v_user and reset_id = p_reset_id;
  -- RC-34A: the authoritative current generation is the max of the
  -- profile row and the latest recorded reset (they can only diverge
  -- if the profile row was removed/recreated outside the client
  -- paths; account_resets is the durable record and never regresses).
  select * into v_latest from public.account_resets
  where user_id = v_user
  order by reset_generation desc limit 1;
  v_current_generation := greatest(
    coalesce(v_profile.reset_generation, 0),
    coalesce(v_latest.reset_generation, 0));
  v_current_reset_at := case
    when coalesce(v_latest.reset_generation, 0)
         >= coalesce(v_profile.reset_generation, 0)
    then v_latest.reset_at else v_profile.reset_at end;
  if coalesce(v_profile.reset_generation, 0) <> v_current_generation then
    -- Reconcile a recreated profile row up to the authoritative
    -- generation before answering, so guards never see a regression.
    perform set_config('healthy_habits.reset_rpc', '1', true);
    update public.profiles set
      reset_generation = v_current_generation,
      settings_reset_generation = v_current_generation,
      reset_at = v_current_reset_at,
      last_reset_id = v_latest.reset_id
    where user_id = v_user
    returning * into v_profile;
    update public.habits set reset_generation = v_current_generation
    where user_id = v_user
      and reset_generation is distinct from v_current_generation;
  end if;
  if v_prior.reset_id is not null then
    -- Retry of an already-applied reset (possibly older than the
    -- latest): no-op. The ack carries BOTH the historical result of
    -- this reset id (applied_*) and the current authoritative
    -- generation/reset_at; top-level reset_generation/reset_at are
    -- the CURRENT values so a client adopting them never regresses
    -- its stored generation (RC-34A).
    return jsonb_build_object(
      'reset_generation', v_current_generation,
      'reset_at', v_current_reset_at,
      'current_reset_generation', v_current_generation,
      'current_reset_at', v_current_reset_at,
      'applied_reset_generation', v_prior.reset_generation,
      'applied_reset_at', v_prior.reset_at,
      'reset_id', p_reset_id,
      'already_applied', true);
  end if;
  if coalesce(p_expected_generation,-1) <> v_current_generation then
    raise exception 'account_reset generation mismatch'
      using errcode = 'check_violation';
  end if;
  perform set_config('healthy_habits.reset_rpc', '1', true);
  delete from public.habit_entries where user_id = v_user;
  delete from public.habits where user_id = v_user;
  -- habit_deletions retained on purpose (CB-05 permanent UUID invalidity).
  update public.profiles set
    week_start = 1, daily_goal = null,
    reset_generation = v_current_generation + 1,
    settings_reset_generation = v_current_generation + 1,
    reset_at = v_now, last_reset_id = p_reset_id,
    updated_at = v_now
  where user_id = v_user
  returning * into v_profile;
  insert into public.account_resets (user_id, reset_id, reset_generation, reset_at)
  values (v_user, p_reset_id, v_profile.reset_generation, v_now);
  perform public.seed_defaults_for_user(v_user);
  return jsonb_build_object(
    'reset_generation', v_profile.reset_generation,
    'reset_at', v_profile.reset_at,
    'current_reset_generation', v_profile.reset_generation,
    'current_reset_at', v_profile.reset_at,
    'applied_reset_generation', v_profile.reset_generation,
    'applied_reset_at', v_profile.reset_at,
    'reset_id', p_reset_id,
    'already_applied', false);
end $$;
revoke all on function public.account_reset_guard() from public, anonymous, authenticated;
revoke all on function public.profiles_reset_guard() from public, anonymous, authenticated;
revoke all on function public.profiles_insert_guard() from public, anonymous, authenticated;
revoke all on function public.profiles_delete_guard() from public, anonymous, authenticated;
revoke all on function public.account_reset_statement_lock() from public, anonymous, authenticated;
revoke all on function public.seed_defaults_for_user(text) from public, anonymous, authenticated;
revoke all on function public.reset_account_history(text, text, integer) from public, anonymous;
grant execute on function public.reset_account_history(text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges + RLS: authenticated only, own-row, plus entry ownership
-- exists-check as defense in depth behind the composite FK (CB-02/RC-01).
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.habits to authenticated;
grant select, insert, update, delete on public.habit_schedule_history to authenticated;
grant select, insert, update, delete on public.habit_entries to authenticated;
grant usage, select on sequence public.habit_entries_id_seq to authenticated;
-- RC-34 grant audit (profiles): authenticated may SELECT, INSERT
-- (legitimate first creation via ensure-profile / settings upsert,
-- policed by profiles_insert_guard) and UPDATE settings/display name
-- (policed by profiles_reset_guard). DELETE is revoked: no client
-- flow deletes a profile, and delete+re-insert was a generation-reset
-- bypass. The delete policy is dropped below and
-- profiles_delete_guard refuses client deletes even if a later
-- schema.sql re-run re-grants them (re-run this migration after any
-- schema.sql re-run to restore this audit state).
grant select, insert, update on public.profiles to authenticated;
revoke delete on public.profiles from authenticated;
-- Deletion markers / reset ledger: read-own only. Inserts happen only
-- via definer trigger/RPC; no client insert/update/delete, so markers
-- and reset history cannot be forged or erased (CB-05/RC-34).
grant select on public.habit_deletions to authenticated;
revoke insert, update, delete on public.habit_deletions from authenticated;
grant select on public.account_resets to authenticated;
revoke insert, update, delete on public.account_resets from authenticated;
revoke all on public.account_resets from anonymous;
revoke all on public.habits from anonymous;
revoke all on public.habit_schedule_history from anonymous;
revoke all on public.habit_deletions from anonymous;
revoke all on public.profiles from anonymous;
revoke all on public.habit_entries from anonymous;
-- Trigger functions are not client-callable (RC-18).
revoke all on function public.seed_default_habits() from public, anonymous, authenticated;
revoke all on function public.habits_record_deletion() from public, anonymous, authenticated;
revoke all on function public.habits_block_deleted() from public, anonymous, authenticated;
revoke all on function public.habit_history_continuity() from public, anonymous, authenticated;
revoke all on function public.habits_validate_schedule() from public, anonymous, authenticated;
revoke all on function public.habits_identity_immutable() from public, anonymous, authenticated;
revoke all on function public.habit_history_no_overlap() from public, anonymous, authenticated;
revoke all on function public.habits_enforce_max_active() from public, anonymous, authenticated;
revoke all on function public.habit_entries_compat() from public, anonymous, authenticated;
revoke all on function public.habit_entries_lww_guard() from public, anonymous, authenticated;

alter table public.habits enable row level security;
alter table public.habit_schedule_history enable row level security;
alter table public.habit_deletions enable row level security;
alter table public.account_resets enable row level security;
drop policy if exists "account_resets_select_own" on public.account_resets;
create policy "account_resets_select_own" on public.account_resets
  for select to authenticated using ((select auth.user_id()) = user_id);

-- Profiles policies (RC-34): own-row select/insert/update only. The
-- legacy delete-own policy from schema.sql is dropped and NOT
-- recreated; combined with the revoked DELETE grant and
-- profiles_delete_guard, client profile deletion is closed.
alter table public.profiles enable row level security;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.user_id()) = user_id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.user_id()) = user_id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.user_id()) = user_id)
  with check ((select auth.user_id()) = user_id);

drop policy if exists "habit_deletions_select_own" on public.habit_deletions;
drop policy if exists "habit_deletions_delete_own" on public.habit_deletions;
create policy "habit_deletions_select_own" on public.habit_deletions
  for select to authenticated using ((select auth.user_id()) = user_id);
-- No delete policy: markers are permanent (CB-05).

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
-- the PostgREST request settings instead.
-- Returns the canonical habit UUID: a source_key match under a different
-- UUID (two-device seed/article race) resolves to the existing habit
-- instead of a unique violation (RC-27); client remaps local ids.
-- p_allow_source_recreate is set ONLY by explicit editor/article-add
-- paths, never merge/seed/sync replay (CB-05).
drop function if exists public.upsert_habit_with_history(jsonb, jsonb);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean, text, integer);
create or replace function public.upsert_habit_with_history(
  p_habit jsonb, p_history jsonb,
  p_allow_source_recreate boolean default false,
  p_allow_pre_reset boolean default false,
  p_expected_user text default null,
  p_expected_generation integer default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_user text := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub');
  h public.habits := jsonb_populate_record(null::public.habits, p_habit);
  existing public.habits;
  open_state text;
  v_paused timestamptz;
  v_archived timestamptz;
begin
  if v_user is null or h.user_id is distinct from v_user
     or (p_expected_user is not null and p_expected_user is distinct from v_user) then
    raise exception 'habit user_id must match authenticated user';
  end if;
  -- RC-34: generation is server-validated, never device timestamps.
  if not p_allow_pre_reset and p_expected_generation is not null
     and p_expected_generation <> coalesce(
       (select reset_generation from public.profiles where user_id=v_user),0) then
    raise exception 'account_reset' using errcode = 'check_violation';
  end if;
  h.reset_generation := coalesce(
    (select reset_generation from public.profiles where user_id=v_user),0);
  if p_history is null or jsonb_typeof(p_history) <> 'array'
     or jsonb_array_length(p_history) = 0 then
    raise exception 'habit history must be a non-empty array';
  end if;
  if exists (
    select 1 from jsonb_populate_recordset(
      null::public.habit_schedule_history, p_history) r
    where r.user_id is distinct from v_user
       or r.habit_id is distinct from h.id
  ) then
    raise exception 'history rows must belong to the habit and user';
  end if;
  if (select count(*) from (
        select distinct (r->>'effective_from')
        from jsonb_array_elements(p_history) r) d)
       <> jsonb_array_length(p_history) then
    raise exception 'history effective_from values must not repeat';
  end if;

  perform pg_advisory_xact_lock(hashtext('habits-max:' || v_user));
  perform pg_advisory_xact_lock(hashtext('habit-history:' || h.id::text));

  -- Pre-reset stale definitions carry old reset_generation in payload;
  -- trigger + expected-generation check reject them (RC-34). If caller
  -- omitted expected generation, payload generation is validated by
  -- the guard trigger against current generation: force mismatch check:
  if not p_allow_pre_reset and p_expected_generation is null
     and coalesce((p_habit->>'reset_generation')::integer,0) <>
         coalesce((select reset_generation from public.profiles where user_id=v_user),0) then
    raise exception 'account_reset' using errcode = 'check_violation';
  end if;

  -- CB-05: a deleted habit UUID can never be resurrected by a stale device.
  if exists (select 1 from public.habit_deletions d
             where d.user_id = v_user and d.habit_id = h.id) then
    raise exception 'habit_deleted' using errcode = 'check_violation';
  end if;
  if p_allow_source_recreate and h.source_key is not null then
    perform set_config('healthy_habits.allow_source_recreate',
                       h.source_key, true);
  end if;
  -- RC-33/34: explicit guest import may bring pre-reset definitions.
  if p_allow_pre_reset then
    perform set_config('healthy_habits.allow_pre_reset', '1', true);
  end if;
  -- RC-35: clamp far-future device-clock stamps.
  if h.updated_at > now() then
    h.updated_at := now();
  end if;

  -- Source-key match under a different UUID: canonicalize to existing.
  if h.source_key is not null then
    select * into existing from public.habits
    where user_id = v_user and source_key = h.source_key and id <> h.id;
    if found then
      if existing.updated_at >= coalesce(h.updated_at, now()) then
        return existing.id;
      end if;
      h.id := existing.id;
      h.created_at := existing.created_at;
    end if;
  end if;

  -- Stale definition replay: a newer cloud version already exists.
  select * into existing from public.habits
  where id = h.id and user_id = v_user;
  if found and existing.updated_at > coalesce(h.updated_at, now()) then
    return existing.id;
  end if;

  -- Derive paused/archived from the open history period (single truth).
  select r.state into open_state
  from jsonb_populate_recordset(null::public.habit_schedule_history, p_history) r
  where r.effective_until is null
  order by r.effective_from desc limit 1;
  v_paused := case when open_state = 'paused'
                   then coalesce(existing.paused_at, now()) end;
  v_archived := case when open_state = 'archived'
                     then coalesce(existing.archived_at, now()) end;

  insert into public.habits
    (id, user_id, name, description, icon, color, category, source,
     source_key, schedule_days, target_per_week, time_of_day, sort_order,
     paused_at, archived_at, created_at, updated_at, reset_generation)
  values
    (coalesce(h.id, gen_random_uuid()), h.user_id, h.name,
     coalesce(h.description, ''), coalesce(h.icon, 'sparkles'),
     coalesce(h.color, 'teal'), coalesce(h.category, 'Custom'),
     coalesce(h.source, 'custom'), h.source_key,
     coalesce(h.schedule_days, '{0,1,2,3,4,5,6}'),
     coalesce(h.target_per_week, 7), h.time_of_day,
     coalesce(h.sort_order, 0), v_paused, v_archived,
     coalesce(h.created_at, now()), coalesce(h.updated_at, now()), h.reset_generation)
  on conflict (id) do update set
    name = excluded.name, description = excluded.description,
    icon = excluded.icon, color = excluded.color, category = excluded.category,
    schedule_days = excluded.schedule_days, target_per_week = excluded.target_per_week,
    time_of_day = excluded.time_of_day, sort_order = excluded.sort_order,
    paused_at = excluded.paused_at, archived_at = excluded.archived_at,
    updated_at = excluded.updated_at, reset_generation = excluded.reset_generation
  where public.habits.user_id = v_user;

  -- CB-04: update existing periods first (closes/shrinks), then insert
  -- genuinely new periods in date order. Deterministic, no self-overlap.
  update public.habit_schedule_history hh set
    effective_until = r.effective_until,
    schedule_days = r.schedule_days,
    target_per_week = r.target_per_week,
    state = r.state
  from jsonb_populate_recordset(null::public.habit_schedule_history, p_history) r
  where hh.user_id = v_user and hh.habit_id = h.id
    and hh.effective_from = r.effective_from;

  insert into public.habit_schedule_history
    (id, user_id, habit_id, effective_from, effective_until,
     schedule_days, target_per_week, state, created_at)
  select coalesce(r.id, gen_random_uuid()), v_user, h.id,
         r.effective_from, r.effective_until, r.schedule_days,
         r.target_per_week, r.state, coalesce(r.created_at, now())
  from jsonb_populate_recordset(null::public.habit_schedule_history, p_history) r
  where not exists (
    select 1 from public.habit_schedule_history hh
    where hh.user_id = v_user and hh.habit_id = h.id
      and hh.effective_from = r.effective_from)
  order by r.effective_from;

  return h.id;
end $$;
revoke all on function public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean, text, integer) from public, anonymous;
grant execute on function public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean, text, integer) to authenticated;

commit;

-- After applying: refresh the Data API schema cache (Neon console/API),
-- or PostgREST will 404 the new tables.
