/**
 * Pure scheduling / streak / goal math (Phase 1, D3/D6, CB-01, RC-04/05).
 * All functions take (habits, days) explicitly so they are unit-testable and
 * identical for guest and signed-in users. Historical days are always judged
 * against the schedule/state period in force on that day.
 */

import {
  addDays,
  dateRange,
  diffDays,
  todayKey,
  weekStartOf,
  weekdayOf,
  type DateKey,
} from "./dates";
import {
  currentPeriod,
  habitState,
  periodOn,
  type DayRecord,
  type HabitDef,
  type Store,
} from "./habits";

export type Days = Record<string, DayRecord>;

/** Is the habit scheduled (active period + weekday) on this date? */
export function isScheduledOn(habit: HabitDef, key: DateKey): boolean {
  const period = periodOn(habit, key);
  if (!period || period.state !== "active") return false;
  return period.scheduleDays.includes(weekdayOf(key));
}

export function scheduledHabitsOn(habits: HabitDef[], key: DateKey): HabitDef[] {
  return habits
    .filter((h) => isScheduledOn(h, key))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export interface DayStats {
  key: DateKey;
  scheduled: number;
  done: number;
  /** null on a rest day (nothing scheduled). */
  percent: number | null;
}

export function dayStats(habits: HabitDef[], days: Days, key: DateKey): DayStats {
  const scheduled = scheduledHabitsOn(habits, key);
  const done = scheduled.filter((h) => days[key]?.[h.id]).length;
  return {
    key,
    scheduled: scheduled.length,
    done,
    percent: scheduled.length === 0 ? null : Math.round((done / scheduled.length) * 100),
  };
}

export function totalCheckIns(days: Days): number {
  return Object.values(days).reduce(
    (sum, day) => sum + Object.values(day).filter(Boolean).length,
    0,
  );
}

/** Earliest date any habit existed / any entry exists (streak walk bound). */
export function historyStart(habits: HabitDef[], days: Days): DateKey {
  const candidates = [
    ...habits.map((h) => h.createdDate),
    ...Object.keys(days),
  ].sort();
  return candidates[0] ?? todayKey();
}

type DayCriterion = (stats: DayStats) => boolean;

/**
 * Consecutive scheduled days meeting a criterion, walking back from today.
 * Rest days are skipped; an unfinished today cannot break the streak.
 */
function scheduledStreak(
  habits: HabitDef[],
  days: Days,
  criterion: DayCriterion,
  today: DateKey,
): number {
  const start = historyStart(habits, days);
  let streak = 0;
  let key = today;
  let first = true;
  while (key >= start) {
    const stats = dayStats(habits, days, key);
    if (stats.scheduled > 0) {
      if (criterion(stats)) {
        streak += 1;
      } else if (first && key === today) {
        // Today isn't over yet: skip it without breaking the streak.
      } else {
        break;
      }
    }
    first = false;
    key = addDays(key, -1);
  }
  return streak;
}

/** Activity streak: >=1 scheduled habit done (D3). */
export function activityStreak(store: Store, today: DateKey = todayKey()): number {
  return scheduledStreak(store.habits, store.days, (s) => s.done >= 1, today);
}

/** Full-completion streak: all scheduled habits done (D3). */
export function fullCompletionStreak(store: Store, today: DateKey = todayKey()): number {
  return scheduledStreak(
    store.habits,
    store.days,
    (s) => s.scheduled > 0 && s.done >= s.scheduled,
    today,
  );
}

function bestScheduledStreak(
  habits: HabitDef[],
  days: Days,
  criterion: DayCriterion,
  today: DateKey,
): number {
  const start = historyStart(habits, days);
  let best = 0;
  let run = 0;
  for (const key of dateRange(start, today)) {
    const stats = dayStats(habits, days, key);
    if (stats.scheduled === 0) continue; // rest day: neither extends nor breaks
    if (criterion(stats)) {
      run += 1;
      best = Math.max(best, run);
    } else if (key !== today) {
      run = 0;
    }
  }
  return Math.max(best, run);
}

export function bestActivityStreak(store: Store, today: DateKey = todayKey()): number {
  return bestScheduledStreak(store.habits, store.days, (s) => s.done >= 1, today);
}

/**
 * Per-habit streak (D3, RC-05):
 * - Fixed schedule (target == scheduled days): consecutive scheduled
 *   occurrences completed; rest days invisible; unfinished today can't break.
 * - Flexible weekly target (target < scheduled days): consecutive weeks
 *   meeting the target; the current week can't break it. Unit = weeks.
 */
export function habitStreak(
  habit: HabitDef,
  days: Days,
  weekStart: number,
  today: DateKey = todayKey(),
): { count: number; unit: "days" | "weeks" } {
  const period = currentPeriod(habit);
  const flexible = period.targetPerWeek < period.scheduleDays.length;
  if (!flexible) {
    let streak = 0;
    let key = today;
    let first = true;
    while (key >= habit.createdDate) {
      if (isScheduledOn(habit, key)) {
        if (days[key]?.[habit.id]) streak += 1;
        else if (!(first && key === today)) break;
      }
      first = false;
      key = addDays(key, -1);
    }
    return { count: streak, unit: "days" };
  }
  let streak = 0;
  let week = weekStartOf(today, weekStart);
  let first = true;
  while (week >= addDays(habit.createdDate, -6)) {
    const done = weeklyCompletions(habit, days, week);
    if (done >= period.targetPerWeek) streak += 1;
    else if (!(first && week === weekStartOf(today, weekStart))) break;
    first = false;
    week = addDays(week, -7);
    if (diffDays(habit.createdDate, week) < -7) break;
  }
  return { count: streak, unit: "weeks" };
}

/** Completions of a habit in the 7 days starting at weekStartKey. */
export function weeklyCompletions(
  habit: HabitDef,
  days: Days,
  weekStartKey: DateKey,
): number {
  return dateRange(weekStartKey, addDays(weekStartKey, 6)).filter(
    (k) => days[k]?.[habit.id],
  ).length;
}

export interface WeeklyProgress {
  done: number;
  target: number;
  scheduledThisWeek: number;
}

export function habitWeeklyProgress(
  habit: HabitDef,
  days: Days,
  weekStart: number,
  today: DateKey = todayKey(),
): WeeklyProgress {
  const start = weekStartOf(today, weekStart);
  const weekDays = dateRange(start, addDays(start, 6));
  return {
    done: weeklyCompletions(habit, days, start),
    target: currentPeriod(habit).targetPerWeek,
    scheduledThisWeek: weekDays.filter((k) => isScheduledOn(habit, k)).length,
  };
}

/** Effective daily goal: min(set goal, scheduled today); null = off (D6). */
export function effectiveDailyGoal(store: Store, today: DateKey = todayKey()): number | null {
  if (store.settings.dailyGoal === null) return null;
  const scheduled = scheduledHabitsOn(store.habits, today).length;
  return Math.min(store.settings.dailyGoal, scheduled);
}

/** Completion % over scheduled habit-days in [start, end]; null if none. */
export function completionPercent(
  habits: HabitDef[],
  days: Days,
  start: DateKey,
  end: DateKey,
): number | null {
  let scheduled = 0;
  let done = 0;
  for (const key of dateRange(start, end)) {
    const stats = dayStats(habits, days, key);
    scheduled += stats.scheduled;
    done += stats.done;
  }
  return scheduled === 0 ? null : Math.round((done / scheduled) * 100);
}

export { habitState };
