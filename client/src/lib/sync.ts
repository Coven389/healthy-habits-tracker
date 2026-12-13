import { neon } from "@/lib/neon";
import {
  MAX_ACTIVE_HABITS,
  currentPeriod,
  isActive,
  loadStore,
  normalizeName,
  saveStore,
  setStoreNamespace,
  type HabitDef,
  type SchedulePeriod,
  type Settings,
  type Store,
} from "@/lib/habits";
import { deviceTimezone } from "@/lib/dates";
import { filterDeletedElsewhere, planMerge } from "@/lib/merge";

/**
 * Sync layer: localStorage (guest + per-account namespaces, RC-07) <-> Neon.
 * - UI never waits on network; toggles/CRUD write through fire-and-forget.
 * - Sign-in merge: sourceKey matches merge automatically; ambiguous
 *   name-only custom matches ask the user (RC-06); max-20 overflow is kept
 *   durably and retried; entries OR-merge (completed=true wins).
 * - Habit definitions: last-write-wins by updatedAt; tombstones propagate
 *   permanent deletions; synced-but-absent habits were deleted elsewhere.
 * - Entries dual-write habit_key for default habits (old-client compat).
 */

let currentUserId: string | null = null;

export function setSyncUser(userId: string | null) {
  currentUserId = userId;
  if (!userId) setStoreNamespace(null); // sign-out returns to guest cache
}

interface HabitRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  icon: string;
  color: HabitDef["color"];
  category: HabitDef["category"];
  source: HabitDef["source"];
  source_key: string | null;
  schedule_days: number[];
  target_per_week: number;
  time_of_day: string | null;
  sort_order: number;
  paused_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}
interface HistoryRow {
  user_id: string;
  habit_id: string;
  effective_from: string;
  effective_until: string | null;
  schedule_days: number[];
  target_per_week: number;
  state: SchedulePeriod["state"];
}

function habitToRow(habit: HabitDef, userId: string): HabitRow {
  const period = currentPeriod(habit);
  return {
    id: habit.id,
    user_id: userId,
    name: habit.name,
    description: habit.description,
    icon: habit.icon,
    color: habit.color,
    category: habit.category,
    source: habit.source,
    source_key: habit.sourceKey,
    schedule_days: period.scheduleDays,
    target_per_week: period.targetPerWeek,
    time_of_day: habit.timeOfDay,
    sort_order: habit.sortOrder,
    paused_at: period.state === "paused" ? new Date().toISOString() : null,
    archived_at: period.state === "archived" ? new Date().toISOString() : null,
    created_at: `${habit.createdDate}T12:00:00Z`,
    updated_at: habit.updatedAt,
  };
}

function rowToHabit(row: HabitRow, history: HistoryRow[]): HabitDef {
  const periods: SchedulePeriod[] = history
    .filter((h) => h.habit_id === row.id)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from))
    .map((h) => ({
      effectiveFrom: h.effective_from,
      effectiveUntil: h.effective_until,
      scheduleDays: h.schedule_days,
      targetPerWeek: h.target_per_week,
      state: h.state,
    }));
  if (periods.length === 0) {
    periods.push({
      effectiveFrom: row.created_at.slice(0, 10),
      effectiveUntil: null,
      scheduleDays: row.schedule_days,
      targetPerWeek: row.target_per_week,
      state: row.archived_at ? "archived" : row.paused_at ? "paused" : "active",
    });
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    category: row.category,
    source: row.source,
    sourceKey: row.source_key,
    timeOfDay: row.time_of_day?.slice(0, 5) ?? null,
    sortOrder: row.sort_order,
    createdDate: row.created_at.slice(0, 10),
    updatedAt: row.updated_at,
    history: periods,
  };
}

async function pushHabitRows(habit: HabitDef, userId: string): Promise<void> {
  if (!neon) return;
  const historyRows: HistoryRow[] = habit.history.map((p) => ({
    user_id: userId,
    habit_id: habit.id,
    effective_from: p.effectiveFrom,
    effective_until: p.effectiveUntil,
    schedule_days: p.scheduleDays,
    target_per_week: p.targetPerWeek,
    state: p.state,
  }));
  // RC-17: single RPC = one Postgres transaction for habit + history.
  const { error } = await neon.rpc("upsert_habit_with_history", {
    p_habit: habitToRow(habit, userId),
    p_history: historyRows,
  });
  if (error) throw new Error(error.message);
}

/** Fire-and-forget habit create/update while signed in. */
export function pushHabit(habit: HabitDef) {
  if (!neon || !currentUserId) return;
  const userId = currentUserId;
  void pushHabitRows(habit, userId).catch((err) =>
    console.warn("Neon sync (habit) failed:", err),
  );
}

export function pushDeleteHabit(habitId: string) {
  if (!neon || !currentUserId) return;
  void neon
    .from("habits")
    .delete()
    .eq("id", habitId)
    .then(({ error }) => {
      if (error) console.warn("Neon sync (delete habit) failed:", error.message);
    });
}

export function pushSettings(settings: Settings) {
  if (!neon || !currentUserId) return;
  void neon
    .from("profiles")
    .upsert(
      {
        user_id: currentUserId,
        week_start: settings.weekStart,
        daily_goal: settings.dailyGoal,
        timezone: settings.timezone ?? deviceTimezone(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    )
    .then(({ error }) => {
      if (error) console.warn("Neon sync (settings) failed:", error.message);
    });
}

/** Push one entry (dual-writes habit_key for defaults, CB-03). */
export function pushEntry(entryDate: string, habitId: string, completed: boolean) {
  if (!neon || !currentUserId) return;
  const habit = loadStore().habits.find((h) => h.id === habitId);
  // Guest-legacy default ids are not UUIDs; only push synced habits.
  if (!habit || !/^[0-9a-f-]{36}$/i.test(habitId)) return;
  void neon
    .from("habit_entries")
    .upsert(
      {
        user_id: currentUserId,
        habit_id: habitId,
        habit_key: habit.source === "default" ? habit.sourceKey : null,
        entry_date: entryDate,
        completed,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,habit_id,entry_date" },
    )
    .then(({ error }) => {
      if (error) console.warn("Neon sync (push) failed:", error.message);
    });
}

export async function ensureProfile(userId: string, displayName: string) {
  if (!neon) return;
  const { error } = await neon.from("profiles").upsert(
    { user_id: userId, display_name: displayName, updated_at: new Date().toISOString() },
    { onConflict: "user_id" },
  );
  if (error) console.warn("Neon sync (profile) failed:", error.message);
}

function remapDays(store: Store, idMap: Map<string, string>): Store["days"] {
  const days: Store["days"] = {};
  for (const [date, day] of Object.entries(store.days)) {
    const next: Record<string, boolean> = {};
    for (const [habitId, done] of Object.entries(day)) {
      const mapped = idMap.get(habitId) ?? habitId;
      next[mapped] = Boolean(next[mapped] || done);
    }
    days[date] = next;
  }
  return days;
}

/** Full merge on sign-in. See header for rules. */
export async function mergeOnSignIn(userId: string): Promise<void> {
  if (!neon) return;
  try {
    const guest = loadStore(null);
    const alreadyMerged = guest.mergedIntoUserIds.includes(userId);
    const account = loadStore(userId);
    // First merge for this account imports guest data; later sign-ins use
    // the account cache only (guest data stays separate, RC-07).
    const local: Store = alreadyMerged
      ? account
      : {
          ...account,
          habits: [...account.habits],
          days: { ...account.days },
          settings: account.habits.length > 7 ? account.settings : guest.settings,
          profile: account.profile ?? guest.profile,
        };
    if (!alreadyMerged) {
      for (const h of guest.habits) {
        if (!local.habits.some((x) => x.id === h.id)) local.habits.push(h);
      }
      for (const [date, day] of Object.entries(guest.days)) {
        local.days[date] = { ...(local.days[date] ?? {}), ...day };
        for (const [id, done] of Object.entries(day)) {
          if (done) local.days[date][id] = true;
        }
      }
    }

    const [habitsRes, historyRes, entriesRes, profileRes] = await Promise.all([
      neon.from("habits").select("*"),
      neon.from("habit_schedule_history").select("*"),
      neon.from("habit_entries").select("habit_id, habit_key, entry_date, completed"),
      neon.from("profiles").select("*").eq("user_id", userId),
    ]);
    for (const res of [habitsRes, historyRes, entriesRes, profileRes]) {
      if (res.error) throw new Error(res.error.message);
    }
    const cloudHabits = ((habitsRes.data ?? []) as HabitRow[]).map((row) =>
      rowToHabit(row, (historyRes.data ?? []) as HistoryRow[]),
    );

    // Tombstones: propagate permanent deletions, then forget them.
    for (const tomb of local.tombstones) {
      await neon.from("habits").delete().eq("id", tomb.habitId);
    }
    const tombstoned = new Set(local.tombstones.map((t) => t.habitId));
    const cloud = cloudHabits.filter((h) => !tombstoned.has(h.id));

    const plan = planMerge(
      filterDeletedElsewhere(
        local.habits.filter((h) => !tombstoned.has(h.id)),
        cloud,
        local.syncedHabitIds,
      ),
      cloud,
    );
    const idMap = new Map(plan.matched);

    // Create unmatched local habits in the cloud (client UUIDs preserved;
    // legacy default ids get fresh UUIDs via sourceKey match above — if a
    // default somehow isn't seeded, create with a new UUID and remap).
    const created: HabitDef[] = [];
    for (const habit of plan.create) {
      const isUuid = /^[0-9a-f-]{36}$/i.test(habit.id);
      const toCreate = isUuid
        ? habit
        : { ...habit, id: crypto.randomUUID() };
      await pushHabitRows(toCreate, userId);
      idMap.set(habit.id, toCreate.id);
      created.push(toCreate);
    }

    // Definition LWW for matched habits.
    const finalHabits: HabitDef[] = [];
    for (const cloudHabit of cloud) {
      const localMatch = local.habits.find(
        (h) => idMap.get(h.id) === cloudHabit.id,
      );
      if (localMatch && localMatch.updatedAt > cloudHabit.updatedAt) {
        const winner = { ...localMatch, id: cloudHabit.id };
        await pushHabitRows(winner, userId);
        finalHabits.push(winner);
      } else {
        finalHabits.push(cloudHabit);
      }
    }
    finalHabits.push(...created);
    // Ambiguous + overflow habits stay local-only until resolved/retried.
    const localOnly = [
      ...plan.ambiguous.map((a) => a.local),
      ...plan.overflow,
    ];
    for (const h of localOnly) {
      if (!finalHabits.some((x) => x.id === h.id)) finalHabits.push(h);
    }

    let days = remapDays(local, idMap);

    // Push completed entries up (OR rule), skipping local-only habits.
    const localOnlyIds = new Set(localOnly.map((h) => h.id));
    const habitById = new Map(finalHabits.map((h) => [h.id, h]));
    const rows = [];
    for (const [entryDate, day] of Object.entries(days)) {
      for (const [habitId, done] of Object.entries(day)) {
        if (!done || localOnlyIds.has(habitId)) continue;
        const habit = habitById.get(habitId);
        if (!habit || !/^[0-9a-f-]{36}$/i.test(habitId)) continue;
        rows.push({
          user_id: userId,
          habit_id: habitId,
          habit_key: habit.source === "default" ? habit.sourceKey : null,
          entry_date: entryDate,
          completed: true,
        });
      }
    }
    if (rows.length > 0) {
      const { error } = await neon
        .from("habit_entries")
        .upsert(rows, { onConflict: "user_id,habit_id,entry_date" });
      if (error) throw new Error(error.message);
    }

    // Pull cloud entries down (OR merge).
    for (const row of (entriesRes.data ?? []) as Array<{
      habit_id: string;
      entry_date: string;
      completed: boolean;
    }>) {
      const day = { ...(days[row.entry_date] ?? {}) };
      day[row.habit_id] = Boolean(day[row.habit_id] || row.completed);
      days = { ...days, [row.entry_date]: day };
    }

    // Settings: cloud profile wins when present.
    const profile = (profileRes.data ?? [])[0] as
      | { week_start?: number; daily_goal?: number | null; timezone?: string | null }
      | undefined;
    const settings: Settings = profile
      ? {
          weekStart: profile.week_start ?? 1,
          dailyGoal: profile.daily_goal ?? null,
          timezone: profile.timezone ?? deviceTimezone(),
        }
      : { ...local.settings, timezone: deviceTimezone() };
    if (!profile) pushSettings(settings);

    const merged: Store = {
      ...local,
      habits: finalHabits.sort((a, b) => a.sortOrder - b.sortOrder),
      days,
      settings,
      overflowHabits: plan.overflow,
      pendingMergeDecisions: plan.ambiguous.map((a) => ({
        localHabitId: a.local.id,
        cloudHabitId: a.cloud.id,
        name: a.local.name,
      })),
      tombstones: [],
      syncedHabitIds: finalHabits
        .filter((h) => !localOnlyIds.has(h.id))
        .map((h) => h.id),
    };
    saveStore(merged, userId);
    if (!alreadyMerged) {
      saveStore(
        { ...guest, mergedIntoUserIds: [...guest.mergedIntoUserIds, userId] },
        null,
      );
    }
    setStoreNamespace(userId);
  } catch (err) {
    console.warn("Neon sync (merge) failed:", err);
    // Still switch to the account cache so the user sees their account data.
    setStoreNamespace(userId);
  }
}

/** Resolve an ambiguous merge: merge into cloud habit, or keep separate. */
export async function resolveMergeDecision(
  localHabitId: string,
  merge: boolean,
): Promise<void> {
  const store = loadStore();
  const decision = store.pendingMergeDecisions.find(
    (d) => d.localHabitId === localHabitId,
  );
  if (!decision) return;
  let next: Store = {
    ...store,
    pendingMergeDecisions: store.pendingMergeDecisions.filter(
      (d) => d.localHabitId !== localHabitId,
    ),
  };
  if (merge) {
    const idMap = new Map([[localHabitId, decision.cloudHabitId]]);
    next = {
      ...next,
      habits: next.habits.filter((h) => h.id !== localHabitId),
      days: remapDays(next, idMap),
    };
    saveStore(next);
    // Push merged entries up.
    for (const [date, day] of Object.entries(next.days)) {
      if (day[decision.cloudHabitId]) pushEntry(date, decision.cloudHabitId, true);
    }
  } else {
    const habit = next.habits.find((h) => h.id === localHabitId);
    saveStore(next);
    if (habit && currentUserId) {
      await pushHabitRows(habit, currentUserId).catch((err) =>
        console.warn("Neon sync (keep separate) failed:", err),
      );
      for (const [date, day] of Object.entries(next.days)) {
        if (day[habit.id]) pushEntry(date, habit.id, true);
      }
    }
  }
}
