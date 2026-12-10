/**
 * Local data layer for the repaired Healthy Habits Tracker.
 *
 * The original app used an Express server + PostgreSQL + Replit Auth, none of
 * which can run on Cloudflare static assets, and the server code is missing
 * from the repo. This module replaces that layer with localStorage so the
 * website works as a static Cloudflare deployment.
 *
 * IMPORTANT: all data stays in this browser on this device. There is no
 * account, no password, and nothing is sent to a server. Clearing browser
 * site data deletes the history. If real accounts / cross-device sync are
 * wanted later, swap this module for Supabase Auth + Postgres calls behind
 * the same function signatures.
 */

export interface Habit {
  id: string;
  title: string;
  description: string;
  /** Suggested time of day, shown on the Schedule page. */
  time: string;
  category: string;
}

export const HABITS: Habit[] = [
  {
    id: "water",
    title: "Drink water",
    description: "Have a full glass of water to stay hydrated.",
    time: "08:00",
    category: "Body",
  },
  {
    id: "move",
    title: "Move your body",
    description: "Walk, stretch, dance, or exercise for at least 20 minutes.",
    time: "09:00",
    category: "Body",
  },
  {
    id: "healthy-meal",
    title: "Eat something healthy",
    description: "Include fruit or vegetables in at least one meal.",
    time: "12:30",
    category: "Food",
  },
  {
    id: "fresh-air",
    title: "Get fresh air & sunlight",
    description: "Spend a few minutes outside, even a short walk counts.",
    time: "15:00",
    category: "Mind",
  },
  {
    id: "learn",
    title: "Learn something new",
    description: "Read, practise a skill, or watch something educational.",
    time: "17:00",
    category: "Mind",
  },
  {
    id: "kindness",
    title: "Do something kind",
    description: "Help someone, say thank you, or send an encouraging message.",
    time: "18:30",
    category: "Heart",
  },
  {
    id: "sleep",
    title: "Wind down for sleep",
    description: "Screens off and lights low at least 30 minutes before bed.",
    time: "21:30",
    category: "Rest",
  },
];

export interface Profile {
  firstName: string;
}

/** habitId -> done, for one calendar day. */
export type DayRecord = Record<string, boolean>;

export interface Store {
  profile: Profile | null;
  days: Record<string, DayRecord>;
}

const STORAGE_KEY = "healthy-habits-tracker:v1";
export const STORE_EVENT = "healthy-habits-tracker:changed";

const emptyStore: Store = { profile: null, days: {} };

export function loadStore(): Store {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...emptyStore };
    const parsed = JSON.parse(raw) as Partial<Store>;
    return {
      profile: parsed.profile ?? null,
      days: parsed.days ?? {},
    };
  } catch {
    return { ...emptyStore };
  }
}

export function saveStore(store: Store) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage full/blocked: keep the in-memory state usable for this session.
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}

/** Local-timezone YYYY-MM-DD key, offset by whole days from today. */
export function dateKey(offsetDays = 0, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function dayCount(store: Store, key: string): number {
  const day = store.days[key];
  if (!day) return 0;
  return HABITS.filter((h) => day[h.id]).length;
}

/**
 * Current streak: consecutive days (ending today, or yesterday if today has
 * nothing checked yet) with at least one habit completed.
 */
export function currentStreak(store: Store): number {
  let offset = dayCount(store, dateKey(0)) > 0 ? 0 : -1;
  let streak = 0;
  while (dayCount(store, dateKey(offset)) > 0) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

export function bestStreak(store: Store): number {
  const keys = Object.keys(store.days)
    .filter((k) => dayCount(store, k) > 0)
    .sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const key of keys) {
    const prevKey = dateKey(-1, new Date(`${key}T12:00:00`));
    run = prev === prevKey ? run + 1 : 1;
    best = Math.max(best, run);
    prev = key;
  }
  return best;
}

export function totalCheckIns(store: Store): number {
  return Object.keys(store.days).reduce(
    (sum, key) => sum + dayCount(store, key),
    0,
  );
}

/** Completion percentage over the last `days` days (including today). */
export function completionRate(store: Store, days: number): number {
  let done = 0;
  for (let i = 0; i < days; i += 1) done += dayCount(store, dateKey(-i));
  return Math.round((done / (days * HABITS.length)) * 100);
}

export function encouragement(done: number): string {
  if (done === 0) return "A fresh day — tick off your first habit to get going.";
  if (done <= 2) return "Good start! Small steps build strong habits.";
  if (done <= 4) return "You're over halfway — keep the momentum going.";
  if (done < HABITS.length) return "Almost there — just a little more today.";
  return "All 7 habits done. Amazing day — well done!";
}
