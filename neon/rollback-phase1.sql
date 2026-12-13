-- Phase 1 rollback. PREFERRED rollback is application-only: redeploy the
-- previous client and RETAIN this additive schema (no data loss, CB-03).
--
-- This destructive script is ONLY for disposable rehearsal environments
-- (RC-29). It refuses unless the operator explicitly sets
--   set healthy_habits.allow_destructive_rollback = 'disposable';
-- in the same session, and refuses if ANY Phase 1 data would be lost:
-- custom/article habits, customized defaults, custom entries, schedule
-- history changes, non-default settings, or deletion markers.
-- Export first (Dashboard data export) and get explicit approval before
-- forcing anything. Production recovery = app rollback, never this script.
begin;
-- Re-run after a successful rollback is a clean no-op (RC-29).
do $$
begin
  if to_regclass('public.habits') is null then
    raise notice 'Phase 1 schema already absent; nothing to roll back';
  end if;
end $$;
lock table public.profiles, public.habit_entries in access exclusive mode;
do $$
declare
  custom_habits integer;
  customized_defaults integer;
  custom_entries integer;
  history_changes integer;
  nondefault_settings integer;
  markers integer;
begin
  if to_regclass('public.habits') is null then
    return;
  end if;
  lock table public.habits, public.habit_schedule_history, public.habit_deletions, public.account_resets
    in access exclusive mode;
  if coalesce(current_setting('healthy_habits.allow_destructive_rollback', true), '')
       <> 'disposable' then
    raise exception
      'destructive rollback refused: disposable-environment confirmation not set (RC-29); production recovery is app rollback retaining the additive schema';
  end if;
  select count(*) into custom_habits
  from public.habits where source <> 'default';
  select count(*) into customized_defaults
  from public.habits h
  where h.source = 'default'
    and (h.schedule_days <> '{0,1,2,3,4,5,6}'::smallint[]
         or h.target_per_week <> 7
         or h.name not in ('Drink water','Move your body','Eat something healthy',
             'Get fresh air & sunlight','Learn something new','Do something kind',
             'Wind down for sleep')
         or h.paused_at is not null or h.archived_at is not null
         or (select count(*) from public.habit_schedule_history hh
             where hh.habit_id = h.id) > 1);
  select count(*) into custom_entries
  from public.habit_entries where habit_key is null;
  select count(*) into history_changes
  from public.habit_schedule_history where effective_until is not null;
  select count(*) into nondefault_settings
  from public.profiles
  where week_start <> 1 or daily_goal is not null or timezone is not null;
  select count(*) into markers from public.habit_deletions;
  -- RC-34: a recorded account reset is Phase 1 data too.
  select markers + count(*) into markers from public.profiles
  where reset_generation > 0;
  if custom_habits + customized_defaults + custom_entries
       + history_changes + nondefault_settings + markers > 0 then
    raise exception
      'rollback refused: Phase 1 data would be destroyed (custom habits %, customized defaults %, custom entries %, closed history periods %, non-default settings %, deletion markers %); export and approve first',
      custom_habits, customized_defaults, custom_entries,
      history_changes, nondefault_settings, markers;
  end if;
end $$;

-- Restore original entry RLS policies BEFORE dropping habit_id (RC-29:
-- Phase 1 insert/update policies reference habit_id).
drop policy if exists "habit_entries_select_own" on public.habit_entries;
drop policy if exists "habit_entries_insert_own" on public.habit_entries;
drop policy if exists "habit_entries_update_own" on public.habit_entries;
drop policy if exists "habit_entries_delete_own" on public.habit_entries;
create policy "habit_entries_select_own" on public.habit_entries
  for select to authenticated using ((select auth.user_id()) = user_id);
create policy "habit_entries_insert_own" on public.habit_entries
  for insert to authenticated with check ((select auth.user_id()) = user_id);
create policy "habit_entries_update_own" on public.habit_entries
  for update to authenticated
  using ((select auth.user_id()) = user_id)
  with check ((select auth.user_id()) = user_id);
create policy "habit_entries_delete_own" on public.habit_entries
  for delete to authenticated using ((select auth.user_id()) = user_id);

drop trigger if exists habits_account_reset_guard on public.habits;
drop trigger if exists habit_entries_account_reset_guard on public.habit_entries;
drop trigger if exists profiles_reset_guard on public.profiles;
drop trigger if exists profiles_insert_guard on public.profiles;
drop trigger if exists profiles_delete_guard on public.profiles;
drop trigger if exists habits_reset_lock on public.habits;
drop trigger if exists habit_entries_reset_lock on public.habit_entries;
drop trigger if exists profiles_reset_lock on public.profiles;
drop trigger if exists profiles_reset_lock_insert on public.profiles;
-- Restore the legacy profiles grant/policy shape (schema.sql):
-- Phase 1 revoked client DELETE and dropped the delete-own policy.
grant select, insert, update, delete on public.profiles to authenticated;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using ((select auth.user_id()) = user_id);
drop trigger if exists habit_entries_compat on public.habit_entries;
drop trigger if exists habit_entries_lww_guard on public.habit_entries;
drop trigger if exists profiles_seed_default_habits on public.profiles;
drop trigger if exists habits_record_deletion on public.habits;
drop trigger if exists habits_block_deleted on public.habits;
drop trigger if exists habits_identity_immutable on public.habits;
drop trigger if exists habit_history_continuity_habits on public.habits;
drop trigger if exists habit_history_continuity_history on public.habit_schedule_history;
alter table public.habit_entries
  drop constraint if exists habit_entries_habit_owner_fk,
  drop constraint if exists habit_entries_user_habit_date_key;
alter table public.habit_entries drop column if exists habit_id;
alter table public.habit_entries drop column if exists reset_generation;
alter table public.habit_entries alter column habit_key set not null;
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.habit_entries'::regclass
                   and contype = 'c'
                   and pg_get_constraintdef(oid) ilike '%habit_key%') then
    alter table public.habit_entries
      add constraint habit_entries_habit_key_check check (habit_key in (
        'water','move','healthy-meal','fresh-air','learn','kindness','sleep'));
  end if;
end $$;
drop table if exists public.habit_schedule_history;
drop table if exists public.habit_deletions;
drop table if exists public.account_resets;
drop table if exists public.habits;
alter table public.profiles
  drop column if exists week_start,
  drop column if exists daily_goal,
  drop column if exists timezone,
  drop column if exists reset_generation,
  drop column if exists reset_at,
  drop column if exists last_reset_id,
  drop column if exists settings_reset_generation;
drop function if exists public.reset_account_history(text);
drop function if exists public.reset_account_history(text, text, integer);
drop function if exists public.seed_defaults_for_user(text);
drop function if exists public.account_reset_guard();
drop function if exists public.profiles_reset_guard();
drop function if exists public.profiles_insert_guard();
drop function if exists public.profiles_delete_guard();
drop function if exists public.account_reset_statement_lock();
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean, boolean, text, integer);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb, boolean);
drop function if exists public.upsert_habit_with_history(jsonb, jsonb);
drop function if exists public.habits_identity_immutable();
drop function if exists public.habit_entries_compat();
drop function if exists public.habit_entries_lww_guard();
drop function if exists public.seed_default_habits();
drop function if exists public.habits_enforce_max_active();
drop function if exists public.habits_record_deletion();
drop function if exists public.habits_block_deleted();
drop function if exists public.habit_history_no_overlap();
drop function if exists public.habit_history_continuity();
drop function if exists public.habits_validate_schedule();
commit;
