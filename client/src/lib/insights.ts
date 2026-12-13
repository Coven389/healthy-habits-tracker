/**
 * Ordinary deterministic insights — permanently free (golden rule).
 * Pure functions over the user's own check-offs; observational copy only,
 * small samples gated, no causal or medical claims.
 */

import {
  addDays,
  dateRange,
  todayKey,
  weekStartOf,
  weekdayOf,
  type DateKey,
} from "./dates";
import { isActive, type HabitDef, type Store } from "./habits";
import {
  completionPercent,
  dayStats,
  isScheduledOn,
  type Days,
} from "./habit-math";

export interface WeeklySummary {
  checkIns: number;
  percent: number | null;
  previousPercent: number | null;
  delta: number | null;
  bestDay: DateKey | null;
}

export function weeklySummary(store: Store, today: DateKey = todayKey()): WeeklySummary {
  const start = weekStartOf(today, store.settings.weekStart);
  const percent = completionPercent(store.habits, store.days, start, today);
  const prevPercent = completionPercent(
    store.habits, store.days, addDays(start, -7), addDays(start, -1),
  );
  let checkIns = 0;
  let bestDay: DateKey | null = null;
  let bestPercent = -1;
  for (const key of dateRange(start, today)) {
    const stats = dayStats(store.habits, store.days, key);
    checkIns += stats.done;
    if (stats.percent !== null && stats.percent > bestPercent) {
      bestPercent = stats.percent;
      bestDay = key;
    }
  }
  return {
    checkIns,
    percent,
    previousPercent: prevPercent,
    delta:
      percent !== null && prevPercent !== null ? percent - prevPercent : null,
    bestDay,
  };
}

/** Completion % per week for the last `weeks` weeks (oldest first). */
export function weeklyTrend(
  store: Store,
  weeks = 8,
  today: DateKey = todayKey(),
): Array<{ weekStart: DateKey; percent: number | null }> {
  const current = weekStartOf(today, store.settings.weekStart);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(current, -7 * (weeks - 1 - i));
    const end = start === current ? today : addDays(start, 6);
    return {
      weekStart: start,
      percent: completionPercent(store.habits, store.days, start, end),
    };
  });
}

/** Average completion % by weekday over 8 weeks (>=3 occurrences only). */
export function weekdayPattern(
  store: Store,
  today: DateKey = todayKey(),
): Array<{ weekday: number; percent: number | null; occurrences: number }> {
  const start = addDays(today, -55);
  return Array.from({ length: 7 }, (_, weekday) => {
    let scheduled = 0;
    let done = 0;
    let occurrences = 0;
    for (const key of dateRange(start, today)) {
      if (weekdayOf(key) !== weekday) continue;
      const stats = dayStats(store.habits, store.days, key);
      if (stats.scheduled > 0) occurrences += 1;
      scheduled += stats.scheduled;
      done += stats.done;
    }
    return {
      weekday,
      occurrences,
      percent:
        occurrences >= 3 && scheduled > 0
          ? Math.round((done / scheduled) * 100)
          : null,
    };
  });
}

export interface HeatmapCell {
  key: DateKey;
  percent: number | null;
  scheduled: number;
  done: number;
}

/** 12-week heatmap columns aligned to the user's week start. */
export function heatmap(
  store: Store,
  weeks = 12,
  today: DateKey = todayKey(),
): HeatmapCell[][] {
  const current = weekStartOf(today, store.settings.weekStart);
  return Array.from({ length: weeks }, (_, w) => {
    const start = addDays(current, -7 * (weeks - 1 - w));
    return dateRange(start, addDays(start, 6)).map((key) => {
      const stats = dayStats(store.habits, store.days, key);
      return { key, percent: stats.percent, scheduled: stats.scheduled, done: stats.done };
    });
  });
}

export interface Correlation {
  habitA: HabitDef;
  habitB: HabitDef;
  /** % B done on days A done vs not done, overlapping scheduled days. */
  percentWhenADone: number;
  percentWhenANotDone: number;
  sampleDays: number;
}

/**
 * Gated habit-pair patterns: >=14 overlapping scheduled days, >=25-point
 * gap, at most 2. Association only — copy must say "on days you…".
 */
export function correlations(store: Store, today: DateKey = todayKey()): Correlation[] {
  const habits = store.habits.filter(isActive);
  const start = addDays(today, -83);
  const out: Correlation[] = [];
  for (const a of habits) {
    for (const b of habits) {
      if (a.id === b.id) continue;
      let sample = 0;
      let aDoneDays = 0;
      let bDoneWhenA = 0;
      let aNotDays = 0;
      let bDoneWhenNotA = 0;
      for (const key of dateRange(start, today)) {
        if (!isScheduledOn(a, key) || !isScheduledOn(b, key)) continue;
        sample += 1;
        if (store.days[key]?.[a.id]) {
          aDoneDays += 1;
          if (store.days[key]?.[b.id]) bDoneWhenA += 1;
        } else {
          aNotDays += 1;
          if (store.days[key]?.[b.id]) bDoneWhenNotA += 1;
        }
      }
      if (sample < 14 || aDoneDays < 4 || aNotDays < 4) continue;
      const whenA = Math.round((bDoneWhenA / aDoneDays) * 100);
      const whenNot = Math.round((bDoneWhenNotA / aNotDays) * 100);
      if (whenA - whenNot >= 25) {
        out.push({
          habitA: a,
          habitB: b,
          percentWhenADone: whenA,
          percentWhenANotDone: whenNot,
          sampleDays: sample,
        });
      }
    }
  }
  return out
    .sort(
      (x, y) =>
        y.percentWhenADone - y.percentWhenANotDone -
        (x.percentWhenADone - x.percentWhenANotDone),
    )
    .slice(0, 2);
}

/** Lowest 30-day scheduled completion habit (>=8 occurrences), for articles. */
export function weakestHabit(
  store: Store,
  today: DateKey = todayKey(),
): { habit: HabitDef; percent: number } | null {
  let weakest: { habit: HabitDef; percent: number } | null = null;
  for (const habit of store.habits.filter(isActive)) {
    let scheduled = 0;
    let done = 0;
    for (const key of dateRange(addDays(today, -29), today)) {
      if (!isScheduledOn(habit, key)) continue;
      scheduled += 1;
      if (store.days[key]?.[habit.id]) done += 1;
    }
    if (scheduled < 8) continue;
    const percent = Math.round((done / scheduled) * 100);
    if (!weakest || percent < weakest.percent) weakest = { habit, percent };
  }
  return weakest;
}

export function perHabit30Day(
  habit: HabitDef,
  days: Days,
  today: DateKey = todayKey(),
): { done: number; scheduled: number; percent: number | null } {
  let scheduled = 0;
  let done = 0;
  for (const key of dateRange(addDays(today, -29), today)) {
    if (!isScheduledOn(habit, key)) continue;
    scheduled += 1;
    if (days[key]?.[habit.id]) done += 1;
  }
  return {
    done,
    scheduled,
    percent: scheduled === 0 ? null : Math.round((done / scheduled) * 100),
  };
}
