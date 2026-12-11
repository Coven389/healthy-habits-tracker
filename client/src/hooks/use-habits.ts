import { useCallback, useEffect, useState } from "react";
import {
  STORE_EVENT,
  dateKey,
  loadStore,
  saveStore,
  type Store,
} from "@/lib/habits";
import { pushEntry } from "@/lib/sync";

/** React binding for the localStorage store in lib/habits.ts. */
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
  }, []);

  const toggleHabit = useCallback(
    (habitId: string, key: string = dateKey(0)) => {
      const nextValue = !loadStore().days[key]?.[habitId];
      update((draft) => {
        const day = { ...(draft.days[key] ?? {}) };
        day[habitId] = nextValue;
        return { ...draft, days: { ...draft.days, [key]: day } };
      });
      // Write through to Neon when signed in; no-op in guest mode.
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
    // "Sign out" only forgets the local name; habit history stays on device.
    update((draft) => ({ ...draft, profile: null }));
  }, [update]);

  const resetAllData = useCallback(() => {
    update((draft) => ({ profile: draft.profile, days: {} }));
  }, [update]);

  return { store, toggleHabit, setProfile, clearProfile, resetAllData };
}
