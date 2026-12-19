import {
  MAX_ACTIVE_HABITS,
  isActive,
  normalizeName,
  type HabitDef,
  type Store,
} from "./habits";

/** Pure guest->account merge planning (RC-06), unit-tested without Neon. */
export interface MergePlan {
  /** localId -> cloudId automatic matches (sourceKey). */
  matched: Map<string, string>;
  /** Ambiguous name-only matches needing the user's choice (RC-06). */
  ambiguous: Array<{ local: HabitDef; cloud: HabitDef }>;
  /** Local habits to create in the cloud. */
  create: HabitDef[];
  /** Local habits that would exceed max-20 active in the cloud. */
  overflow: HabitDef[];
}

export function planMerge(local: HabitDef[], cloud: HabitDef[]): MergePlan {
  const matched = new Map<string, string>();
  const ambiguous: MergePlan["ambiguous"] = [];
  const create: HabitDef[] = [];
  const overflow: HabitDef[] = [];
  let activeCount = cloud.filter(isActive).length;
  const cloudIds = new Set(cloud.map((h) => h.id));

  for (const habit of local) {
    if (cloudIds.has(habit.id)) {
      matched.set(habit.id, habit.id);
      continue;
    }
    const bySource = habit.sourceKey
      ? cloud.find((c) => c.sourceKey === habit.sourceKey)
      : undefined;
    if (bySource) {
      matched.set(habit.id, bySource.id);
      continue;
    }
    const byName = cloud.find(
      (c) => normalizeName(c.name) === normalizeName(habit.name),
    );
    if (byName && habit.source === "custom") {
      ambiguous.push({ local: habit, cloud: byName });
      continue;
    }
    if (isActive(habit) && activeCount >= MAX_ACTIVE_HABITS) {
      overflow.push(habit);
      continue;
    }
    if (isActive(habit)) activeCount += 1;
    create.push(habit);
  }
  return { matched, ambiguous, create, overflow };
}


/** RC-13: habits previously synced to cloud but now absent were permanently
 * deleted on another device; a stale device must not resurrect them. */
export function filterDeletedElsewhere(
  local: HabitDef[], cloud: HabitDef[], syncedHabitIds: string[],
): HabitDef[] {
  const cloudIds = new Set(cloud.map((h) => h.id));
  const synced = new Set(syncedHabitIds);
  return local.filter((h) => !(synced.has(h.id) && !cloudIds.has(h.id)));
}

/** Timestamp compare tolerant of +00:00 vs Z formats (RC-26). */
export function isNewer(a: string, b: string): boolean {
  return Date.parse(a) > Date.parse(b);
}

/**
 * RC-33: guest history is "meaningful" when it holds anything beyond
 * untouched generated defaults — check-ins, custom/article habits,
 * edited defaults, or changed settings. Only meaningful history needs
 * explicit import consent; pristine defaults never prompt.
 */
export function guestHasMeaningfulData(guest: Store): boolean {
  return (
    Object.values(guest.days).some((day) => Object.keys(day).length > 0) ||
    guest.habits.some((h) => h.source !== "default") ||
    guest.habits.some((h) => Date.parse(h.updatedAt) > 0) ||
    Date.parse(guest.settingsUpdatedAt) > 0 ||
    guest.overflowHabits.length > 0 ||
    guest.tombstones.length > 0
  );
}

/**
 * RC-33: non-reversible fingerprint of the guest history a consent
 * decision was made about. Stored only in the deciding account's
 * namespace; if guest history later changes, consent is asked again.
 */
export function guestFingerprint(guest: Store): string {
  const material = JSON.stringify({
    days: guest.days,
    stamps: guest.entryUpdatedAt,
    habits: guest.habits.map((h) => [h.id, h.updatedAt, h.name]),
    settings: guest.settingsUpdatedAt,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < material.length; i += 1) {
    hash ^= material.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `guest-${hash.toString(16)}-${material.length}`;
}

/**
 * RC-35: monotonic mutation stamp. Even if the device clock goes
 * backwards, a later edit on this device stamps after the value it
 * replaces, so an intentional uncheck always beats the check it undoes.
 */
export function nextStamp(
  previous: string | undefined,
  now: Date = new Date(),
): string {
  const prev = previous ? Date.parse(previous) : NaN;
  // Cap at now: server clamps future stamps to server time (RC-35),
  // so a future local stamp would only create a tie the false side wins.
  const t = Number.isNaN(prev)
    ? now.getTime()
    : Math.min(Math.max(now.getTime(), prev + 1), now.getTime() + 1000);
  return new Date(t).toISOString();
}

/**
 * RC-35: a stamp far in the future means a wrong device clock; it must
 * not win forever. Future stamps are treated as "now" for comparison
 * (server clamps far-future stamps on write).
 */
export function clampStamp(stamp: string, nowMs: number = Date.now()): number {
  const t = Date.parse(stamp);
  if (Number.isNaN(t)) return 0;
  return Math.min(t, nowMs);
}

/**
 * RC-35: deterministic entry conflict rule. Newer (clamped) stamp wins;
 * identical stamps resolve to completed=false on every device, so a
 * stale completion can never beat a same-moment intentional uncheck,
 * and retries of an accepted change are no-ops.
 */
export function entryWins(
  candidate: { completed: boolean; updatedAt: string },
  incumbent: { completed: boolean; updatedAt: string },
  nowMs: number = Date.now(),
): boolean {
  const a = clampStamp(candidate.updatedAt, nowMs);
  const b = clampStamp(incumbent.updatedAt, nowMs);
  if (a !== b) return a > b;
  return candidate.completed === false && incumbent.completed === true;
}

/**
 * Dedupe local habits arriving from guest + account caches (CB-06/RC-26):
 * same id or same sourceKey keeps the newest updatedAt; ties keep the
 * earlier createdDate (guest original over fresh account placeholder).
 */
export function dedupeLocalHabits(habits: HabitDef[]): HabitDef[] {
  const out: HabitDef[] = [];
  for (const habit of habits) {
    const idx = out.findIndex(
      (h) =>
        h.id === habit.id ||
        (habit.sourceKey !== null && h.sourceKey === habit.sourceKey),
    );
    if (idx === -1) {
      out.push(habit);
      continue;
    }
    const existing = out[idx];
    const habitWins =
      isNewer(habit.updatedAt, existing.updatedAt) ||
      (Date.parse(habit.updatedAt) === Date.parse(existing.updatedAt) &&
        habit.createdDate < existing.createdDate);
    if (habitWins) out[idx] = habit;
  }
  return out;
}

/**
 * Source-key id remap for every pre-dedupe candidate. Guest default
 * habits can disappear during dedupe when the account cache already
 * holds the seeded cloud copy, but guest entries are still keyed by
 * the legacy guest id; those ids must remap to the cloud UUID or
 * mergeEntries would filter the imported history out.
 */
export function sourceKeyIdRemap(
  candidates: HabitDef[],
  cloud: HabitDef[],
  existing: Map<string, string> = new Map(),
): Map<string, string> {
  const idMap = new Map(existing);
  for (const habit of candidates) {
    if (idMap.has(habit.id) || !habit.sourceKey) continue;
    const bySource = cloud.find((c) => c.sourceKey === habit.sourceKey);
    if (bySource) idMap.set(habit.id, bySource.id);
  }
  return idMap;
}

export interface CloudEntry {
  habitId: string;
  entryDate: string;
  completed: boolean;
  updatedAt: string;
}

export interface EntryMergeResult {
  days: Record<string, Record<string, boolean>>;
  entryUpdatedAt: Record<string, Record<string, string>>;
  /** Local entries newer than cloud (incl. false) to push up. */
  toPush: CloudEntry[];
}

const legacyStamp = (date: string) => `${date}T12:00:00.000Z`;

/**
 * Entry merge is last-write-wins by mutation time (RC-23), replacing the
 * old true-always-wins OR merge that made unchecking unreliable. Legacy
 * entries without a stamp count as noon of their date, so any real edit
 * wins. Ties go to the cloud.
 */
export function mergeEntries(
  localDays: Record<string, Record<string, boolean>>,
  localStamps: Record<string, Record<string, string>>,
  cloud: CloudEntry[],
  allowedIds: Set<string>,
  nowMs: number = Date.now(),
): EntryMergeResult {
  const days: EntryMergeResult["days"] = {};
  const stamps: EntryMergeResult["entryUpdatedAt"] = {};
  const cloudByKey = new Map(cloud.map((e) => [`${e.entryDate}|${e.habitId}`, e]));
  const toPush: CloudEntry[] = [];
  const seen = new Set<string>();

  for (const [date, day] of Object.entries(localDays)) {
    for (const [habitId, done] of Object.entries(day)) {
      if (!allowedIds.has(habitId)) continue;
      const key = `${date}|${habitId}`;
      seen.add(key);
      const localStamp = localStamps[date]?.[habitId] ?? legacyStamp(date);
      const cloudEntry = cloudByKey.get(key);
      if (
        !cloudEntry ||
        entryWins(
          { completed: done, updatedAt: localStamp },
          cloudEntry,
          nowMs,
        )
      ) {
        (days[date] ??= {})[habitId] = done;
        (stamps[date] ??= {})[habitId] = localStamp;
        toPush.push({ habitId, entryDate: date, completed: done, updatedAt: localStamp });
      } else {
        (days[date] ??= {})[habitId] = cloudEntry.completed;
        (stamps[date] ??= {})[habitId] = cloudEntry.updatedAt;
      }
    }
  }
  for (const entry of cloud) {
    const key = `${entry.entryDate}|${entry.habitId}`;
    if (seen.has(key) || !allowedIds.has(entry.habitId)) continue;
    (days[entry.entryDate] ??= {})[entry.habitId] = entry.completed;
    (stamps[entry.entryDate] ??= {})[entry.habitId] = entry.updatedAt;
  }
  return { days, entryUpdatedAt: stamps, toPush };
}

/** RC-30: drop entries (and stamps) for habits that no longer exist. */
export function purgeOrphanEntries(
  days: Record<string, Record<string, boolean>>,
  stamps: Record<string, Record<string, string>>,
  allowedIds: Set<string>,
): {
  days: Record<string, Record<string, boolean>>;
  entryUpdatedAt: Record<string, Record<string, string>>;
} {
  const nextDays: typeof days = {};
  const nextStamps: typeof stamps = {};
  for (const [date, day] of Object.entries(days)) {
    for (const [habitId, done] of Object.entries(day)) {
      if (!allowedIds.has(habitId)) continue;
      (nextDays[date] ??= {})[habitId] = done;
      const stamp = stamps[date]?.[habitId];
      if (stamp) (nextStamps[date] ??= {})[habitId] = stamp;
    }
  }
  return { days: nextDays, entryUpdatedAt: nextStamps };
}
