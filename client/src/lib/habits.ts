/**
 * Local data layer, Phase 1 (custom habits + goals + insights).
 *
 * Store v2: habit definitions are data (not code), each with an
 * effective-dated schedule/state history so editing a schedule today never
 * rewrites past streaks or percentages (CB-01). Guest data lives in its own
 * localStorage namespace; each signed-in account gets a separate namespace
 * so accounts never leak into each other on a shared device (RC-07).
 * The v1 store is read once for migration and left in place one release.
 */

import { addDays, dateKey, isDateKey, todayKey, type DateKey } from "./dates";
import { STORAGE_MEMORY_ONLY_MESSAGE } from "./sync-queue";

export { STORAGE_MEMORY_ONLY_MESSAGE };

export { dateKey };
export type { DateKey };

export const MAX_ACTIVE_HABITS = 20;
export const HABIT_COLORS = [
  "teal",
  "blue",
  "violet",
  "amber",
  "rose",
  "green",
  "slate",
] as const;
export type HabitColor = (typeof HABIT_COLORS)[number];

export const HABIT_CATEGORIES = [
  "Mindset",
  "Body",
  "Food",
  "Mind",
  "Rest",
  "Heart",
  "Custom",
] as const;
export type HabitCategory = (typeof HABIT_CATEGORIES)[number];

export type HabitState = "active" | "paused" | "archived";
export type HabitSource = "default" | "custom" | "article";

/** One effective-dated period of schedule + state (CB-01). */
export interface SchedulePeriod {
  effectiveFrom: DateKey;
  /** Exclusive end; null = current/open period. */
  effectiveUntil: DateKey | null;
  /** Weekdays 0=Sun..6=Sat, 1-7 entries, no duplicates. */
  scheduleDays: number[];
  /** 1-7; < scheduleDays.length means a flexible weekly target (RC-05). */
  targetPerWeek: number;
  state: HabitState;
}

export interface HabitDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: HabitColor;
  category: HabitCategory;
  source: HabitSource;
  /** Default key ("water"...) or article slug; null for custom. */
  sourceKey: string | null;
  /** Naive local suggestion time "HH:MM" or null. */
  timeOfDay: string | null;
  sortOrder: number;
  createdDate: DateKey;
  updatedAt: string;
  history: SchedulePeriod[];
}

/** Current (open) period of a habit. */
export function currentPeriod(habit: HabitDef): SchedulePeriod {
  return (
    habit.history.find((p) => p.effectiveUntil === null) ??
    habit.history[habit.history.length - 1]
  );
}
export function habitState(habit: HabitDef): HabitState {
  return currentPeriod(habit).state;
}
export function isActive(habit: HabitDef): boolean {
  return habitState(habit) === "active";
}

/** Period in force on a date, or null before the habit existed. */
export function periodOn(habit: HabitDef, key: DateKey): SchedulePeriod | null {
  if (key < habit.createdDate) return null;
  for (const p of habit.history) {
    if (
      key >= p.effectiveFrom &&
      (p.effectiveUntil === null || key < p.effectiveUntil)
    ) {
      return p;
    }
  }
  // Legacy gap (history starts after createdDate): earliest period applies.
  return habit.history[0] ?? null;
}

/**
 * Apply a schedule/state/target change effective today (or `from`).
 * Past periods are untouched, so historical results never change (CB-01).
 * A second change on the same day replaces that day's period.
 */
export function applyScheduleChange(
  habit: HabitDef,
  change: Partial<Pick<SchedulePeriod, "scheduleDays" | "targetPerWeek" | "state">>,
  from: DateKey = todayKey(),
): HabitDef {
  const cur = currentPeriod(habit);
  const next: SchedulePeriod = {
    effectiveFrom: from,
    effectiveUntil: null,
    scheduleDays: [...(change.scheduleDays ?? cur.scheduleDays)].sort(),
    targetPerWeek: change.targetPerWeek ?? cur.targetPerWeek,
    state: change.state ?? cur.state,
  };
  let history = habit.history.map((p) => ({ ...p }));
  if (cur.effectiveFrom === from) {
    history = history.filter((p) => p.effectiveFrom !== from);
  } else if (from > cur.effectiveFrom) {
    history = history.map((p) =>
      p.effectiveUntil === null ? { ...p, effectiveUntil: from } : p,
    );
  } else {
    // Backdated change before current period start: clamp to today semantics
    // by replacing the open period (never rewrite closed periods).
    history = history.filter((p) => p.effectiveUntil !== null);
    next.effectiveFrom = cur.effectiveFrom;
  }
  history.push(next);
  history.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return { ...habit, history, updatedAt: new Date().toISOString() };
}

export interface Profile {
  firstName: string;
}

export interface Settings {
  /** 1=Mon (default), 0=Sun, 6=Sat. */
  weekStart: number;
  /** null = daily goal off (default). */
  dailyGoal: number | null;
  timezone: string | null;
}

export type DayRecord = Record<string, boolean>;

export interface MergeDecision {
  localHabitId: string;
  cloudHabitId: string;
  name: string;
}

export interface Store {
  version: 2;
  profile: Profile | null;
  habits: HabitDef[];
  days: Record<string, DayRecord>;
  settings: Settings;
  /** Habits that could not merge/create due to max-20; durable (RC-06). */
  overflowHabits: HabitDef[];
  /** Ambiguous guest->account matches awaiting the user's choice (RC-06). */
  pendingMergeDecisions: MergeDecision[];
  /** Permanent-deletion tombstones for offline sync (RC-08). */
  tombstones: Array<{ habitId: string; deletedAt: string }>;
  /** Habit ids known to exist in the cloud (deletion-elsewhere detection). */
  syncedHabitIds: string[];
  /** Guest store only: accounts this guest data already merged into. */
  mergedIntoUserIds: string[];
  /** Per-entry mutation timestamps for LWW merge (RC-23). Parallel to days. */
  entryUpdatedAt: Record<string, Record<string, string>>;
  /** Settings mutation time for LWW vs cloud profile (RC-23/24). */
  settingsUpdatedAt: string;
  /** Account store: meaningful guest history exists on this device and
   * importing it needs explicit consent (RC-33). */
  pendingGuestImport: boolean;
  /** Fingerprint of guest history the user chose to keep separate
   * (RC-33); stored only in this account's namespace. If the guest
   * history changes, consent is asked again. */
  guestImportDeclinedFingerprint: string | null;
  /** Last account reset time seen/applied (RC-32/34). */
  resetAt: string | null;
  /** Server reset generation last seen (RC-34). */
  resetGeneration: number;
}

export const DEFAULT_SETTINGS: Settings = {
  weekStart: 1,
  dailyGoal: null,
  timezone: null,
};

const DAILY = [0, 1, 2, 3, 4, 5, 6];

function defaultHabit(
  sourceKey: string,
  name: string,
  description: string,
  icon: string,
  color: HabitColor,
  category: HabitCategory,
  timeOfDay: string,
  sortOrder: number,
  createdDate: DateKey,
): HabitDef {
  return {
    id: sourceKey,
    name,
    description,
    icon,
    color,
    category,
    source: "default",
    sourceKey,
    timeOfDay,
    sortOrder,
    createdDate,
    // RC-26: pristine generated defaults carry an epoch stamp so they can
    // never win last-write-wins over real cloud/guest definitions. Any
    // real edit re-stamps updatedAt (applyScheduleChange / updateHabit).
    updatedAt: "1970-01-01T00:00:00.000Z",
    history: [
      {
        effectiveFrom: createdDate,
        effectiveUntil: null,
        scheduleDays: [...DAILY],
        targetPerWeek: 7,
        state: "active",
      },
    ],
  };
}

/** The original seven habits, as data. Ids stay the legacy keys locally. */
export function defaultHabits(createdDate: DateKey = todayKey()): HabitDef[] {
  return [
    defaultHabit("water", "Drink water", "Have a full glass of water to stay hydrated.", "droplets", "blue", "Body", "08:00", 0, createdDate),
    defaultHabit("move", "Move your body", "Walk, stretch, dance, or exercise for at least 20 minutes.", "footprints", "green", "Body", "09:00", 1, createdDate),
    defaultHabit("healthy-meal", "Eat something healthy", "Include fruit or vegetables in at least one meal.", "salad", "green", "Food", "12:30", 2, createdDate),
    defaultHabit("fresh-air", "Get fresh air & sunlight", "Spend a few minutes outside, even a short walk counts.", "sun", "amber", "Mind", "15:00", 3, createdDate),
    defaultHabit("learn", "Learn something new", "Read, practise a skill, or watch something educational.", "book-open", "violet", "Mind", "17:00", 4, createdDate),
    defaultHabit("kindness", "Do something kind", "Help someone, say thank you, or send an encouraging message.", "heart", "rose", "Heart", "18:30", 5, createdDate),
    defaultHabit("sleep", "Wind down for sleep", "Screens off and lights low at least 30 minutes before bed.", "moon", "violet", "Rest", "21:30", 6, createdDate),
  ];
}

/** Legacy export for the public home page (names/descriptions only). */
export const HABITS = defaultHabits("2026-01-01").map((h) => ({
  id: h.id,
  title: h.name,
  description: h.description,
  time: h.timeOfDay ?? "",
  category: h.category,
}));

export function emptyStore(): Store {
  return {
    version: 2,
    profile: null,
    habits: defaultHabits(),
    days: {},
    settings: { ...DEFAULT_SETTINGS },
    overflowHabits: [],
    pendingMergeDecisions: [],
    tombstones: [],
    syncedHabitIds: [],
    mergedIntoUserIds: [],
    entryUpdatedAt: {},
    settingsUpdatedAt: "1970-01-01T00:00:00.000Z",
    pendingGuestImport: false,
    guestImportDeclinedFingerprint: null,
    resetAt: null,
    resetGeneration: 0,
  };
}

// ---------------------------------------------------------------------------
// Storage namespaces (RC-07): guest vs per-account caches.
// ---------------------------------------------------------------------------
const V1_KEY = "healthy-habits-tracker:v1";
const GUEST_KEY = "healthy-habits-tracker:v2:guest";
export const STORE_EVENT = "healthy-habits-tracker:changed";

let namespaceUserId: string | null = null;
export function setStoreNamespace(userId: string | null) {
  if (namespaceUserId === userId) return;
  namespaceUserId = userId;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(STORE_EVENT));
  }
}
export function storeNamespace(): string | null {
  return namespaceUserId;
}
export function storageKey(userId: string | null): string {
  return userId ? `healthy-habits-tracker:v2:user:${userId}` : GUEST_KEY;
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Migrate a v1 store ({profile, days}) to v2, preserving all history. */
export function migrateV1(v1: {
  profile?: Profile | null;
  days?: Record<string, DayRecord>;
}): Store {
  const days = v1.days ?? {};
  const keys = Object.keys(days).filter(isDateKey).sort();
  const created = keys[0] ?? todayKey();
  const store = emptyStore();
  store.profile = v1.profile ?? null;
  store.days = days;
  store.habits = defaultHabits(created);
  return store;
}

function normalizeStore(parsed: Partial<Store>): Store | null {
  if (!Array.isArray(parsed.habits) || typeof parsed.days !== "object" || !parsed.days) {
    return null;
  }
  const base = emptyStore();
  return {
    ...base,
    ...parsed,
    version: 2,
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    overflowHabits: parsed.overflowHabits ?? [],
    pendingMergeDecisions: parsed.pendingMergeDecisions ?? [],
    tombstones: parsed.tombstones ?? [],
    syncedHabitIds: parsed.syncedHabitIds ?? [],
    mergedIntoUserIds: parsed.mergedIntoUserIds ?? [],
    entryUpdatedAt: parsed.entryUpdatedAt ?? {},
    settingsUpdatedAt:
      parsed.settingsUpdatedAt ?? "1970-01-01T00:00:00.000Z",
    pendingGuestImport: parsed.pendingGuestImport ?? false,
    guestImportDeclinedFingerprint:
      parsed.guestImportDeclinedFingerprint ?? null,
    resetAt: parsed.resetAt ?? null,
    resetGeneration: parsed.resetGeneration ?? 0,
  };
}

// RC-38: when persisting fails (quota/blocked), the newest store is
// kept in memory only and the failure is surfaced verbatim — it must
// never read as "saved on this device", because closing the app/tab
// loses it. A later successful save clears both.
const memoryStores = new Map<string, Store>();
const storePersistenceErrors = new Map<string, string>();

export function getStorePersistenceError(
  userId: string | null = namespaceUserId,
): string | null {
  return storePersistenceErrors.get(storageKey(userId)) ?? null;
}

export function loadStore(userId: string | null = namespaceUserId): Store {
  const memory = memoryStores.get(storageKey(userId));
  if (memory) return memory;
  if (typeof window === "undefined") return emptyStore();
  const raw = readRaw(storageKey(userId));
  if (raw) {
    try {
      const store = normalizeStore(JSON.parse(raw) as Partial<Store>);
      if (store) return store;
    } catch {
      // fall through to v1 migration / empty
    }
  }
  if (!userId) {
    const v1Raw = readRaw(V1_KEY);
    if (v1Raw) {
      try {
        const store = migrateV1(JSON.parse(v1Raw));
        saveStore(store, null);
        return store;
      } catch {
        // corrupt v1: start fresh rather than crash
      }
    }
  }
  return emptyStore();
}

export function saveStore(
  store: Store,
  userId: string | null = namespaceUserId,
): boolean {
  const key = storageKey(userId);
  if (typeof window === "undefined") {
    memoryStores.set(key, store);
    storePersistenceErrors.set(key, STORAGE_MEMORY_ONLY_MESSAGE);
    return false;
  }
  let ok = true;
  try {
    window.localStorage.setItem(key, JSON.stringify(store));
    memoryStores.delete(key);
    storePersistenceErrors.delete(key);
  } catch {
    ok = false; // RC-38: memory-only; sync status shows the explicit copy
    memoryStores.set(key, store);
    storePersistenceErrors.set(key, STORAGE_MEMORY_ONLY_MESSAGE);
  }
  window.dispatchEvent(new Event(STORE_EVENT));
  return ok;
}

/** Remove a namespace entirely (signed-in reset / cache clear, RC-32). */
export function clearStoreNamespace(userId: string | null) {
  memoryStores.delete(storageKey(userId));
  storePersistenceErrors.delete(storageKey(userId));
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey(userId));
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}

// ---------------------------------------------------------------------------
// Validation (RC-03) — mirrored by DB checks.
// ---------------------------------------------------------------------------
export function validateScheduleDays(days: number[]): string | null {
  if (!Array.isArray(days) || days.length < 1 || days.length > 7) {
    return "Choose at least one day.";
  }
  if (new Set(days).size !== days.length) return "Days must not repeat.";
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    return "Days must be weekdays.";
  }
  return null;
}

export function validateHabitInput(input: {
  name: string;
  description: string;
  scheduleDays: number[];
  targetPerWeek: number;
}): string | null {
  if (input.name.trim().length < 1 || input.name.trim().length > 60) {
    return "Name must be 1–60 characters.";
  }
  if (input.description.length > 200) {
    return "Description must be 200 characters or fewer.";
  }
  const sched = validateScheduleDays(input.scheduleDays);
  if (sched) return sched;
  if (
    !Number.isInteger(input.targetPerWeek) ||
    input.targetPerWeek < 1 ||
    input.targetPerWeek > input.scheduleDays.length
  ) {
    return "Weekly target must be between 1 and the number of scheduled days.";
  }
  return null;
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function activeHabits(store: Store): HabitDef[] {
  return store.habits.filter(isActive).sort((a, b) => a.sortOrder - b.sortOrder);
}
export function canAddActive(store: Store): boolean {
  return activeHabits(store).length < MAX_ACTIVE_HABITS;
}

export function newHabitId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `habit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeHabit(
  input: Partial<HabitDef> & Pick<HabitDef, "name">,
  today: DateKey = todayKey(),
): HabitDef {
  const scheduleDays = input.history
    ? currentPeriod(input as HabitDef).scheduleDays
    : [...DAILY];
  return {
    id: input.id ?? newHabitId(),
    name: input.name,
    description: input.description ?? "",
    icon: input.icon ?? "sparkles",
    color: input.color ?? "teal",
    category: input.category ?? "Custom",
    source: input.source ?? "custom",
    sourceKey: input.sourceKey ?? null,
    timeOfDay: input.timeOfDay ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdDate: input.createdDate ?? today,
    updatedAt: new Date().toISOString(),
    history: input.history ?? [
      {
        effectiveFrom: input.createdDate ?? today,
        effectiveUntil: null,
        scheduleDays,
        targetPerWeek: scheduleDays.length,
        state: "active",
      },
    ],
  };
}

/** Encouraging copy, never shaming (D3). */
export function encouragement(done: number, scheduled: number): string {
  if (scheduled === 0) return "Rest day — nothing scheduled. Enjoy it!";
  if (done === 0) return "A fresh day — tick off your first habit to get going.";
  if (done >= scheduled) return "Everything scheduled is done. Amazing day — well done!";
  if (done / scheduled >= 0.5) return "You're over halfway — keep the momentum going.";
  return "Good start! Small steps build strong habits.";
}

export { addDays, todayKey };
