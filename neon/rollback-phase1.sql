-- Phase 1 rollback. PREFERRED rollback is application-only: redeploy the
-- previous client and RETAIN this additive schema (no data loss, CB-03).
-- This destructive script is only for pre-launch rehearsal cleanup, and it
-- REFUSES to run if custom-habit history (habit_key is null) exists, because
-- dropping habit_id would destroy it. Export first (Dashboard data export)
-- and get explicit approval before forcing anything.
begin;
do $$
declare custom_entries integer;
begin
  select count(*) into custom_entries
  from public.habit_entries where habit_key is null;
  if custom_entries > 0 then
    raise exception
      'rollback refused: % custom-habit entries would be destroyed; export and approve first',
      custom_entries;
  end if;
end $$;

drop trigger if exists habit_entries_compat on public.habit_entries;
drop trigger if exists profiles_seed_default_habits on public.profiles;
alter table public.habit_entries
  drop constraint if exists habit_entries_habit_owner_fk,
  drop constraint if exists habit_entries_user_habit_date_key;
alter table public.habit_entries drop column if exists habit_id;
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
drop table if exists public.habits;
alter table public.profiles
  drop column if exists week_start,
  drop column if exists daily_goal,
  drop column if exists timezone;
drop function if exists public.upsert_habit_with_history(jsonb, jsonb);
drop function if exists public.habit_entries_compat();
drop function if exists public.seed_default_habits();
drop function if exists public.habits_enforce_max_active();
drop function if exists public.habit_history_no_overlap();
drop function if exists public.habits_validate_schedule();
commit;
