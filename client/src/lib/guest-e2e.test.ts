import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyScheduleChange,
  emptyStore,
  habitState,
  makeHabit,
  type Store,
} from "./habits";
import { dayStats, effectiveDailyGoal, habitWeeklyProgress } from "./habit-math";
import { exportCsv, exportJson } from "./export-data";

/**
 * Scripted guest E2E (items 1, 3, 9 of MANUAL_E2E_VISUAL_PASS.md).
 * Exercises the same store/math/export logic the guest UI calls.
 * This does NOT replace Niyi's manual browser/visual/SR pass.
 */

test("guest E2E 1: lifecycle add/edit/pause/archive/delete/recreate preserves history", () => {
  const store: Store = emptyStore();
  let habit = makeHabit(
    { id: "guest-yoga", name: "Yoga", createdDate: "2026-12-07" },
    "2026-12-07",
  );
  store.habits.push(habit);
  store.days["2026-12-07"] = { [habit.id]: true };
  store.days["2026-12-08"] = { [habit.id]: true };

  // Edit name + schedule effective 2026-12-09; past days unchanged.
  habit = applyScheduleChange(
    { ...habit, name: "Morning yoga" },
    { scheduleDays: [1, 3, 5], targetPerWeek: 3 },
    "2026-12-09",
  );
  assert.equal(habit.name, "Morning yoga");
  assert.equal(dayStats([habit], store.days, "2026-12-07").done, 1);

  // Pause -> restore -> archive -> restore; history survives each.
  habit = applyScheduleChange(habit, { state: "paused" }, "2026-12-10");
  assert.equal(habitState(habit), "paused");
  habit = applyScheduleChange(habit, { state: "active" }, "2026-12-11");
  assert.equal(habitState(habit), "active");
  habit = applyScheduleChange(habit, { state: "archived" }, "2026-12-12");
  assert.equal(habitState(habit), "archived");
  assert.equal(store.days["2026-12-08"][habit.id], true);
  habit = applyScheduleChange(habit, { state: "active" }, "2026-12-13");
  assert.equal(habitState(habit), "active");

  // Permanent delete only from archived (mirrors use-habits guard + purge).
  habit = applyScheduleChange(habit, { state: "archived" }, "2026-12-14");
  assert.equal(habitState(habit), "archived");
  store.habits = store.habits.filter((h) => h.id !== habit.id);
  for (const day of Object.values(store.days)) delete day[habit.id];
  store.tombstones.push({ habitId: habit.id, deletedAt: "2026-12-14T00:00:00Z" });
  assert.equal(store.habits.some((h) => h.id === "guest-yoga"), false);
  assert.equal(store.days["2026-12-07"]["guest-yoga"], undefined);

  // Recreate same name: new identity, editable.
  const recreated = makeHabit(
    { id: "guest-yoga-2", name: "Morning yoga", createdDate: "2026-12-15" },
    "2026-12-15",
  );
  const renamed = applyScheduleChange(
    { ...recreated, name: "Evening yoga" },
    { scheduleDays: [0, 2, 4, 6], targetPerWeek: 4 },
    "2026-12-15",
  );
  assert.equal(renamed.name, "Evening yoga");
  assert.equal(habitState(renamed), "active");
});

test("guest E2E 3: flexible weekly does not inflate fixed daily percent or goal", () => {
  const fixed = makeHabit(
    { id: "fixed", name: "Water", createdDate: "2026-12-07" },
    "2026-12-07",
  );
  let flex = makeHabit(
    { id: "flex", name: "Run", createdDate: "2026-12-07" },
    "2026-12-07",
  );
  flex = applyScheduleChange(
    flex,
    { scheduleDays: [0, 1, 2, 3, 4, 5, 6], targetPerWeek: 3 },
    "2026-12-07",
  );
  const days = { "2026-12-15": { flex: true } };
  const stats = dayStats([fixed, flex], days, "2026-12-15");
  assert.equal(stats.scheduled, 1);
  assert.equal(stats.done, 0);
  assert.equal(stats.percent, 0);
  assert.equal(stats.flexibleDone, 1);

  const store: Store = {
    ...emptyStore(),
    habits: [fixed, flex],
    days,
    settings: { weekStart: 1, dailyGoal: 5, timezone: null },
  };
  assert.equal(effectiveDailyGoal(store, "2026-12-15"), 1);
  const weekly = habitWeeklyProgress(flex, days, 1, "2026-12-15");
  assert.equal(weekly.done, 1);
  assert.equal(weekly.target, 3);
});

test("guest E2E 9: JSON/CSV export contains history, CSV formulas neutralized", () => {
  const store: Store = emptyStore();
  const names = ["=SUM(A1:A2)", "+cmd", "-cmd", "@cmd", "  =cmd", "Normal"];
  names.forEach((name, i) => {
    const h = makeHabit(
      { id: `exp-${i}`, name, createdDate: "2026-12-07" },
      "2026-12-07",
    );
    store.habits.push(h);
    store.days["2026-12-07"] = { ...store.days["2026-12-07"], [h.id]: true };
  });
  const json = JSON.parse(exportJson(store));
  // emptyStore seeds 7 defaults plus our 6 export habits.
  assert.equal(json.habits.length, names.length + 7);
  assert.equal(Object.keys(json.days["2026-12-07"]).length, names.length);

  const csv = exportCsv(store);
  for (const name of names.slice(0, 5)) {
    assert.ok(csv.includes(`"'${name}"`), `formula neutralized: ${name}`);
    assert.ok(!csv.includes(`,"${name}"`), `raw formula absent: ${name}`);
  }
  assert.ok(csv.includes(',"Normal",yes'));
});

test("guest E2E 11/12 source semantics: focus, labels, pressed state, 44px editor targets", () => {
  const editor = readFileSync(
    new URL("../components/habit-editor.tsx", import.meta.url),
    "utf8",
  );
  const list = readFileSync(
    new URL("../components/habit-list.tsx", import.meta.url),
    "utf8",
  );
  const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
  assert.match(css, /:focus-visible/);
  assert.match(editor, /aria-pressed=\{scheduleDays\.includes\(day\)\}/);
  assert.match(editor, /role="radio"/);
  assert.match(editor, /aria-checked/);
  assert.match(list, /aria-label=\{`Mark \$\{habit\.name\} done today`\}/);
  // Editor day/icon/color targets are 44px (h-11/w-11), not 40px.
  assert.match(editor, /h-11 min-w-11/);
  assert.doesNotMatch(editor, /h-10 (?:w-10|min-w-11)/);
});
