-- FUTURE migration: admin-managed account-data deletion.
--
-- DO NOT APPLY as part of Phase 1. This file is deliberately separate
-- from migration-phase1.sql so the rehearsed Phase 1 migration hash
-- does not change. Applying it needs its own review, rehearsal,
-- Niyi + adult-admin authorization, and a verified target.
--
-- Why admin-managed: habit_deletions and account_resets are
-- select-only for client roles and profile DELETE is revoked
-- (RC-34), so a browser client cannot erase an account by design.
-- This function must never be executable by anonymous/authenticated.
-- The adult admin runs it from the Neon SQL editor / an owner
-- connection after verifying the requester (see
-- ACCOUNT_DELETION_RUNBOOK.md). It deletes only public-schema app
-- data; the Neon Auth identity (email, credentials, provider links,
-- sessions) lives outside public and must be deleted/disabled by the
-- adult admin in Neon Auth as part of the same procedure, otherwise
-- the person could sign in again and a fresh profile would be
-- created.
--
-- Confirmation is an explicit typed string to prevent accidental
-- calls: p_confirmation must equal 'DELETE:' || p_user_id.

create or replace function public.delete_account_data_admin(
  p_user_id text,
  p_confirmation text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entries integer;
  v_habits integer;
  v_history integer;
  v_markers integer;
  v_resets integer;
  v_profiles integer;
begin
  if p_user_id is null or length(trim(p_user_id)) = 0 then
    raise exception 'user id required' using errcode = 'check_violation';
  end if;
  if p_confirmation is distinct from ('DELETE:' || p_user_id) then
    raise exception 'deletion confirmation mismatch'
      using errcode = 'check_violation';
  end if;

  -- Serialize against reset / habit writes for this account.
  perform pg_advisory_xact_lock(hashtext('habits-max:' || p_user_id));

  select count(*) into v_history
    from public.habit_schedule_history where user_id = p_user_id;

  delete from public.habit_entries where user_id = p_user_id;
  get diagnostics v_entries = row_count;

  -- Deleting habits cascade-deletes schedule history and (via the
  -- CB-05 trigger) writes deletion markers; markers are removed
  -- below because the whole account is being erased.
  delete from public.habits where user_id = p_user_id;
  get diagnostics v_habits = row_count;

  delete from public.habit_deletions where user_id = p_user_id;
  get diagnostics v_markers = row_count;

  delete from public.account_resets where user_id = p_user_id;
  get diagnostics v_resets = row_count;

  -- Profile last: profiles_delete_guard permits non-client roles.
  delete from public.profiles where user_id = p_user_id;
  get diagnostics v_profiles = row_count;

  return jsonb_build_object(
    'user_id', p_user_id,
    'habit_entries_deleted', v_entries,
    'habits_deleted', v_habits,
    'schedule_history_deleted', v_history,
    'deletion_markers_deleted', v_markers,
    'account_resets_deleted', v_resets,
    'profiles_deleted', v_profiles,
    'auth_identity_deleted', false,
    'note', 'Neon Auth identity must be deleted/disabled separately by the adult admin'
  );
end $$;

revoke all on function public.delete_account_data_admin(text, text)
  from public, anonymous, authenticated;
