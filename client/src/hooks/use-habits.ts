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
  RESET_IN_PROGRESS_MESSAGE,
  SYNC_EVENT,
  currentSyncUser,
  isResetInProgress,
  mergeOnSignIn,
  pendingSyncCount,
  pushDeleteHabit,
  pushEntry,
  pushHabit,
  pushReset,
  pushSettings,
  resolveMergeDecision,
  retryOverflow,
} from "@/lib/sync";
import { clearStoreNamespace } from "@/lib/habits";
import { nextStamp } from "@/lib/merge";
import { clearQueue } from "@/lib/sync-queue";
import { clearGuestArticleState } from "@/lib/articles";

/** React binding for the v2 localStorage store + Phase 1 habit CRUD. */
export function useHabits() {
  const [store, setStore] = useState<Store>(() => loadStore());
  // RC-34B: reset-in-progress pauses habit/entry/settings changes.
  const [resetInProgress, setResetInProgress] = useState<boolean>(() =>
    isResetInProgress(),
  );

  useEffect(() => {
    const refresh = () => {
      setStore(loadStore());
      setResetInProgress(isResetInProgress());
    };
    window.addEventListener(STORE_EVENT, refresh);
    window.addEventListener(SYNC_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STORE_EVENT, refresh);
      window.removeEventListener(SYNC_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  /** Error message when a mutation must wait for the reset, else null. */
  const resetBlock = useCallback(
    (): string | null =>
      isResetInProgress() ? RESET_IN_PROGRESS_MESSAGE : null,
    [],
  );

  const update = useCallback((mutate: (draft: Store) => Store) => {
    const next = mutate(loadStore());
    saveStore(next);
    setStore(next);
    return next;
  }, []);

  const toggleHabit = useCallback(
    (habitId: string, key: string = dateKey(0)) => {
      if (resetBlock()) return; // RC-34B: paused until reset finishes
      const current = loadStore();
      const nextValue = !current.days[key]?.[habitId];
      // RC-35: monotonic stamp — uncheck beats the check it undoes
      // even if the device clock moved backwards.
      const stamp = nextStamp(current.entryUpdatedAt[key]?.[habitId]);
      update((draft) => {
        const day = { ...(draft.days[key] ?? {}) };
        day[habitId] = nextValue;
        return {
          ...draft,
          days: { ...draft.days, [key]: day },
          entryUpdatedAt: {
            ...draft.entryUpdatedAt,
            [key]: { ...(draft.entryUpdatedAt[key] ?? {}), [habitId]: stamp },
          },
        };
      });
      pushEntry(key, habitId, nextValue, stamp);
    },
    [update, resetBlock],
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

  /**
   * RC-34: "Clear this device's cache" — removes ONLY this device's
   * local copy. Account data in the cloud is untouched and downloads
   * again. Refuses while unsynced changes are queued, so clearing can
   * never silently discard them (RC-36). Returns an error or null.
   */
  const clearDeviceCache = useCallback((): string | null => {
    const userId = currentSyncUser();
    if (!userId) {
      return "Guest history lives only on this device — use delete guest history instead.";
    }
    if (pendingSyncCount(userId) > 0) {
      return "You have unsynced changes. Let sync finish (check the sync status), then clear the cache.";
    }
    clearStoreNamespace(userId);
    clearQueue(userId);
    setStore(loadStore(userId));
    void mergeOnSignIn(userId); // re-download account data
    return null;
  }, []);

  /**
   * RC-34/34B: "Reset account history" — cross-device. Online is
   * preferred: enqueueing flushes immediately and the local namespace
   * is replaced only when the server acks. Offline, the reset stays
   * durably queued, the namespace is NOT cleared (offline changes are
   * not discarded before the reset runs), and habit/entry/settings
   * changes pause until it finishes. Guest: local delete only.
   */
  const resetAccountHistory = useCallback(():
    | "online"
    | "queued-offline"
    | "already-pending"
    | "guest" => {
    const userId = currentSyncUser();
    if (userId) {
      if (isResetInProgress(userId)) return "already-pending";
      const resetAt = new Date().toISOString();
      if (!pushReset(resetAt)) return "already-pending";
      setResetInProgress(true);
      return typeof navigator !== "undefined" && !navigator.onLine
        ? "queued-offline"
        : "online";
    }
    clearStoreNamespace(null);
    clearGuestArticleState();
    try {
      window.localStorage.removeItem("healthy-habits-tracker:v1");
    } catch {
      // ignore
    }
    setStore(loadStore(null));
    return "guest";
  }, []);

  /** Returns an error message, or null on success. */
  const addHabit = useCallback(
    (habit: HabitDef): string | null => {
      const blocked = resetBlock();
      if (blocked) return blocked;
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
      // Explicit add (editor/article) may re-create a deleted source_key.
      pushHabit(withOrder, { allowSourceRecreate: true });
      return null;
    },
    [update, resetBlock],
  );

  const updateHabit = useCallback(
    (habit: HabitDef): string | null => {
      const blocked = resetBlock();
      if (blocked) return blocked;
      const next = { ...habit, updatedAt: nextStamp(habit.updatedAt) };
      update((draft) => ({
        ...draft,
        habits: draft.habits.map((h) => (h.id === next.id ? next : h)),
      }));
      pushHabit(next);
      return null;
    },
    [update, resetBlock],
  );

  /** Pause / archive / restore (effective today; history preserved). */
  const setHabitState = useCallback(
    (habitId: string, state: HabitState): string | null => {
      const blocked = resetBlock();
      if (blocked) return blocked;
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
      if (state !== "active") retryOverflow();
      return null;
    },
    [update, resetBlock],
  );

  /** Permanent delete — only from archived (enforced in UI + here). */
  const deleteHabit = useCallback(
    (habitId: string): string | null => {
      const blocked = resetBlock();
      if (blocked) return blocked;
      const current = loadStore();
      const habit = current.habits.find((h) => h.id === habitId);
      if (!habit) return "Habit not found.";
      if (habitState(habit) !== "archived") {
        return "Archive the habit first, then delete it from Archived.";
      }
      update((draft) => {
        const days = { ...draft.days };
        const entryUpdatedAt = { ...draft.entryUpdatedAt };
        for (const [date, day] of Object.entries(days)) {
          if (habitId in day) {
            const next = { ...day };
            delete next[habitId];
            days[date] = next;
          }
          if (entryUpdatedAt[date]?.[habitId]) {
            const next = { ...entryUpdatedAt[date] };
            delete next[habitId];
            entryUpdatedAt[date] = next;
          }
        }
        return {
          ...draft,
          habits: draft.habits.filter((h) => h.id !== habitId),
          days,
          entryUpdatedAt,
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
    [update, resetBlock],
  );

  const updateSettings = useCallback(
    (settings: Settings): string | null => {
      const blocked = resetBlock();
      if (blocked) return blocked;
      const stamp = nextStamp(loadStore().settingsUpdatedAt);
      update((draft) => ({ ...draft, settings, settingsUpdatedAt: stamp }));
      pushSettings(settings, stamp);
      return null;
    },
    [update, resetBlock],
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
    resetInProgress,
    toggleHabit,
    setProfile,
    clearProfile,
    clearDeviceCache,
    resetAccountHistory,
    addHabit,
    updateHabit,
    setHabitState,
    deleteHabit,
    updateSettings,
    resolveDecision,
  };
}
