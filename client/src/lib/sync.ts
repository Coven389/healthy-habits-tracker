import { neon } from "@/lib/neon";
import { HABITS, loadStore, saveStore, type Store } from "@/lib/habits";

/**
 * Sync layer between the localStorage store and Neon `habit_entries`.
 *
 * Rules:
 * - localStorage stays the instant, offline cache; the UI never waits on
 *   the network to render or toggle.
 * - On sign-in, local history merges UP (completed=true always wins, so a
 *   check-off made offline on any device is never lost), then the full
 *   account history merges back DOWN into localStorage.
 * - Individual toggles while signed in write through to Neon.
 * - Sign-out never deletes local data; the app returns to guest mode.
 * - Every function is a no-op when Neon is not configured or nobody is
 *   signed in, and failures are swallowed (logged) so sync problems can
 *   never break the tracker itself.
 */

let currentUserId: string | null = null;

export function setSyncUser(userId: string | null) {
  currentUserId = userId;
}

interface HabitEntryRow {
  habit_key: string;
  entry_date: string;
  completed: boolean;
}

const VALID_HABITS = new Set(HABITS.map((h) => h.id));

/** Push one entry to Neon (fire-and-forget from the toggle handler). */
export function pushEntry(
  entryDate: string,
  habitKey: string,
  completed: boolean,
) {
  if (!neon || !currentUserId) return;
  const userId = currentUserId;
  void neon
    .from("habit_entries")
    .upsert(
      {
        user_id: userId,
        habit_key: habitKey,
        entry_date: entryDate,
        completed,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,habit_key,entry_date" },
    )
    .then(({ error }) => {
      if (error) console.warn("Neon sync (push) failed:", error.message);
    });
}

/** Create/update the profiles row for the signed-in user. */
export async function ensureProfile(userId: string, displayName: string) {
  if (!neon) return;
  const { error } = await neon.from("profiles").upsert(
    {
      user_id: userId,
      display_name: displayName,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) console.warn("Neon sync (profile) failed:", error.message);
}

/**
 * Full merge on sign-in: local completed entries go up, then everything
 * from the account comes down and is OR-merged into localStorage.
 */
export async function mergeOnSignIn(userId: string): Promise<void> {
  if (!neon) return;
  try {
    const local = loadStore();

    const rows: Array<{
      user_id: string;
      habit_key: string;
      entry_date: string;
      completed: boolean;
    }> = [];
    for (const [entryDate, day] of Object.entries(local.days)) {
      for (const [habitKey, done] of Object.entries(day)) {
        if (done && VALID_HABITS.has(habitKey)) {
          rows.push({
            user_id: userId,
            habit_key: habitKey,
            entry_date: entryDate,
            completed: true,
          });
        }
      }
    }
    if (rows.length > 0) {
      const { error } = await neon
        .from("habit_entries")
        .upsert(rows, { onConflict: "user_id,habit_key,entry_date" });
      if (error) throw new Error(error.message);
    }

    const { data, error } = await neon
      .from("habit_entries")
      .select("habit_key, entry_date, completed");
    if (error) throw new Error(error.message);

    const merged: Store = {
      profile: local.profile,
      days: { ...local.days },
    };
    for (const row of (data ?? []) as HabitEntryRow[]) {
      if (!VALID_HABITS.has(row.habit_key)) continue;
      const day = { ...(merged.days[row.entry_date] ?? {}) };
      // completed=true wins in both directions during the sign-in merge.
      day[row.habit_key] = Boolean(day[row.habit_key] || row.completed);
      merged.days[row.entry_date] = day;
    }
    saveStore(merged);
  } catch (err) {
    console.warn("Neon sync (merge) failed:", err);
  }
}
