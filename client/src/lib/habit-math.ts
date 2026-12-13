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
  /** Fixed daily obligations only (RC-25): flexible weekly-target habits
   * are judged by the week, never as a daily obligation. */
  scheduled: number;
  done: number;
  /** Flexible habits available/done this day (weekly-target, RC-25). */
  flexibleScheduled: number;
  flexibleDone: number;
  /** Any check-in at all (fixed or flexible) — activity streak input. */
  anyDone: number;
  /** null when no fixed obligation (rest / flexible-only day, RI-12). */
  percent: number | null;
}

/** Flexible = weekly target below the number of available days (RC-05/25). */
export function isFlexibleOn(habit: HabitDef, key: DateKey): boolean {
  const period = periodOn(habit, key);
  return !!period && period.targetPerWeek < period.scheduleDays.length;
}

export function dayStats(habits: HabitDef[], days: Days, key: DateKey): DayStats {
  const scheduledAll = scheduledHabitsOn(habits, key);
  const fixed = scheduledAll.filter((h) => !isFlexibleOn(h, key));
  const flexible = scheduledAll.filter((h) => isFlexibleOn(h, key));
  const done = fixed.filter((h) => days[key]?.[h.id]).length;
  const flexibleDone = flexible.filter((h) => days[key]?.[h.id]).length;
  return {
    key,
    scheduled: fixed.length,
    done,
    flexibleScheduled: flexible.length,
    flexibleDone,
    anyDone: done + flexibleDone,
    percent: fixed.length === 0 ? null : Math.round((done / fixed.length) * 100),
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

/** 'skip' = rest/flexible-only day for this criterion (neither extends nor breaks). */
type DayCriterion = (stats: DayStats) => "met" | "missed" | "skip";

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
    const verdict = criterion(stats);
    if (verdict !== "skip") {
      if (verdict === "met") {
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
  return scheduledStreak(
    store.habits,
    store.days,
    (s) =>
      s.anyDone >= 1
        ? "met"
        : s.scheduled === 0
          ? "skip" // rest/flexible-only: weekly target judges, not the day
          : "missed",
    today,
  );
}

/** Full-completion streak: all scheduled habits done (D3). */
export function fullCompletionStreak(store: Store, today: DateKey = todayKey()): number {
  return scheduledStreak(
    store.habits,
    store.days,
    (s) =>
      s.scheduled === 0 ? "skip" : s.done >= s.scheduled ? "met" : "missed",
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
    const verdict = criterion(stats);
    if (verdict === "skip") continue; // rest day: neither extends nor breaks
    if (verdict === "met") {
      run += 1;
      best = Math.max(best, run);
    } else if (key !== today) {
      run = 0;
    }
  }
  return Math.max(best, run);
}

export function bestActivityStreak(store: Store, today: DateKey = todayKey()): number {
  return bestScheduledStreak(
    store.habits,
    store.days,
    (s) =>
      s.anyDone >= 1
        ? "met"
        : s.scheduled === 0
          ? "skip" // rest/flexible-only: weekly target judges, not the day
          : "missed",
    today,
  );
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
      // Days under a flexible period were weekly obligations, not daily
      // ones: they neither extend nor break a fixed day streak (RC-25).
      if (isScheduledOn(habit, key) && !isFlexibleOn(habit, key)) {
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
    // Historical target: judge each week by the period in force at its
    // end (or today for the current week), never today's target (RC-25).
    // RC-40: judge by the last ACTIVE period overlapping this week, so
    // completing the target then pausing before week-end still counts.
    const weekEnd = addDays(week, 6) <= today ? addDays(week, 6) : today;
    const weekPeriod = [...habit.history]
      .reverse()
      .find(
        (p) =>
          p.state === "active" &&
          p.effectiveFrom <= weekEnd &&
          (p.effectiveUntil === null || p.effectiveUntil > week),
      );
    if (!weekPeriod || weekPeriod.state !== "active") {
      // Paused/archived/pre-creation week: frozen, neither extends nor breaks.
      if (week <= habit.createdDate) break;
    } else {
      const done = weeklyCompletions(habit, days, week);
      if (done >= weekPeriod.targetPerWeek) streak += 1;
      else if (!(first && week === weekStartOf(today, weekStart))) break;
    }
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
    (k) => isScheduledOn(habit, k) && days[k]?.[habit.id],
  ).length;
}

export interface WeeklyProgress {
  done: number;
  /** Capped at scheduled occurrences this week; null = not evaluable
   * (paused/archived/no scheduled day yet this week). */
  target: number | null;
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
  const scheduledThisWeek = weekDays.filter((k) => isScheduledOn(habit, k)).length;
  const period = currentPeriod(habit);
  return {
    done: weeklyCompletions(habit, days, start),
    target:
      period.state !== "active" || scheduledThisWeek === 0
        ? null
        : Math.min(period.targetPerWeek, scheduledThisWeek),
    scheduledThisWeek,
  };
}

/**
 * Goal completion % over [start,end] (RC-25): each habit-week contributes
 * its weekly target (prorated for partial weeks), capped per habit-week
 * so over-doing one habit cannot offset another. Flexible 3x/week met
 * reads 100%, not 43%. Null when nothing was evaluable.
 */
export function goalPercent(
  habits: HabitDef[],
  days: Days,
  start: DateKey,
  end: DateKey,
  weekStart: number,
): number | null {
  let denominator = 0;
  let numerator = 0;
  for (const habit of habits) {
    let week = weekStartOf(start, weekStart);
    while (week <= end) {
      const weekEnd = addDays(week, 6);
      const segStart = start > week ? start : week;
      const segEnd = end < weekEnd ? end : weekEnd;
      // RC-40: split the segment at schedule/state period boundaries so
      // each sub-segment is judged by the target in force then (pausing
      // before week-end cannot erase completions already earned).
      const bounds = new Set<DateKey>([segStart, addDays(segEnd, 1)]);
      for (const p of habit.history) {
        if (p.effectiveFrom > segStart && p.effectiveFrom <= segEnd)
          bounds.add(p.effectiveFrom);
        if (
          p.effectiveUntil &&
          p.effectiveUntil > segStart &&
          p.effectiveUntil <= segEnd
        )
          bounds.add(p.effectiveUntil);
      }
      const sorted = Array.from(bounds).sort();
      for (let i = 0; i + 1 < sorted.length; i += 1) {
        const subStart = sorted[i];
        const subEnd = addDays(sorted[i + 1], -1);
        const period = periodOn(habit, subStart);
        if (!period || period.state !== "active") continue;
        const segScheduled = dateRange(subStart, subEnd).filter((k) =>
          isScheduledOn(habit, k),
        ).length;
        if (segScheduled === 0) continue;
        const fullWeekScheduled = period.scheduleDays.length;
        const target = Math.min(period.targetPerWeek, fullWeekScheduled);
        const denom = target * (segScheduled / fullWeekScheduled);
        const done = dateRange(subStart, subEnd).filter(
          (k) => days[k]?.[habit.id],
        ).length;
        denominator += denom;
        numerator += Math.min(done, denom);
      }
      week = addDays(week, 7);
    }
  }
  return denominator === 0
    ? null
    : Math.round((numerator / denominator) * 100);
}

/**
 * Effective daily goal (D6, RC-40): min(set goal, FIXED obligations
 * today); null = off, and null on a flexible-only/rest day. Flexible
 * weekly-target habits are judged by the week (RC-25) and must not
 * inflate — or create — a daily goal cap.
 */
export function effectiveDailyGoal(store: Store, today: DateKey = todayKey()): number | null {
  if (store.settings.dailyGoal === null) return null;
  const fixed = scheduledHabitsOn(store.habits, today).filter(
    (h) => !isFlexibleOn(h, today),
  ).length;
  if (fixed === 0) return null;
  return Math.min(store.settings.dailyGoal, fixed);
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
