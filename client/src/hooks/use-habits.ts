import { useCallback, useEffect, useState } from "react";
import {
  MAX_ACTIVE_HABITS,
  STORE_EVENT,
  applyScheduleChange,
  canAddActive,
  defaultHabits,
  habitState,
  isActive,
  loadStore,
  saveStore,
  type HabitDef,
  type HabitState,
  type Settings,
  type Store,
} from "@/lib/habits";
import { dateKey } from "@/lib/dates";
import {
  pushDeleteHabit,
  pushEntry,
  pushHabit,
  pushSettings,
  resolveMergeDecision,
} from "@/lib/sync";

/** React binding for the v2 localStorage store + Phase 1 habit CRUD. */
export function useHabits() {
  const [store, setStore] = useState<Store>(() => loadStore());

  useEffect(() => {
    const refresh = () => setStore(loadStore());
    window.addEventListener(STORE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STORE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const update = useCallback((mutate: (draft: Store) => Store) => {
    const next = mutate(loadStore());
    saveStore(next);
    setStore(next);
    return next;
  }, []);

  const toggleHabit = useCallback(
    (habitId: string, key: string = dateKey(0)) => {
      const nextValue = !loadStore().days[key]?.[habitId];
      update((draft) => {
        const day = { ...(draft.days[key] ?? {}) };
        day[habitId] = nextValue;
        return { ...draft, days: { ...draft.days, [key]: day } };
      });
      pushEntry(key, habitId, nextValue);
    },
    [update],
  );

  const setProfile = useCallback(
    (firstName: string) => {
      update((draft) => ({ ...draft, profile: { firstName } }));
    },
    [update],
  );

  const clearProfile = useCallback(() => {
    update((draft) => ({ ...draft, profile: null }));
  }, [update]);

  const resetAllData = useCallback(() => {
    update((draft) => ({
      ...draft,
      habits: defaultHabits(),
      days: {},
      overflowHabits: [],
      pendingMergeDecisions: [],
    }));
  }, [update]);

  /** Returns an error message, or null on success. */
  const addHabit = useCallback(
    (habit: HabitDef): string | null => {
      const current = loadStore();
      if (isActive(habit) && !canAddActive(current)) {
        return `You already have ${MAX_ACTIVE_HABITS} active habits. Pause or archive one to add another.`;
      }
      if (
        habit.sourceKey &&
        current.habits.some((h) => h.sourceKey === habit.sourceKey)
      ) {
        return "That habit is already in your list.";
      }
      const withOrder = {
        ...habit,
        sortOrder:
          Math.max(0, ...current.habits.map((h) => h.sortOrder)) + 1,
      };
      update((draft) => ({ ...draft, habits: [...draft.habits, withOrder] }));
      pushHabit(withOrder);
      return null;
    },
    [update],
  );

  const updateHabit = useCallback(
    (habit: HabitDef) => {
      const next = { ...habit, updatedAt: new Date().toISOString() };
      update((draft) => ({
        ...draft,
        habits: draft.habits.map((h) => (h.id === next.id ? next : h)),
      }));
      pushHabit(next);
    },
    [update],
  );

  /** Pause / archive / restore (effective today; history preserved). */
  const setHabitState = useCallback(
    (habitId: string, state: HabitState): string | null => {
      const current = loadStore();
      const habit = current.habits.find((h) => h.id === habitId);
      if (!habit) return "Habit not found.";
      if (
        state === "active" &&
        habitState(habit) !== "active" &&
        !canAddActive(current)
      ) {
        return `You already have ${MAX_ACTIVE_HABITS} active habits. Pause or archive one first.`;
      }
      const next = applyScheduleChange(habit, { state });
      update((draft) => ({
        ...draft,
        habits: draft.habits.map((h) => (h.id === habitId ? next : h)),
        overflowHabits: draft.overflowHabits.filter((h) => h.id !== habitId),
      }));
      pushHabit(next);
      return null;
    },
    [update],
  );

  /** Permanent delete — only from archived (enforced in UI + here). */
  const deleteHabit = useCallback(
    (habitId: string): string | null => {
      const current = loadStore();
      const habit = current.habits.find((h) => h.id === habitId);
      if (!habit) return "Habit not found.";
      if (habitState(habit) !== "archived") {
        return "Archive the habit first, then delete it from Archived.";
      }
      update((draft) => {
        const days = { ...draft.days };
        for (const [date, day] of Object.entries(days)) {
          if (habitId in day) {
            const next = { ...day };
            delete next[habitId];
            days[date] = next;
          }
        }
        return {
          ...draft,
          habits: draft.habits.filter((h) => h.id !== habitId),
          days,
          tombstones: [
            ...draft.tombstones,
            { habitId, deletedAt: new Date().toISOString() },
          ],
          syncedHabitIds: draft.syncedHabitIds.filter((id) => id !== habitId),
        };
      });
      pushDeleteHabit(habitId);
      return null;
    },
    [update],
  );

  const updateSettings = useCallback(
    (settings: Settings) => {
      update((draft) => ({ ...draft, settings }));
      pushSettings(settings);
    },
    [update],
  );

  const resolveDecision = useCallback(
    async (localHabitId: string, merge: boolean) => {
      await resolveMergeDecision(localHabitId, merge);
      setStore(loadStore());
    },
    [],
  );

  return {
    store,
    toggleHabit,
    setProfile,
    clearProfile,
    resetAllData,
    addHabit,
    updateHabit,
    setHabitState,
    deleteHabit,
    updateSettings,
    resolveDecision,
  };
}
