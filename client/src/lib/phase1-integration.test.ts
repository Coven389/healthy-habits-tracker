import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyScheduleChange,
  emptyStore,
  getStorePersistenceError,
  loadStore,
  makeHabit,
  saveStore,
  storageKey,
  type Store,
} from "./habits";
import { effectiveDailyGoal } from "./habit-math";
import { mergeEntries } from "./merge";
import {
  PAGINATION_ORDERS,
  STORAGE_MEMORY_ONLY_MESSAGE,
  applyResetAck,
  deriveStatus,
  dropPreResetOps,
  enqueueOp,
  fetchAllPages,
  hasPendingReset,
  loadQueue,
  monotonicResetGeneration,
  opsForUser,
  saveQueue,
  shouldRefreshOnFocus,
  type SyncOp,
  type SyncQueueState,
} from "./sync-queue";

const op = (partial: Partial<SyncOp>): SyncOp => ({
  id: Math.random().toString(36).slice(2),
  userId: "user-a",
  kind: "entry",
  payload: {},
  clientUpdatedAt: "2026-12-13T00:00:00.000Z",
  enqueuedAt: "2026-12-13T00:00:00.000Z",
  attempts: 0,
  lastError: null,
  ...partial,
});
const emptyQ = (): SyncQueueState => ({
  ops: [],
  lastSyncedAt: null,
  lastError: null,
});

// --- RC-34A: generation never regresses -----------------------------------

test("RC-34A: older ack never regresses generation or reset time", () => {
  const known = { resetGeneration: 3, resetAt: "2026-12-13T12:00:00.000Z" };
  // Stale ack for an earlier resetId (lost-ack retry landing late).
  assert.deepEqual(
    applyResetAck(known, {
      reset_generation: 2,
      reset_at: "2026-12-12T12:00:00.000Z",
    }),
    known,
  );
  // Newer SQL fields: current_* may be ahead of this reset's own ack
  // when another device reset again — current wins.
  assert.deepEqual(
    applyResetAck(known, {
      reset_generation: 3,
      reset_at: "2026-12-13T12:00:00.000Z",
      current_generation: 4,
      current_reset_at: "2026-12-13T13:00:00.000Z",
    }),
    { resetGeneration: 4, resetAt: "2026-12-13T13:00:00.000Z" },
  );
  // Only current_* present, only legacy present, neither, junk: safe.
  assert.equal(applyResetAck(known, { current_generation: 5 }).resetGeneration, 5);
  assert.equal(applyResetAck(known, { reset_generation: 6 }).resetGeneration, 6);
  assert.deepEqual(applyResetAck(known, null), known);
  assert.deepEqual(applyResetAck(known, {}), known);
  assert.deepEqual(
    applyResetAck(known, { current_generation: "x", current_reset_at: "junk" }),
    known,
  );
  assert.equal(monotonicResetGeneration(3, 1, undefined, "2"), 3);
  assert.equal(monotonicResetGeneration(3, 7), 7);
});

test("integration multi-device: reset on A, stale device B cannot regress or re-upload", () => {
  // Device A resets: generation 0 -> 1. Device B still holds gen-0 ops.
  const ackA = applyResetAck(
    { resetGeneration: 0, resetAt: null },
    { reset_generation: 1, reset_at: "2026-12-13T10:00:00.000Z", current_generation: 1, current_reset_at: "2026-12-13T10:00:00.000Z" },
  );
  assert.equal(ackA.resetGeneration, 1);
  // B then resets too (gen 2); A's late duplicate ack for gen 1 arrives.
  const afterB = applyResetAck(ackA, { current_generation: 2, current_reset_at: "2026-12-13T11:00:00.000Z" });
  const lateA = applyResetAck(afterB, { reset_generation: 1, reset_at: "2026-12-13T10:00:00.000Z" });
  assert.deepEqual(lateA, afterB);
  // B's pre-reset queued uploads drop; post-reset (gen 2) work keeps.
  const queue: SyncQueueState = {
    ...emptyQ(),
    ops: [
      op({ kind: "entry", habitId: "h", payload: { resetGeneration: 0 } }),
      op({ kind: "habit", habitId: "h", payload: { resetGeneration: 1 } }),
      op({ kind: "entry", habitId: "h2", payload: { resetGeneration: 2 } }),
    ],
  };
  const kept = dropPreResetOps(queue, afterB.resetAt!, afterB.resetGeneration);
  assert.equal(kept.ops.length, 1);
  assert.equal(kept.ops[0].habitId, "h2");
});

// --- RC-34B: reset pending pauses intervening changes ----------------------

test("RC-34B: pending reset prevents habit/entry/settings/delete; duplicate reset keeps resetId", () => {
  let q = emptyQ();
  q = enqueueOp(q, op({ kind: "entry", habitId: "h1", entryDate: "2026-12-13" }));
  // Reset supersedes pre-reset queued work (user asked to delete it).
  const resetOp = op({ id: "reset-1", kind: "reset", payload: { resetId: "r1" } });
  q = enqueueOp(q, resetOp);
  assert.deepEqual(q.ops.map((o) => o.kind), ["reset"]);
  assert.equal(hasPendingReset(q.ops, "user-a"), true);
  // Every intervening mutation kind is prevented, queue unchanged.
  for (const kind of ["habit", "entry", "settings", "deleteHabit"] as const) {
    const next = enqueueOp(q, op({ kind, habitId: "h9", entryDate: "2026-12-13" }));
    assert.deepEqual(next.ops.map((o) => o.id), ["reset-1"], kind);
  }
  // A second reset request does not replace the resetId (idempotent
  // retry after a lost ack must not delete post-reset data).
  const again = enqueueOp(q, op({ id: "reset-2", kind: "reset", payload: { resetId: "r2" } }));
  assert.deepEqual(again.ops.map((o) => o.id), ["reset-1"]);
  // After ack (op removed) mutations flow again.
  const acked = { ...q, ops: [] };
  assert.equal(enqueueOp(acked, op({ kind: "entry", habitId: "h1" })).ops.length, 1);
});

test("integration account switch: A's pending reset neither blocks nor executes under B", () => {
  let qa = enqueueOp(emptyQ(), op({ userId: "user-a", kind: "reset" }));
  let qb = emptyQ();
  qb = enqueueOp(qb, op({ userId: "user-b", kind: "entry", habitId: "hb" }));
  assert.equal(qb.ops.length, 1);
  assert.equal(hasPendingReset(qb.ops, "user-b"), false);
  // Even if A's reset somehow sat in B's queue file, it is not B's to run.
  const mixed = [...qa.ops, ...qb.ops];
  assert.deepEqual(opsForUser(mixed, "user-b").map((o) => o.kind), ["entry"]);
  assert.deepEqual(opsForUser(mixed, "user-a").map((o) => o.kind), ["reset"]);
  qa = enqueueOp(qa, op({ userId: "user-a", kind: "settings" }));
  assert.equal(qa.ops.length, 1); // still paused for A
});

// --- RC-38: storage failure is explicit memory-only ------------------------

test("RC-38: storage failure copy says memory-only and lost on close", () => {
  assert.match(STORAGE_MEMORY_ONLY_MESSAGE, /only in memory/);
  assert.match(STORAGE_MEMORY_ONLY_MESSAGE, /will be lost if you close/);
  const status = deriveStatus(
    { ops: [], lastSyncedAt: null, lastError: null, persistenceError: STORAGE_MEMORY_ONLY_MESSAGE },
    true,
  );
  assert.equal(status.state, "error");
  if (status.state === "error") assert.equal(status.error, STORAGE_MEMORY_ONLY_MESSAGE);
});

function stubWindow(localStorage: unknown) {
  (globalThis as Record<string, unknown>).window = {
    localStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}
function unstubWindow() {
  delete (globalThis as Record<string, unknown>).window;
}

test("integration storage failure: store + queue survive in memory, recover when storage returns", () => {
  const userId = "storage-failure-user";
  const backing = new Map<string, string>();
  let blocked = true;
  stubWindow({
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error("QuotaExceededError");
      backing.set(k, v);
    },
    removeItem: (k: string) => backing.delete(k),
  });
  try {
    const store: Store = { ...emptyStore(), profile: { firstName: "Niyi" } };
    assert.equal(saveStore(store, userId), false);
    assert.equal(getStorePersistenceError(userId), STORAGE_MEMORY_ONLY_MESSAGE);
    // Newest data is readable from memory, not silently reverted.
    assert.equal(loadStore(userId).profile?.firstName, "Niyi");
    assert.equal(backing.has(storageKey(userId)), false);

    const queue: SyncQueueState = {
      ...emptyQ(),
      ops: [op({ userId, kind: "entry", habitId: "h1" })],
    };
    assert.equal(saveQueue(userId, queue), false);
    const loaded = loadQueue(userId);
    assert.equal(loaded.ops.length, 1);
    assert.equal(loaded.persistenceError, STORAGE_MEMORY_ONLY_MESSAGE);
    assert.equal(deriveStatus(loaded, true).state, "error");

    // Storage recovers: retry persists and clears the warning.
    blocked = false;
    assert.equal(saveStore(loadStore(userId), userId), true);
    assert.equal(getStorePersistenceError(userId), null);
    assert.equal(JSON.parse(backing.get(storageKey(userId))!).profile.firstName, "Niyi");
    assert.equal(saveQueue(userId, loaded), true);
    assert.equal(loadQueue(userId).persistenceError ?? null, null);
    assert.equal(loadQueue(userId).ops.length, 1);
  } finally {
    unstubWindow();
  }
});

// --- RC-39: pagination ------------------------------------------------------

test("RC-39: unique deterministic orderings for every paginated table", () => {
  assert.deepEqual(PAGINATION_ORDERS.habits, ["id"]);
  assert.deepEqual(PAGINATION_ORDERS.habit_entries, [
    "entry_date",
    "habit_id",
    "habit_key",
  ]);
  assert.deepEqual(PAGINATION_ORDERS.habit_schedule_history, [
    "habit_id",
    "effective_from",
  ]);
  assert.deepEqual(PAGINATION_ORDERS.habit_deletions, ["habit_id"]);
});

interface EntryRow {
  entry_date: string;
  habit_id: string;
  habit_key: string | null;
  completed: boolean;
  updated_at: string;
}
function syntheticEntries(count: number): EntryRow[] {
  // 5 habits sharing each date: entry_date alone is NOT unique, which
  // is exactly the page-boundary hazard RC-39 fixes.
  const rows: EntryRow[] = [];
  for (let i = 0; i < count; i += 1) {
    const day = Math.floor(i / 5);
    const date = new Date(Date.UTC(2020, 0, 1 + day)).toISOString().slice(0, 10);
    rows.push({
      entry_date: date,
      habit_id: `habit-${i % 5}`,
      habit_key: null,
      completed: i % 2 === 0,
      updated_at: `${date}T12:00:00.000Z`,
    });
  }
  return rows.sort(
    (a, b) =>
      a.entry_date.localeCompare(b.entry_date) ||
      a.habit_id.localeCompare(b.habit_id),
  );
}
const entryKey = (r: EntryRow) => `${r.entry_date}:${r.habit_id}:${r.habit_key ?? ""}`;

test("RC-39: 2500+ synthetic entries paginate completely, no dupes or gaps", async () => {
  const rows = syntheticEntries(2500);
  const ranges: Array<[number, number]> = [];
  const result = await fetchAllPages<EntryRow>(
    async (from, to) => {
      ranges.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    },
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.equal(result.error, null);
  assert.equal(result.data.length, 2500);
  assert.equal(new Set(result.data.map(entryKey)).size, 2500);
  assert.deepEqual(result.data, rows);
  // 1000 + 1000 + 500, then one empty probe: a short page might be a
  // server cap rather than the end, so completeness is proven, not assumed.
  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999], [2500, 3499]]);
});

test("integration complete history: paginated pull merges all 2500 entries", async () => {
  const rows = syntheticEntries(2500);
  const { data, error } = await fetchAllPages<EntryRow>(
    async (from, to) => ({ data: rows.slice(from, to + 1), error: null }),
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.equal(error, null);
  const merged = mergeEntries(
    {},
    {},
    data.map((r) => ({
      habitId: r.habit_id,
      entryDate: r.entry_date,
      completed: r.completed,
      updatedAt: r.updated_at,
    })),
    new Set(["habit-0", "habit-1", "habit-2", "habit-3", "habit-4"]),
  );
  const total = Object.values(merged.days).reduce(
    (sum, day) => sum + Object.keys(day).length,
    0,
  );
  assert.equal(total, 2500);
  assert.equal(Object.keys(merged.days).length, 500);
});

test("RC-39: page-limit handling — server cap, exact multiple, errors, runaway pages", async () => {
  const rows = syntheticEntries(2500);
  // Server caps each response at 400 despite a 1000-row request:
  // advancing by rows actually returned must not skip 600-row gaps.
  const capped = await fetchAllPages<EntryRow>(
    async (from, to) => ({
      data: rows.slice(from, Math.min(to + 1, from + 400)),
      error: null,
    }),
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.equal(capped.error, null);
  assert.deepEqual(capped.data, rows);

  // Exact page multiple terminates via the empty probe.
  const exact = await fetchAllPages<number>(
    async (from, to) => ({
      data: Array.from({ length: 2000 }, (_, i) => i).slice(from, to + 1),
      error: null,
    }),
    { pageSize: 1000 },
  );
  assert.equal(exact.data.length, 2000);
  assert.equal(exact.error, null);

  // Empty table.
  const none = await fetchAllPages<number>(async () => ({ data: [], error: null }));
  assert.deepEqual(none, { data: [], error: null });

  // Mid-pagination error surfaces with rows so far, never silent-truncates.
  let call = 0;
  const failed = await fetchAllPages<EntryRow>(
    async (from, to) => {
      call += 1;
      return call === 2
        ? { data: null, error: { message: "boom" } }
        : { data: rows.slice(from, to + 1), error: null };
    },
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.equal(failed.error?.message, "boom");
  assert.equal(failed.data.length, 1000);

  // Range ignored (page larger than requested) fails loudly.
  const oversized = await fetchAllPages<EntryRow>(
    async () => ({ data: rows.slice(0, 1500), error: null }),
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.match(oversized.error?.message ?? "", /more than the 1000 requested/);

  // Same page forever (non-progressing) fails instead of looping.
  const stuck = await fetchAllPages<EntryRow>(
    async () => ({ data: rows.slice(0, 1000), error: null }),
    { pageSize: 1000, keyOf: entryKey },
  );
  assert.match(stuck.error?.message ?? "", /no progress/);
});

test("RC-39: focus/visibility refresh is visible-only and throttled", () => {
  assert.equal(shouldRefreshOnFocus(0, 100000, true), true);
  assert.equal(shouldRefreshOnFocus(100000, 100001, true), false);
  assert.equal(shouldRefreshOnFocus(0, 100000, false), false);
  assert.equal(shouldRefreshOnFocus(100000, 115000, true), true);
});

// --- RC-40: effectiveDailyGoal caps at fixed obligations only ---------------

test("RC-40: daily goal cap excludes flexible habits (mixed fixed/flexible)", () => {
  const SUN = "2026-12-13"; // Sunday
  const fixed1 = makeHabit({ id: "f1", name: "Fixed 1", createdDate: "2026-12-01" }, "2026-12-01");
  const fixed2 = makeHabit({ id: "f2", name: "Fixed 2", createdDate: "2026-12-01" }, "2026-12-01");
  let flex = makeHabit({ id: "x1", name: "Flex", createdDate: "2026-12-01" }, "2026-12-01");
  flex = applyScheduleChange(
    flex,
    { scheduleDays: [0, 1, 2, 3, 4, 5, 6], targetPerWeek: 3 },
    "2026-12-01",
  );
  let flex2 = makeHabit({ id: "x2", name: "Flex 2", createdDate: "2026-12-01" }, "2026-12-01");
  flex2 = applyScheduleChange(
    flex2,
    { scheduleDays: [0, 1, 2, 3, 4, 5, 6], targetPerWeek: 2 },
    "2026-12-01",
  );
  const store: Store = { ...emptyStore(), habits: [fixed1, fixed2, flex, flex2] };
  store.settings.dailyGoal = 10;
  // 4 scheduled today, but only 2 are fixed obligations.
  assert.equal(effectiveDailyGoal(store, SUN), 2);
  store.settings.dailyGoal = 1;
  assert.equal(effectiveDailyGoal(store, SUN), 1);
  store.settings.dailyGoal = null;
  assert.equal(effectiveDailyGoal(store, SUN), null);

  // Flexible-only day: no daily goal at all, however high the setting.
  const flexOnly: Store = { ...emptyStore(), habits: [flex, flex2] };
  flexOnly.settings.dailyGoal = 5;
  assert.equal(effectiveDailyGoal(flexOnly, SUN), null);

  // Fixed habit resting today (Mon/Wed) + flexible scheduled: still null.
  let weekdayFixed = makeHabit({ id: "wf", name: "Weekday", createdDate: "2026-12-01" }, "2026-12-01");
  weekdayFixed = applyScheduleChange(
    weekdayFixed,
    { scheduleDays: [1, 3], targetPerWeek: 2 },
    "2026-12-01",
  );
  const resting: Store = { ...emptyStore(), habits: [weekdayFixed, flex] };
  resting.settings.dailyGoal = 5;
  assert.equal(effectiveDailyGoal(resting, SUN), null); // Sunday: fixed rests
  assert.equal(effectiveDailyGoal(resting, "2026-12-14"), 1); // Monday: 1 fixed
});
