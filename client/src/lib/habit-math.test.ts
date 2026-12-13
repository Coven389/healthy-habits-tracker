import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyScheduleChange,
  defaultHabits,
  emptyStore,
  makeHabit,
  migrateV1,
  validateHabitInput,
  type Store,
} from "./habits";
import {
  activityStreak,
  completionPercent,
  dayStats,
  goalPercent,
  effectiveDailyGoal,
  fullCompletionStreak,
  habitStreak,
} from "./habit-math";
import { addDays, weekStartOf, weekdayOf } from "./dates";
import { correlations, heatmap, weeklySummary } from "./insights";

// 2026-12-13 is a Sunday; 2026-12-14 Monday.
const SUN = "2026-12-13";
const MON = "2026-12-14";

function storeWith(days: Store["days"], habits = defaultHabits("2026-12-01")): Store {
  const s = emptyStore();
  s.habits = habits;
  s.days = days;
  return s;
}

test("weekday/week-start arithmetic is DST-safe", () => {
  assert.equal(weekdayOf(SUN), 0);
  assert.equal(weekdayOf(MON), 1);
  assert.equal(weekStartOf(SUN, 1), "2026-12-07"); // Monday default
  assert.equal(weekStartOf(SUN, 0), SUN); // Sunday start
  assert.equal(weekStartOf(SUN, 6), "2026-12-12"); // Saturday start
  // US DST spring-forward 2026-03-08, fall-back 2026-11-01.
  assert.equal(addDays("2026-03-07", 1), "2026-03-08");
  assert.equal(addDays("2026-11-01", 1), "2026-11-02");
});

test("activity streak: today unfinished cannot break it", () => {
  const s = storeWith({
    "2026-12-11": { water: true },
    "2026-12-12": { water: true },
  });
  assert.equal(activityStreak(s, SUN), 2);
  s.days[SUN] = { move: true };
  assert.equal(activityStreak(s, SUN), 3);
});

test("full-completion streak needs every scheduled habit", () => {
  const all = Object.fromEntries(defaultHabits().map((h) => [h.id, true]));
  const s = storeWith({ "2026-12-12": all, [SUN]: { water: true } });
  assert.equal(fullCompletionStreak(s, SUN), 1);
  assert.equal(activityStreak(s, SUN), 2);
});

test("CB-01: schedule edit never rewrites historical percentages", () => {
  // Mon/Wed/Fri habit, done every scheduled day for two weeks.
  let habit = makeHabit(
    { id: "gym", name: "Gym", createdDate: "2026-11-30" },
    "2026-11-30",
  );
  habit = applyScheduleChange(
    habit,
    { scheduleDays: [1, 3, 5], targetPerWeek: 3 },
    "2026-11-30",
  );
  const days: Store["days"] = {};
  for (let k = "2026-11-30"; k <= "2026-12-11"; k = addDays(k, 1)) {
    if ([1, 3, 5].includes(weekdayOf(k))) days[k] = { gym: true };
  }
  const before = dayStats([habit], days, "2026-12-07"); // a Monday
  assert.equal(before.percent, 100);
  // Change to daily from today; history must stay 100%.
  const edited = applyScheduleChange(
    habit,
    { scheduleDays: [0, 1, 2, 3, 4, 5, 6], targetPerWeek: 7 },
    SUN,
  );
  assert.equal(dayStats([edited], days, "2026-12-07").percent, 100);
  assert.equal(dayStats([edited], days, "2026-12-08").scheduled, 0); // Tue rest then
  assert.equal(dayStats([edited], days, SUN).scheduled, 1); // daily now
  assert.equal(edited.history.length, 2);
  assert.equal(edited.history[0].effectiveUntil, SUN);
});

test("rest days neither extend nor break streaks; pause freezes", () => {
  let habit = makeHabit({ id: "gym", name: "Gym", createdDate: "2026-12-01" }, "2026-12-01");
  habit = applyScheduleChange(habit, { scheduleDays: [1, 3, 5], targetPerWeek: 3 }, "2026-12-01");
  const days = {
    "2026-12-07": { gym: true }, // Mon
    "2026-12-09": { gym: true }, // Wed
    "2026-12-11": { gym: true }, // Fri
  };
  const s = storeWith(days, [habit]);
  assert.equal(activityStreak(s, SUN), 3);
  assert.equal(habitStreak(habit, days, 1, SUN).count, 3);
  const paused = applyScheduleChange(habit, { state: "paused" }, SUN);
  assert.equal(dayStats([paused], days, SUN).scheduled, 0);
  assert.equal(dayStats([paused], days, "2026-12-11").percent, 100); // history intact
});

test("flexible weekly target streak counts weeks (RC-05)", () => {
  let habit = makeHabit({ id: "run", name: "Run", createdDate: "2026-11-23" }, "2026-11-23");
  habit = applyScheduleChange(
    habit,
    { scheduleDays: [0, 1, 2, 3, 4, 5, 6], targetPerWeek: 3 },
    "2026-11-23",
  );
  const days: Store["days"] = {};
  // 3 runs in each of the two full weeks before this week (Mon-start).
  for (const k of ["2026-11-30", "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-09", "2026-12-11"]) {
    days[k] = { run: true };
  }
  const streak = habitStreak(habit, days, 1, SUN);
  assert.equal(streak.unit, "weeks");
  assert.equal(streak.count, 2);
});

test("daily goal off by default, clamped to scheduled (D6)", () => {
  const s = storeWith({});
  assert.equal(effectiveDailyGoal(s, SUN), null);
  s.settings.dailyGoal = 10;
  assert.equal(effectiveDailyGoal(s, SUN), 7);
  s.settings.dailyGoal = 3;
  assert.equal(effectiveDailyGoal(s, SUN), 3);
});

test("v1 -> v2 migration preserves history and defaults", () => {
  const s = migrateV1({
    profile: { firstName: "Niyi" },
    days: { "2026-12-10": { water: true, sleep: true } },
  });
  assert.equal(s.habits.length, 7);
  assert.equal(s.days["2026-12-10"].water, true);
  assert.equal(s.habits[0].createdDate, "2026-12-10");
  assert.equal(activityStreak(s, "2026-12-10"), 1);
});

test("validation rejects empty schedule and target above scheduled days", () => {
  assert.ok(validateHabitInput({ name: "X", description: "", scheduleDays: [], targetPerWeek: 1 }));
  assert.ok(validateHabitInput({ name: "X", description: "", scheduleDays: [1, 3], targetPerWeek: 3 }));
  assert.equal(
    validateHabitInput({ name: "X", description: "", scheduleDays: [1, 3], targetPerWeek: 2 }),
    null,
  );
});

test("insights gates: correlations need sample, heatmap aligns to week start", () => {
  const s = storeWith({ [SUN]: { water: true } });
  assert.equal(correlations(s, SUN).length, 0);
  const grid = heatmap(s, 12, SUN);
  assert.equal(grid.length, 12);
  assert.equal(weekdayOf(grid[11][0].key), 1); // Monday column start
  const summary = weeklySummary(s, SUN);
  assert.equal(summary.checkIns, 1);
});

test("RC-25: flexible weekly habit is not a daily obligation", () => {
  let run = makeHabit({ id: "run", name: "Run", createdDate: "2026-11-23" }, "2026-11-23");
  run = applyScheduleChange(run, { scheduleDays: [0,1,2,3,4,5,6], targetPerWeek: 3 }, "2026-11-23");
  const days: Store["days"] = {};
  for (const k of ["2026-11-30","2026-12-02","2026-12-04","2026-12-07","2026-12-09","2026-12-11"]) days[k] = { run: true };
  // Achieving 3x/week must not read as 43% daily completion.
  const stats = dayStats([run], days, "2026-12-08"); // Tue, not run
  assert.equal(stats.scheduled, 0);
  assert.equal(stats.percent, null);
  assert.equal(stats.flexibleScheduled, 1);
  const s = storeWith(days, [run]);
  assert.equal(activityStreak(s, "2026-12-11"), 6); // RC-40: flexible-only misses skip, done days count
});

test("RC-25: weekly streak uses historical target, paused weeks freeze", () => {
  let run = makeHabit({ id: "run", name: "Run", createdDate: "2026-11-16" }, "2026-11-16");
  run = applyScheduleChange(run, { scheduleDays: [0,1,2,3,4,5,6], targetPerWeek: 2 }, "2026-11-16");
  const days: Store["days"] = {
    "2026-11-16": { run: true }, "2026-11-18": { run: true }, // week of Nov 16: 2 = old target met
    "2026-11-23": { run: true }, "2026-11-25": { run: true }, // week of Nov 23: 2 met
    "2026-11-30": { run: true }, "2026-12-02": { run: true }, "2026-12-04": { run: true }, // 3
  };
  // Raise target to 3 from Dec 7; past weeks judged at target 2.
  run = applyScheduleChange(run, { targetPerWeek: 3 }, "2026-12-07");
  days["2026-12-07"] = { run: true }; days["2026-12-09"] = { run: true }; days["2026-12-11"] = { run: true };
  assert.equal(habitStreak(run, days, 1, SUN).count, 4);
});

test("RC-31: heatmap future days are not missed days", () => {
  const s = storeWith({ [SUN]: { water: true } });
  const WED = "2026-12-09";
  const grid = heatmap(s, 12, WED);
  const cells = grid.flat();
  const future = cells.filter((c) => c.key > WED);
  assert.ok(future.length > 0);
  assert.ok(future.every((c) => c.future && c.percent === null && c.scheduled === 0));
  assert.ok(cells.filter((c) => c.key <= WED).every((c) => !c.future));
});

test("RC-25: goalPercent reads 100 for met flexible target, scheduled reads 43", () => {
  let run = makeHabit({ id: "run", name: "Run", createdDate: "2026-11-23" }, "2026-11-23");
  run = applyScheduleChange(run, { scheduleDays: [0,1,2,3,4,5,6], targetPerWeek: 3 }, "2026-11-23");
  const days: Store["days"] = {};
  for (const k of ["2026-12-07","2026-12-09","2026-12-11"]) days[k] = { run: true };
  assert.equal(goalPercent([run], days, "2026-12-07", "2026-12-13", 1), 100);
  assert.equal(completionPercent([run], days, "2026-12-07", "2026-12-13"), null);
});

test("RC-40: goalPercent pause-before-week-end keeps earned completions", () => {
  let run = makeHabit({ id: "run", name: "Run", createdDate: "2026-12-07" }, "2026-12-07");
  run = applyScheduleChange(run, { scheduleDays: [0,1,2,3,4,5,6], targetPerWeek: 3 }, "2026-12-07");
  const days: Store["days"] = {
    "2026-12-07": { run: true }, "2026-12-08": { run: true }, "2026-12-09": { run: true },
  };
  run = applyScheduleChange(run, { state: "paused" }, "2026-12-10");
  // Mon-Wed active segment: 3 scheduled of 7, target prorated 3*3/7, done 3 capped.
  assert.equal(goalPercent([run], days, "2026-12-07", "2026-12-13", 1), 100);
  assert.equal(habitStreak(run, days, 1, "2026-12-13").count, 1);
});

test("RC-40: goalPercent target change mid-week uses each segment target", () => {
  let run = makeHabit({ id: "run", name: "Run", createdDate: "2026-12-07" }, "2026-12-07");
  run = applyScheduleChange(run, { scheduleDays: [0,1,2,3,4,5,6], targetPerWeek: 7 }, "2026-12-07");
  run = applyScheduleChange(run, { targetPerWeek: 1 }, "2026-12-10");
  const days: Store["days"] = {
    "2026-12-07": { run: true }, "2026-12-08": { run: true }, "2026-12-09": { run: true },
  };
  // Mon-Wed fixed segment denom 3 done 3; Thu-Sun flexible denom 1*4/7 done 0 => 3/3.57=84
  assert.equal(goalPercent([run], days, "2026-12-07", "2026-12-13", 1), 84);
});
