import {
  MAX_ACTIVE_HABITS,
  isActive,
  normalizeName,
  type HabitDef,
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
