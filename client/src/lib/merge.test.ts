import assert from "node:assert/strict";
import { test } from "node:test";
import { applyScheduleChange, defaultHabits, makeHabit } from "./habits";
import { filterDeletedElsewhere, planMerge } from "./merge";
import { storageKey } from "./habits";

test("merge: sourceKey matches automatically, name-only custom is ambiguous", () => {
  const cloud = defaultHabits("2026-12-01").map((h) => ({
    ...h,
    id: `cloud-${h.sourceKey}`,
  }));
  cloud.push(makeHabit({ id: "cloud-reading", name: "Reading" }));
  const local = [
    ...defaultHabits("2026-12-01"),
    makeHabit({ id: "local-reading", name: " reading " }),
    makeHabit({ id: "local-yoga", name: "Yoga" }),
  ];
  const plan = planMerge(local, cloud);
  assert.equal(plan.matched.get("water"), "cloud-water");
  assert.equal(plan.ambiguous.length, 1);
  assert.equal(plan.ambiguous[0].cloud.id, "cloud-reading");
  assert.deepEqual(plan.create.map((h) => h.id), ["local-yoga"]);
});

test("merge: overflow beyond 20 active is durable, paused don't count", () => {
  const cloud = Array.from({ length: 20 }, (_, i) =>
    makeHabit({ id: `c${i}`, name: `Cloud ${i}` }),
  );
  const extra = makeHabit({ id: "extra", name: "Extra" });
  const paused = applyScheduleChange(
    makeHabit({ id: "paused", name: "Paused" }),
    { state: "paused" },
  );
  const plan = planMerge([extra, paused], cloud);
  assert.deepEqual(plan.overflow.map((h) => h.id), ["extra"]);
  assert.deepEqual(plan.create.map((h) => h.id), ["paused"]);
});

test("RC-13: stale device cannot resurrect habit deleted elsewhere", () => {
  const deleted = makeHabit({ id: "gone", name: "Gone" });
  const fresh = makeHabit({ id: "new", name: "New" });
  const kept = filterDeletedElsewhere([deleted, fresh], [], ["gone"]);
  assert.deepEqual(kept.map((h) => h.id), ["new"]);
});

test("RC-16: cache namespaces are distinct per account and guest", () => {
  const keys = new Set([storageKey(null), storageKey("user-a"), storageKey("user-b")]);
  assert.equal(keys.size, 3);
});
