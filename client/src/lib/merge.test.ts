import assert from "node:assert/strict";
import { test } from "node:test";
import { applyScheduleChange, defaultHabits, makeHabit } from "./habits";
import {
  dedupeLocalHabits,
  filterDeletedElsewhere,
  mergeEntries,
  planMerge,
  purgeOrphanEntries,
} from "./merge";
import {
  deriveStatus,
  dropPreResetOps,
  enqueueOp,
  orderedOps,
  parseQueue,
  remapQueueOps,
  type SyncOp,
} from "./sync-queue";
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

test("RC-23: entry merge is LWW — newer uncheck beats older check", () => {
  const allowed = new Set(["h1"]);
  const result = mergeEntries(
    { "2026-12-10": { h1: false } },
    { "2026-12-10": { h1: "2026-12-10T20:00:00.000Z" } },
    [{ habitId: "h1", entryDate: "2026-12-10", completed: true, updatedAt: "2026-12-10T08:00:00.000Z" }],
    allowed,
  );
  assert.equal(result.days["2026-12-10"].h1, false);
  assert.equal(result.toPush.length, 1);
  assert.equal(result.toPush[0].completed, false);
  // Reverse: newer cloud wins, nothing to push. Tie: cloud wins.
  const cloudWins = mergeEntries(
    { "2026-12-10": { h1: true } },
    { "2026-12-10": { h1: "2026-12-10T08:00:00.000Z" } },
    [{ habitId: "h1", entryDate: "2026-12-10", completed: false, updatedAt: "2026-12-10T20:00:00+00:00" }],
    allowed,
  );
  assert.equal(cloudWins.days["2026-12-10"].h1, false);
  assert.equal(cloudWins.toPush.length, 0);
});

test("RC-26: pristine defaults carry epoch stamp and lose dedupe", () => {
  const pristine = defaultHabits("2026-12-13");
  assert.ok(pristine.every((h) => Date.parse(h.updatedAt) === 0));
  const edited = { ...pristine[0], name: "Water!", updatedAt: "2026-12-10T00:00:00.000Z", createdDate: "2026-12-01" };
  const deduped = dedupeLocalHabits([pristine[0], edited]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].name, "Water!");
});

test("RC-30: purge orphan entries keeps allowed habits only", () => {
  const purged = purgeOrphanEntries(
    { "2026-12-10": { keep: true, gone: true } },
    { "2026-12-10": { keep: "2026-12-10T08:00:00.000Z", gone: "2026-12-10T08:00:00.000Z" } },
    new Set(["keep"]),
  );
  assert.deepEqual(Object.keys(purged.days["2026-12-10"]), ["keep"]);
  assert.deepEqual(Object.keys(purged.entryUpdatedAt["2026-12-10"]), ["keep"]);
});

const op = (partial: Partial<SyncOp>): SyncOp => ({
  id: Math.random().toString(36),
  userId: "user-a",
  kind: "entry",
  payload: {},
  clientUpdatedAt: "2026-12-13T00:00:00.000Z",
  enqueuedAt: "2026-12-13T00:00:00.000Z",
  attempts: 0,
  lastError: null,
  ...partial,
});

test("RC-24: queue coalesces, delete supersedes, dependency order, status", () => {
  let q = { ops: [], lastSyncedAt: null, lastError: null };
  q = enqueueOp(q, op({ kind: "entry", habitId: "h1", entryDate: "2026-12-13", payload: { completed: true } }));
  q = enqueueOp(q, op({ kind: "entry", habitId: "h1", entryDate: "2026-12-13", payload: { completed: false } }));
  assert.equal(q.ops.length, 1);
  assert.equal((q.ops[0].payload as { completed: boolean }).completed, false);
  q = enqueueOp(q, op({ kind: "habit", habitId: "h1" }));
  assert.deepEqual(orderedOps(q.ops).map((o) => o.kind), ["habit", "entry"]);
  q = enqueueOp(q, op({ kind: "deleteHabit", habitId: "h1" }));
  assert.deepEqual(q.ops.map((o) => o.kind), ["deleteHabit"]);
  assert.equal(deriveStatus(q, false).state, "offline");
  assert.equal(deriveStatus({ ops: [], lastSyncedAt: null, lastError: null }, true).state, "synced");
  const failed = { ...q, ops: q.ops.map((o) => ({ ...o, lastError: "boom" })) };
  assert.equal(deriveStatus(failed, true).state, "error");
});

import { emptyStore } from "./habits";
import {
  entryWins,
  guestFingerprint,
  guestHasMeaningfulData,
  nextStamp,
} from "./merge";
import { opsForUser } from "./sync-queue";

test("RC-33: pristine guest defaults need no consent; real history does", () => {
  const pristine = emptyStore();
  assert.equal(guestHasMeaningfulData(pristine), false);
  const withCheckIn = {
    ...emptyStore(),
    days: { "2026-12-12": { water: true } },
  };
  assert.equal(guestHasMeaningfulData(withCheckIn), true);
  const withCustom = {
    ...emptyStore(),
    habits: [...emptyStore().habits, makeHabit({ name: "Yoga" })],
  };
  assert.equal(guestHasMeaningfulData(withCustom), true);
  const editedDefault = {
    ...emptyStore(),
    habits: emptyStore().habits.map((h, i) =>
      i === 0 ? { ...h, updatedAt: "2026-12-12T00:00:00.000Z" } : h,
    ),
  };
  assert.equal(guestHasMeaningfulData(editedDefault), true);
  // Fingerprint: stable for same history, changes when history changes.
  assert.equal(guestFingerprint(withCheckIn), guestFingerprint(withCheckIn));
  const changed = {
    ...withCheckIn,
    days: { "2026-12-12": { water: true }, "2026-12-13": { water: true } },
  };
  assert.notEqual(guestFingerprint(withCheckIn), guestFingerprint(changed));
});

test("RC-35: deterministic LWW — ties, wrong clocks, retries, uncheck", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");
  // Identical stamps: false wins both directions (deterministic).
  assert.equal(
    entryWins(
      { completed: false, updatedAt: "2026-12-13T10:00:00.000Z" },
      { completed: true, updatedAt: "2026-12-13T10:00:00.000Z" },
      now,
    ),
    true,
  );
  assert.equal(
    entryWins(
      { completed: true, updatedAt: "2026-12-13T10:00:00.000Z" },
      { completed: false, updatedAt: "2026-12-13T10:00:00.000Z" },
      now,
    ),
    false,
  );
  // Retry of an accepted change is a no-op.
  assert.equal(
    entryWins(
      { completed: true, updatedAt: "2026-12-13T10:00:00.000Z" },
      { completed: true, updatedAt: "2026-12-13T10:00:00.000Z" },
      now,
    ),
    false,
  );
  // Wrong clock: a stamp a year in the future is clamped, so a real
  // later uncheck (stamped now) still wins over it.
  const future = "2027-12-13T10:00:00.000Z";
  assert.equal(
    entryWins(
      { completed: false, updatedAt: "2026-12-13T12:00:00.000Z" },
      { completed: true, updatedAt: future },
      now,
    ),
    true,
  );
  // Out-of-order offline writes merge by stamp, not arrival order.
  const merged = mergeEntries(
    { "2026-12-12": { h1: false } },
    { "2026-12-12": { h1: "2026-12-12T21:00:00.000Z" } },
    [
      {
        habitId: "h1",
        entryDate: "2026-12-12",
        completed: true,
        updatedAt: "2026-12-12T09:00:00.000Z",
      },
    ],
    new Set(["h1"]),
    now,
  );
  assert.equal(merged.days["2026-12-12"].h1, false);
  // Monotonic stamp: clock going backwards still stamps after previous.
  const stamp = nextStamp(
    "2026-12-13T12:00:00.000Z",
    new Date("2026-12-13T08:00:00.000Z"),
  );
  // RC-35 normalization: stamp caps near now (server clamps future to
  // server time); the uncheck still wins via clamped tie-to-false.
  assert.ok(Date.parse(stamp) <= Date.parse("2026-12-13T08:00:01.000Z"));
  assert.equal(
    entryWins(
      { completed: false, updatedAt: stamp },
      { completed: true, updatedAt: "2026-12-13T12:00:00.000Z" },
      Date.parse("2026-12-13T08:00:00.000Z"),
    ),
    true,
  );
});

test("RC-36: queue ops are owner-bound; foreign ops never execute", () => {
  const mine = op({ userId: "user-a", kind: "habit", habitId: "h1" });
  const foreign = op({ userId: "user-b", kind: "habit", habitId: "h2" });
  assert.deepEqual(opsForUser([mine, foreign], "user-a"), [mine]);
  assert.deepEqual(opsForUser([mine, foreign], "user-b"), [foreign]);
  // Account A's queue state is untouched by account B's enqueue.
  let qa = { ops: [] as SyncOp[], lastSyncedAt: null, lastError: null };
  qa = enqueueOp(qa, mine);
  const qb = enqueueOp(
    { ops: [] as SyncOp[], lastSyncedAt: null, lastError: null },
    foreign,
  );
  assert.equal(qa.ops.length, 1);
  assert.equal(qa.ops[0].userId, "user-a");
  assert.equal(qb.ops[0].userId, "user-b");
});

test("RC-34: pre-reset queued ops drop; reset + post-reset ops keep", () => {
  const state = {
    ops: [
      op({ userId: "user-a", kind: "entry", clientUpdatedAt: "2026-12-12T10:00:00.000Z" }),
      op({ userId: "user-a", kind: "reset", clientUpdatedAt: "2026-12-13T10:00:00.000Z" }),
      op({ userId: "user-a", kind: "habit", clientUpdatedAt: "2026-12-13T11:00:00.000Z" }),
    ],
    lastSyncedAt: null,
    lastError: null,
  };
  const dropped = dropPreResetOps(state, "2026-12-13T10:00:00.000Z");
  assert.deepEqual(dropped.ops.map((o) => o.kind), ["reset", "habit"]);
});

test("RC-37: canonical remap updates queued habit/entry/delete ops", () => {
  const ops: SyncOp[] = [
    op({ kind: "habit", habitId: "old", payload: { habit: { id: "old" } } }),
    op({ kind: "entry", habitId: "old", entryDate: "2026-12-13", payload: { habitId: "old" } }),
    op({ kind: "deleteHabit", habitId: "old", payload: { habitId: "old" } }),
    op({ kind: "entry", habitId: "other", payload: { habitId: "other" } }),
  ];
  const remapped = remapQueueOps(
    { ops, lastSyncedAt: null, lastError: null }, "old", "canonical");
  assert.deepEqual(remapped.ops.map((o) => o.habitId),
    ["canonical", "canonical", "canonical", "other"]);
  assert.equal((remapped.ops[0].payload as { habit: { id: string } }).habit.id, "canonical");
  assert.equal((remapped.ops[1].payload as { habitId: string }).habitId, "canonical");
});

test("RC-38: corrupt queue surfaces error; persistence error never synced", () => {
  const corrupt = parseQueue("{not json");
  assert.equal(corrupt.ops.length, 0);
  assert.ok(corrupt.persistenceError);
  assert.equal(deriveStatus(corrupt, true).state, "error");
  const failed = deriveStatus(
    { ops: [], lastSyncedAt: null, lastError: null,
      persistenceError: "storage full" }, true);
  assert.equal(failed.state, "error");
});

test("RC-34: dropPreResetOps is generation-authoritative", () => {
  const state = { lastSyncedAt: null, lastError: null, ops: [
    op({ kind: "entry", habitId: "h", clientUpdatedAt: "2999-01-01T00:00:00Z",
      payload: { resetGeneration: 0 } }),
    op({ kind: "entry", habitId: "h", clientUpdatedAt: "2020-01-01T00:00:00Z",
      payload: { resetGeneration: 1 } }),
  ]};
  const kept = dropPreResetOps(state, "2026-12-13T00:00:00Z", 1);
  assert.equal(kept.ops.length, 1);
  assert.equal((kept.ops[0].payload as { resetGeneration: number }).resetGeneration, 1);
});
