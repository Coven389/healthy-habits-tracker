import { useCallback, useEffect, useState } from "react";
import {
  STORE_EVENT,
  dateKey,
  loadStore,
  saveStore,
  type Store,
} from "@/lib/habits";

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
      update((draft) => {
        const day = { ...(draft.days[key] ?? {}) };
        day[habitId] = !day[habitId];
        return { ...draft, days: { ...draft.days, [key]: day } };
      });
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
