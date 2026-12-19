import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  defaultHabits,
  emptyStore,
  makeHabit,
  storageKey,
  type HabitDef,
  type Settings,
  type Store,
} from "./habits";
import {
  dedupeLocalHabits,
  entryWins,
  filterDeletedElsewhere,
  guestFingerprint,
  guestHasMeaningfulData,
  isNewer,
  mergeEntries,
  nextStamp,
  planMerge,
  purgeOrphanEntries,
  sourceKeyIdRemap,
  type CloudEntry,
} from "./merge";
import {
  RESET_IN_PROGRESS_MESSAGE,
  applyResetAck,
  deriveStatus,
  dropPreResetOps,
  enqueueOp,
  hasPendingReset,
  monotonicResetGeneration,
  opsForUser,
  orderedOps,
  parseQueue,
  queueKey,
  type SyncOp,
  type SyncQueueState,
  type SyncStatus,
} from "./sync-queue";

/**
 * SIMULATION ONLY — manual items 2 and 4-8 of MANUAL_E2E_VISUAL_PASS.md.
 *
 * This file is NOT an isolated-Neon run and NOT the manual E2E pass. It
 * makes no network, auth, RLS, RPC, browser, or UI calls, uses only
 * synthetic ids, and does not change the manual score (still 0/12 until
 * Niyi runs the items in an isolated Neon environment). Account items
 * must still not be run against production.
 *
 * Why a simulation: the real merge/flush/reset execution lives embedded
 * in sync.ts (mergeOnce/flushQueue/executeOp, Neon-bound, unexported),
 * clear-cache in hooks/use-habits.ts, and sign-out purge in
 * hooks/use-auth.ts. Per instructions, production code is not refactored
 * to export those internals for this test. Instead MockCloud + SimDevice
 * below mirror those documented contracts in memory, while every
 * decision that has an exported pure primitive uses the real code:
 * store/merge/sync-queue/habits APIs (storageKey, queueKey, planMerge,
 * mergeEntries, entryWins, nextStamp, guestHasMeaningfulData,
 * guestFingerprint, enqueueOp, orderedOps, opsForUser, deriveStatus,
 * dropPreResetOps, applyResetAck, monotonicResetGeneration, ...).
 *
 * Deliberate simplifications, so nobody over-claims from a green run:
 * - flush()/pull() are explicit synchronous steps; production flushes
 *   and merges asynchronously (enqueue -> flushQueue, sign-in/focus/
 *   online -> mergeOnSignIn).
 * - MockCloud enforces only the client-visible contracts mirrored here
 *   (entry LWW incl. tie-to-false, pre-reset generation rejection,
 *   resetId idempotence, habit/entry upsert by id). It proves nothing
 *   about Neon schema, triggers, RLS, auth, or the real reset RPC.
 * - If this simulation and production ever diverge, production and the
 *   manual isolated-Neon pass win. The drift-guard test at the bottom
 *   only checks that the mirrored contract strings still exist in
 *   production source; it does not execute them.
 *
 * Item 4 note: simulation found guest default-habit history could be
 * lost when dedupe dropped the guest default before source-key remap.
 * Production now uses sourceKeyIdRemap over pre-dedupe guest habits;
 * isolated-Neon/manual verification of default-habit import is still
 * required before claiming item 4 passes.
 */

const DAY = "2026-12-15";
const DAY2 = "2026-12-16";
const NOW_MS = Date.parse("2026-12-31T00:00:00.000Z");
const USER_A = "sim-user-a";
const USER_B = "sim-user-b";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function seedStore(habits: HabitDef[] = defaultHabits("2026-12-01")): Store {
  return { ...emptyStore(), habits: clone(habits), days: {}, entryUpdatedAt: {} };
}

function cloudDefaultHabits(): HabitDef[] {
  return defaultHabits("2026-12-01").map((h, i) => ({
    ...h,
    id: uuid(i + 1),
    updatedAt: "2026-12-01T08:00:00.000Z",
  }));
}

function bySourceKey(habits: HabitDef[], sourceKey: string): HabitDef {
  const habit = habits.find((h) => h.sourceKey === sourceKey);
  assert.ok(habit, `habit with sourceKey ${sourceKey}`);
  return habit;
}

function customHabit(id: string, name: string, updatedAt: string): HabitDef {
  return {
    ...makeHabit({ id, name, createdDate: "2026-12-01" }, "2026-12-01"),
    updatedAt,
  };
}

/** Mirror of sync.ts remapDays (unexported): id remap with LWW collisions. */
function remapDays(
  store: Store,
  idMap: Map<string, string>,
): { days: Store["days"]; entryUpdatedAt: Store["entryUpdatedAt"] } {
  const days: Store["days"] = {};
  const stamps: Store["entryUpdatedAt"] = {};
  for (const [date, day] of Object.entries(store.days)) {
    for (const [habitId, done] of Object.entries(day)) {
      const mapped = idMap.get(habitId) ?? habitId;
      const stamp =
        store.entryUpdatedAt[date]?.[habitId] ?? `${date}T12:00:00.000Z`;
      const existingStamp = stamps[date]?.[mapped];
      if (
        !existingStamp ||
        entryWins(
          { completed: done, updatedAt: stamp },
          { completed: days[date][mapped], updatedAt: existingStamp },
          NOW_MS,
        )
      ) {
        (days[date] ??= {})[mapped] = done;
        (stamps[date] ??= {})[mapped] = stamp;
      }
    }
  }
  return { days, entryUpdatedAt: stamps };
}

/**
 * Mirror of the consent decision embedded in sync.ts mergeOnce (RC-33),
 * using the real exported guestHasMeaningfulData/guestFingerprint.
 */
function guestImportDecision(
  guest: Store,
  account: Store,
  userId: string,
  forceGuestImport: boolean,
) {
  const importedHere = guest.mergedIntoUserIds.includes(userId);
  const meaningful = guestHasMeaningfulData(guest);
  const fingerprint = meaningful ? guestFingerprint(guest) : null;
  const declined =
    fingerprint !== null &&
    account.guestImportDeclinedFingerprint === fingerprint;
  const doImport = !importedHere && meaningful && forceGuestImport;
  const pendingGuestImport =
    !importedHere && meaningful && !declined && !doImport;
  return { importedHere, meaningful, fingerprint, declined, doImport, pendingGuestImport };
}

interface CloudAccount {
  habits: Map<string, HabitDef>;
  entries: Map<string, CloudEntry>;
  settings: Settings;
  settingsUpdatedAt: string;
  resetGeneration: number;
  resetAt: string | null;
  resetAcks: Map<string, { reset_generation: number; reset_at: string }>;
}

class MockCloud {
  private accounts = new Map<string, CloudAccount>();
  /** One-shot simulated network failure for the next applyOp. */
  failNextApply = false;

  account(userId: string): CloudAccount {
    let acct = this.accounts.get(userId);
    if (!acct) {
      acct = {
        habits: new Map(cloudDefaultHabits().map((h) => [h.id, h])),
        entries: new Map(),
        settings: { weekStart: 1, dailyGoal: null, timezone: null },
        settingsUpdatedAt: "1970-01-01T00:00:00.000Z",
        resetGeneration: 0,
        resetAt: null,
        resetAcks: new Map(),
      };
      this.accounts.set(userId, acct);
    }
    return acct;
  }

  habitsFor(userId: string): HabitDef[] {
    return clone([...this.account(userId).habits.values()]).sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
  }

  entriesFor(userId: string): CloudEntry[] {
    return clone([...this.account(userId).entries.values()]);
  }

  entryFor(userId: string, date: string, habitId: string): CloudEntry | undefined {
    return this.account(userId).entries.get(`${date}|${habitId}`);
  }

  applyEntry(userId: string, entry: CloudEntry, resetGeneration: number) {
    const acct = this.account(userId);
    if (resetGeneration < acct.resetGeneration) {
      throw new Error("account_reset: pre-reset entry rejected (simulation)");
    }
    const key = `${entry.entryDate}|${entry.habitId}`;
    const incumbent = acct.entries.get(key);
    if (!incumbent || entryWins(entry, incumbent, NOW_MS)) {
      acct.entries.set(key, clone(entry));
    }
    // Losing/stale/replayed writes are no-ops, never resurrections.
  }

  applyHabit(userId: string, habit: HabitDef, resetGeneration: number) {
    const acct = this.account(userId);
    if (resetGeneration < acct.resetGeneration) {
      throw new Error("account_reset: pre-reset habit rejected (simulation)");
    }
    const existing = acct.habits.get(habit.id);
    if (!existing || !isNewer(existing.updatedAt, habit.updatedAt)) {
      acct.habits.set(habit.id, clone(habit));
    }
  }

  /** Idempotent per resetId, like the real reset RPC contract (RC-34). */
  reset(userId: string, resetId: string, resetAt: string) {
    const acct = this.account(userId);
    const prior = acct.resetAcks.get(resetId);
    if (!prior) {
      acct.resetGeneration += 1;
      acct.resetAt = resetAt;
      acct.entries.clear();
      acct.habits = new Map(cloudDefaultHabits().map((h) => [h.id, h]));
      acct.settings = { weekStart: 1, dailyGoal: null, timezone: null };
      acct.settingsUpdatedAt = resetAt;
      acct.resetAcks.set(resetId, {
        reset_generation: acct.resetGeneration,
        reset_at: resetAt,
      });
    }
    const ack = acct.resetAcks.get(resetId)!;
    return {
      ...ack,
      current_generation: acct.resetGeneration,
      current_reset_at: acct.resetAt,
    };
  }

  applyOp(userId: string, op: SyncOp): unknown {
    if (this.failNextApply) {
      this.failNextApply = false;
      throw new Error("simulated network failure");
    }
    const acct = this.account(userId);
    const payload = (op.payload ?? {}) as Record<string, unknown>;
    const gen = (payload.resetGeneration as number | undefined) ?? 0;
    switch (op.kind) {
      case "habit":
        this.applyHabit(userId, payload.habit as HabitDef, gen);
        return null;
      case "deleteHabit": {
        acct.habits.delete(op.habitId!);
        for (const [key, entry] of acct.entries) {
          if (entry.habitId === op.habitId) acct.entries.delete(key);
        }
        return null;
      }
      case "entry":
        this.applyEntry(
          userId,
          {
            habitId: payload.habitId as string,
            entryDate: payload.entryDate as string,
            completed: payload.completed as boolean,
            updatedAt: payload.updatedAt as string,
          },
          gen,
        );
        return null;
      case "settings": {
        const updatedAt = payload.updatedAt as string;
        if (!isNewer(acct.settingsUpdatedAt, updatedAt)) {
          acct.settings = clone(payload.settings as Settings);
          acct.settingsUpdatedAt = updatedAt;
        }
        return null;
      }
      case "reset":
        return this.reset(
          userId,
          payload.resetId as string,
          payload.resetAt as string,
        );
    }
  }
}

class SimDevice {
  /** Simulated localStorage: namespace key -> JSON string. */
  readonly storage = new Map<string, string>();
  currentUserId: string | null = null;
  online = true;
  private seq = 0;

  constructor(
    readonly name: string,
    private cloud: MockCloud,
    private clock: string,
  ) {}

  setClock(iso: string) {
    this.clock = iso;
  }

  readStore(userId: string | null = this.currentUserId): Store {
    const raw = this.storage.get(storageKey(userId));
    return raw ? (JSON.parse(raw) as Store) : seedStore();
  }

  writeStore(store: Store, userId: string | null = this.currentUserId) {
    this.storage.set(storageKey(userId), JSON.stringify(store));
  }

  readQueue(userId: string | null = this.currentUserId): SyncQueueState {
    if (!userId) return { ops: [], lastSyncedAt: null, lastError: null };
    return parseQueue(this.storage.get(queueKey(userId)) ?? null);
  }

  writeQueue(queue: SyncQueueState, userId: string) {
    this.storage.set(queueKey(userId), JSON.stringify(queue));
  }

  switchUser(userId: string | null): Store {
    this.currentUserId = userId;
    return this.readStore(userId);
  }

  pendingCount(userId: string | null = this.currentUserId): number {
    return userId ? opsForUser(this.readQueue(userId).ops, userId).length : 0;
  }

  status(): SyncStatus {
    return deriveStatus(this.readQueue(), this.online);
  }

  private resetBlocked(): boolean {
    return (
      this.currentUserId !== null &&
      hasPendingReset(this.readQueue().ops, this.currentUserId)
    );
  }

  /** Mirror of sync.ts enqueue: owner-bound, generation-stamped, coalesced. */
  enqueue(
    kind: SyncOp["kind"],
    partial: Partial<SyncOp> & { payload: unknown },
  ): boolean {
    const userId = this.currentUserId;
    if (!userId) return false;
    const queue = this.readQueue(userId);
    if (hasPendingReset(queue.ops, userId)) return false;
    this.seq += 1;
    const payload =
      partial.payload && typeof partial.payload === "object"
        ? {
            ...(partial.payload as Record<string, unknown>),
            resetGeneration:
              (partial.payload as { resetGeneration?: number })
                .resetGeneration ?? this.readStore(userId).resetGeneration,
          }
        : partial.payload;
    const op: SyncOp = {
      id: `${this.name}-op-${this.seq}`,
      userId,
      kind,
      habitId: partial.habitId,
      entryDate: partial.entryDate,
      payload,
      clientUpdatedAt: partial.clientUpdatedAt ?? this.clock,
      // Distinct FIFO stamps even when several ops share one clock tick.
      enqueuedAt: new Date(Date.parse(this.clock) + this.seq).toISOString(),
      attempts: 0,
      lastError: null,
    };
    this.writeQueue(enqueueOp(queue, op), userId);
    return true;
  }

  /** Mirror of use-habits toggleHabit. Returns an error message or null. */
  toggle(habitId: string, date: string = DAY): string | null {
    if (this.resetBlocked()) return RESET_IN_PROGRESS_MESSAGE;
    const store = this.readStore();
    const nextValue = !store.days[date]?.[habitId];
    const stamp = nextStamp(
      store.entryUpdatedAt[date]?.[habitId],
      new Date(this.clock),
    );
    this.writeStore({
      ...store,
      days: {
        ...store.days,
        [date]: { ...(store.days[date] ?? {}), [habitId]: nextValue },
      },
      entryUpdatedAt: {
        ...store.entryUpdatedAt,
        [date]: { ...(store.entryUpdatedAt[date] ?? {}), [habitId]: stamp },
      },
    });
    if (this.currentUserId) {
      const habit = store.habits.find((h) => h.id === habitId);
      this.enqueue("entry", {
        habitId,
        entryDate: date,
        clientUpdatedAt: stamp,
        payload: {
          entryDate: date,
          habitId,
          completed: nextValue,
          updatedAt: stamp,
          sourceKey: habit?.source === "default" ? habit.sourceKey : null,
        },
      });
    }
    return null;
  }

  addHabit(habit: HabitDef): string | null {
    if (this.resetBlocked()) return RESET_IN_PROGRESS_MESSAGE;
    const store = this.readStore();
    const withOrder = {
      ...habit,
      sortOrder: Math.max(0, ...store.habits.map((h) => h.sortOrder)) + 1,
    };
    this.writeStore({ ...store, habits: [...store.habits, withOrder] });
    if (this.currentUserId) {
      this.enqueue("habit", {
        habitId: withOrder.id,
        clientUpdatedAt: withOrder.updatedAt,
        payload: { habit: withOrder, allowSourceRecreate: true },
      });
    }
    return null;
  }

  editHabitName(habitId: string, name: string): string | null {
    if (this.resetBlocked()) return RESET_IN_PROGRESS_MESSAGE;
    const store = this.readStore();
    const habit = store.habits.find((h) => h.id === habitId);
    assert.ok(habit, `habit ${habitId} on ${this.name}`);
    const next = {
      ...habit,
      name,
      updatedAt: nextStamp(habit.updatedAt, new Date(this.clock)),
    };
    this.writeStore({
      ...store,
      habits: store.habits.map((h) => (h.id === habitId ? next : h)),
    });
    if (this.currentUserId) {
      this.enqueue("habit", {
        habitId,
        clientUpdatedAt: next.updatedAt,
        payload: { habit: next },
      });
    }
    return null;
  }

  setSettings(settings: Settings): string | null {
    if (this.resetBlocked()) return RESET_IN_PROGRESS_MESSAGE;
    const store = this.readStore();
    this.writeStore({
      ...store,
      settings,
      settingsUpdatedAt: this.clock,
    });
    if (this.currentUserId) {
      this.enqueue("settings", {
        clientUpdatedAt: this.clock,
        payload: { settings, updatedAt: this.clock },
      });
    }
    return null;
  }

  requestReset(resetId: string): boolean {
    return this.enqueue("reset", {
      clientUpdatedAt: this.clock,
      payload: { resetId, resetAt: this.clock },
    });
  }

  private purgeLocalHabit(userId: string, habitId: string) {
    const store = this.readStore(userId);
    const allowed = new Set(
      store.habits.filter((h) => h.id !== habitId).map((h) => h.id),
    );
    const purged = purgeOrphanEntries(store.days, store.entryUpdatedAt, allowed);
    this.writeStore(
      {
        ...store,
        habits: store.habits.filter((h) => h.id !== habitId),
        days: purged.days,
        entryUpdatedAt: purged.entryUpdatedAt,
        syncedHabitIds: store.syncedHabitIds.filter((id) => id !== habitId),
        overflowHabits: store.overflowHabits.filter((h) => h.id !== habitId),
      },
      userId,
    );
  }

  /** Mirror of sync.ts executeOp reset ack handling (RC-34A/34B). */
  private applyResetAckLocal(userId: string, ack: unknown) {
    const before = this.readStore(userId);
    const acked = applyResetAck(
      { resetGeneration: before.resetGeneration, resetAt: before.resetAt },
      ack,
    );
    const resetAt = acked.resetAt ?? this.clock;
    this.writeStore(
      {
        ...seedStore(),
        profile: before.profile,
        resetAt,
        resetGeneration: acked.resetGeneration,
      },
      userId,
    );
    this.writeQueue(
      dropPreResetOps(this.readQueue(userId), resetAt, acked.resetGeneration),
      userId,
    );
  }

  /**
   * Mirror of sync.ts flushQueue: owner-bound ops only, dependency
   * order, ack-only removal, failures stay queued with lastError,
   * pre-reset/deleted rejections drop the op. Explicit step here;
   * production flushes automatically on enqueue/online/sign-in.
   */
  flush(): { flushed: number; error: string | null } {
    const userId = this.currentUserId;
    if (!userId || !this.online) return { flushed: 0, error: null };
    let flushed = 0;
    for (let guard = 0; guard < 100; guard += 1) {
      const queue = this.readQueue(userId);
      const [op] = orderedOps(opsForUser(queue.ops, userId));
      if (!op) return { flushed, error: null };
      let ack: unknown;
      try {
        ack = this.cloud.applyOp(userId, op);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("account_reset") && op.kind === "entry") {
          const q = this.readQueue(userId);
          this.writeQueue(
            { ...q, ops: q.ops.filter((o) => o.id !== op.id), lastSyncedAt: this.clock },
            userId,
          );
          continue;
        }
        if (
          (message.includes("habit_deleted") ||
            message.includes("account_reset")) &&
          op.habitId
        ) {
          this.purgeLocalHabit(userId, op.habitId);
          const q = this.readQueue(userId);
          this.writeQueue(
            { ...q, ops: q.ops.filter((o) => o.id !== op.id), lastSyncedAt: this.clock },
            userId,
          );
          continue;
        }
        const q = this.readQueue(userId);
        this.writeQueue(
          {
            ...q,
            lastError: message,
            ops: q.ops.map((o) =>
              o.id === op.id
                ? { ...o, attempts: o.attempts + 1, lastError: message }
                : o,
            ),
          },
          userId,
        );
        return { flushed, error: message };
      }
      if (op.kind === "reset") this.applyResetAckLocal(userId, ack);
      const q = this.readQueue(userId);
      this.writeQueue(
        {
          ...q,
          lastError: null,
          lastSyncedAt: this.clock,
          ops: q.ops.filter((o) => o.id !== op.id),
        },
        userId,
      );
      flushed += 1;
      // Production pulls reseeded defaults after a reset ack.
      if (op.kind === "reset") this.pull();
    }
    throw new Error("flush guard tripped (simulation bug)");
  }

  /**
   * Mirror of sync.ts mergeOnce's client-visible contract: flush first,
   * pending reset pauses merging, guest import only with consent,
   * cloud-reset purge, planMerge + entry LWW, settings LWW.
   */
  pull(opts: { forceGuestImport?: boolean } = {}): { error: string | null } {
    const userId = this.currentUserId;
    assert.ok(userId, "pull requires a signed-in simulation user");
    if (this.online) {
      const flushed = this.flush();
      if (flushed.error) return { error: flushed.error };
    }
    if (hasPendingReset(this.readQueue(userId).ops, userId)) {
      return { error: null }; // namespace intact until reset acks
    }
    const acct = this.cloud.account(userId);
    const guest = this.readStore(null);
    const accountSnapshot = this.readStore(userId);
    const decision = guestImportDecision(
      guest,
      accountSnapshot,
      userId,
      Boolean(opts.forceGuestImport),
    );

    let local: Store = { ...accountSnapshot };
    if (decision.doImport) {
      local = {
        ...accountSnapshot,
        habits: dedupeLocalHabits([
          ...accountSnapshot.habits,
          ...guest.habits,
        ]),
        days: clone(accountSnapshot.days),
        entryUpdatedAt: clone(accountSnapshot.entryUpdatedAt),
        profile: accountSnapshot.profile ?? guest.profile,
        settings:
          Date.parse(guest.settingsUpdatedAt) >
          Date.parse(accountSnapshot.settingsUpdatedAt)
            ? guest.settings
            : accountSnapshot.settings,
        settingsUpdatedAt:
          Date.parse(guest.settingsUpdatedAt) >
          Date.parse(accountSnapshot.settingsUpdatedAt)
            ? guest.settingsUpdatedAt
            : accountSnapshot.settingsUpdatedAt,
        tombstones: [
          ...accountSnapshot.tombstones,
          ...guest.tombstones.filter((t) =>
            accountSnapshot.syncedHabitIds.includes(t.habitId),
          ),
        ],
      };
      for (const [date, day] of Object.entries(guest.days)) {
        for (const [habitId, done] of Object.entries(day)) {
          const stamp =
            guest.entryUpdatedAt[date]?.[habitId] ?? `${date}T12:00:00.000Z`;
          const existingStamp = local.entryUpdatedAt[date]?.[habitId];
          if (
            !existingStamp ||
            entryWins(
              { completed: done, updatedAt: stamp },
              {
                completed: local.days[date]?.[habitId] ?? false,
                updatedAt: existingStamp,
              },
              NOW_MS,
            )
          ) {
            (local.days[date] ??= {})[habitId] = done;
            (local.entryUpdatedAt[date] ??= {})[habitId] = stamp;
          }
        }
      }
    }

    // Account reset elsewhere since this cache was written (RC-34).
    if (
      acct.resetAt &&
      (!local.resetAt || isNewer(acct.resetAt, local.resetAt))
    ) {
      this.writeQueue(
        dropPreResetOps(this.readQueue(userId), acct.resetAt, acct.resetGeneration),
        userId,
      );
      local = {
        ...local,
        habits: [],
        days: {},
        entryUpdatedAt: {},
        overflowHabits: [],
        pendingMergeDecisions: [],
        tombstones: [],
        syncedHabitIds: [],
        settings: { weekStart: 1, dailyGoal: null, timezone: null },
        settingsUpdatedAt: acct.resetAt,
        resetAt: acct.resetAt,
        resetGeneration: monotonicResetGeneration(
          local.resetGeneration,
          acct.resetGeneration,
        ),
      };
    } else {
      local = {
        ...local,
        resetGeneration: monotonicResetGeneration(
          local.resetGeneration,
          acct.resetGeneration,
        ),
      };
    }

    const cloudHabits = this.cloud.habitsFor(userId);
    const localCandidates = filterDeletedElsewhere(
      local.habits,
      cloudHabits,
      local.syncedHabitIds,
    );
    const plan = planMerge(localCandidates, cloudHabits);
    // Production sourceKeyIdRemap includes pre-dedupe guest habits so
    // legacy default ids still map to cloud UUIDs after dedupe.
    const idMap = sourceKeyIdRemap(
      decision.doImport ? [...local.habits, ...guest.habits] : local.habits,
      cloudHabits,
      plan.matched,
    );

    const created: HabitDef[] = [];
    for (const habit of plan.create) {
      this.cloud.applyHabit(userId, habit, local.resetGeneration);
      idMap.set(habit.id, habit.id);
      created.push(habit);
    }
    const finalHabits: HabitDef[] = [];
    for (const cloudHabit of cloudHabits) {
      const localMatch = localCandidates.find(
        (h) => idMap.get(h.id) === cloudHabit.id,
      );
      if (localMatch && isNewer(localMatch.updatedAt, cloudHabit.updatedAt)) {
        const winner = { ...localMatch, id: cloudHabit.id };
        this.cloud.applyHabit(userId, winner, local.resetGeneration);
        finalHabits.push(winner);
      } else {
        finalHabits.push(cloudHabit);
      }
    }
    finalHabits.push(...created);
    const localOnly = [...plan.ambiguous.map((a) => a.local), ...plan.overflow];
    for (const h of localOnly) {
      if (!finalHabits.some((x) => x.id === h.id)) finalHabits.push(h);
    }

    const remapped = remapDays(local, idMap);
    const allowedIds = new Set(finalHabits.map((h) => h.id));
    const entryMerge = mergeEntries(
      remapped.days,
      remapped.entryUpdatedAt,
      this.cloud.entriesFor(userId),
      allowedIds,
      NOW_MS,
    );
    const localOnlyIds = new Set(localOnly.map((h) => h.id));
    for (const entry of entryMerge.toPush) {
      if (!localOnlyIds.has(entry.habitId)) {
        this.cloud.applyEntry(userId, entry, local.resetGeneration);
      }
    }

    let settings = local.settings;
    let settingsUpdatedAt = local.settingsUpdatedAt;
    if (!isNewer(local.settingsUpdatedAt, acct.settingsUpdatedAt)) {
      settings = clone(acct.settings);
      settingsUpdatedAt = acct.settingsUpdatedAt;
    }

    const purged = purgeOrphanEntries(
      entryMerge.days,
      entryMerge.entryUpdatedAt,
      allowedIds,
    );
    this.writeStore(
      {
        ...local,
        habits: finalHabits.sort((a, b) => a.sortOrder - b.sortOrder),
        days: purged.days,
        entryUpdatedAt: purged.entryUpdatedAt,
        settings,
        settingsUpdatedAt,
        overflowHabits: plan.overflow,
        pendingMergeDecisions: plan.ambiguous.map((a) => ({
          localHabitId: a.local.id,
          cloudHabitId: a.cloud.id,
          name: a.local.name,
        })),
        syncedHabitIds: finalHabits
          .filter((h) => !localOnlyIds.has(h.id))
          .map((h) => h.id),
        pendingGuestImport: decision.pendingGuestImport,
      },
      userId,
    );
    if (decision.doImport) {
      const guestNow = this.readStore(null);
      this.writeStore(
        {
          ...guestNow,
          mergedIntoUserIds: Array.from(
            new Set([...guestNow.mergedIntoUserIds, userId]),
          ),
        },
        null,
      );
    }
    return { error: null };
  }

  /** Mirror of sync.ts importGuestData / dismissGuestImport (RC-33). */
  importGuestData() {
    if (!this.currentUserId || this.resetBlocked()) return;
    this.pull({ forceGuestImport: true });
  }

  dismissGuestImport() {
    if (!this.currentUserId) return;
    const guest = this.readStore(null);
    const store = this.readStore(this.currentUserId);
    this.writeStore(
      {
        ...store,
        pendingGuestImport: false,
        guestImportDeclinedFingerprint: guestHasMeaningfulData(guest)
          ? guestFingerprint(guest)
          : store.guestImportDeclinedFingerprint,
      },
      this.currentUserId,
    );
  }

  /**
   * Mirror of use-habits clearDeviceCache (RC-34/36): refuse while
   * unsynced, otherwise remove only this account's device namespaces
   * and re-download. Cloud data is never touched here.
   */
  clearDeviceCache(): string | null {
    const userId = this.currentUserId;
    if (!userId) {
      return "Guest history lives only on this device — use delete guest history instead.";
    }
    if (this.pendingCount(userId) > 0) {
      return "You have unsynced changes. Let sync finish (check the sync status), then clear the cache.";
    }
    this.storage.delete(storageKey(userId));
    this.storage.delete(queueKey(userId));
    this.pull(); // re-download account data (synchronous in simulation)
    return null;
  }

  /**
   * Mirror of use-auth logout cache handling (CB-06/RC-36): pending
   * work keeps the cache for next sign-in; a clean sign-out purges the
   * account namespace so the next person cannot see it.
   */
  signOut(): { pending: number; purged: boolean } {
    const userId = this.currentUserId;
    if (!userId) return { pending: 0, purged: false };
    const pending = this.pendingCount(userId);
    const store = this.readStore(userId);
    const clean =
      pending === 0 &&
      store.overflowHabits.length === 0 &&
      store.pendingMergeDecisions.length === 0;
    this.switchUser(null);
    if (clean) {
      this.storage.delete(storageKey(userId));
      this.storage.delete(queueKey(userId));
    }
    return { pending, purged: clean };
  }
}

// --- Manual item 2: check/uncheck across two devices ------------------------

test("SIM item 2: two-device check syncs both ways, uncheck wins (LWW, not true-wins)", () => {
  const cloud = new MockCloud();
  const device1 = new SimDevice("device1", cloud, "2026-12-15T08:00:00.000Z");
  const device2 = new SimDevice("device2", cloud, "2026-12-15T08:05:00.000Z");

  device1.switchUser(USER_A);
  device1.pull();
  const water = bySourceKey(device1.readStore().habits, "water");
  const move = bySourceKey(device1.readStore().habits, "move");
  assert.equal(device1.toggle(water.id), null);
  device1.setClock("2026-12-15T08:01:00.000Z");
  assert.equal(device1.toggle(move.id), null);
  assert.equal(device1.pendingCount(), 2);
  assert.deepEqual(device1.flush(), { flushed: 2, error: null });
  assert.equal(device1.status().state, "synced");
  assert.equal(device1.pendingCount(), 0);

  // Second device, same account: both checks arrive.
  device2.switchUser(USER_A);
  device2.pull();
  assert.equal(device2.readStore().days[DAY][water.id], true);
  assert.equal(device2.readStore().days[DAY][move.id], true);
  assert.equal(device2.status().state, "synced");

  // Uncheck on device 2 with a later stamp; device 1 must see false.
  device2.setClock("2026-12-15T20:00:00.000Z");
  assert.equal(device2.toggle(water.id), null);
  assert.equal(device2.readStore().days[DAY][water.id], false);
  device2.flush();
  device1.setClock("2026-12-15T20:05:00.000Z");
  device1.pull();
  assert.equal(device1.readStore().days[DAY][water.id], false);
  assert.equal(device1.readStore().days[DAY][move.id], true);
  assert.equal(device1.status().state, "synced");

  // A stale replay of the original check cannot resurrect it, and a
  // same-stamp true cannot beat the intentional uncheck (tie -> false).
  cloud.applyEntry(
    USER_A,
    { habitId: water.id, entryDate: DAY, completed: true, updatedAt: "2026-12-15T08:00:00.000Z" },
    0,
  );
  cloud.applyEntry(
    USER_A,
    { habitId: water.id, entryDate: DAY, completed: true, updatedAt: "2026-12-15T20:00:00.000Z" },
    0,
  );
  device1.pull();
  assert.equal(device1.readStore().days[DAY][water.id], false);
  assert.equal(cloud.entryFor(USER_A, DAY, water.id)?.completed, false);
});

// --- Manual item 4: guest import accept and decline -------------------------

function meaningfulGuestDevice(cloud: MockCloud): SimDevice {
  const device = new SimDevice("guest-device", cloud, "2026-12-14T09:00:00.000Z");
  device.switchUser(null);
  assert.equal(device.toggle("water", "2026-12-14"), null);
  device.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device.toggle("water", DAY), null);
  const yoga = customHabit(uuid(101), "Guest yoga", "2026-12-14T09:05:00.000Z");
  assert.equal(device.addHabit(yoga), null);
  assert.equal(device.toggle(yoga.id, DAY), null);
  return device;
}

test("SIM item 4 accept: consent prompt first, import merges once, second sign-in no duplicates", () => {
  const cloud = new MockCloud();
  const device = meaningfulGuestDevice(cloud);
  const guestBefore = device.readStore(null);
  assert.equal(guestHasMeaningfulData(guestBefore), true);

  device.switchUser(USER_A);
  device.setClock("2026-12-15T10:00:00.000Z");
  device.pull();
  // Never silent: prompt pending, account still clean of guest history.
  let account = device.readStore(USER_A);
  assert.equal(account.pendingGuestImport, true);
  assert.equal(account.habits.some((h) => h.name === "Guest yoga"), false);
  assert.deepEqual(account.days, {});
  assert.equal(cloud.entriesFor(USER_A).length, 0);

  device.importGuestData();
  account = device.readStore(USER_A);
  const cloudWater = bySourceKey(account.habits, "water");
  const yoga = account.habits.find((h) => h.name === "Guest yoga");
  assert.ok(yoga);
  assert.equal(account.pendingGuestImport, false);
  // Guest default history remapped onto the cloud default id.
  assert.equal(account.days["2026-12-14"][cloudWater.id], true);
  assert.equal(account.days[DAY][cloudWater.id], true);
  assert.equal(account.days[DAY][yoga.id], true);
  // Defaults not duplicated: 7 cloud defaults + 1 imported custom.
  assert.equal(account.habits.length, 8);
  assert.equal(new Set(account.habits.map((h) => h.id)).size, 8);
  assert.equal(cloud.habitsFor(USER_A).length, 8);
  assert.equal(cloud.entriesFor(USER_A).length, 3);
  assert.deepEqual(device.readStore(null).mergedIntoUserIds, [USER_A]);

  // Second sign-in / repeat import: no re-prompt, no duplicates.
  device.pull();
  device.importGuestData();
  account = device.readStore(USER_A);
  assert.equal(account.pendingGuestImport, false);
  assert.equal(account.habits.length, 8);
  assert.equal(cloud.habitsFor(USER_A).length, 8);
  assert.equal(cloud.entriesFor(USER_A).length, 3);
});

test("SIM item 4 decline: fingerprint remembered per account, changed guest history re-asks, pristine never prompts", () => {
  // Pristine guest defaults: no consent needed, force-import is a no-op.
  const pristineCloud = new MockCloud();
  const pristine = new SimDevice("pristine", pristineCloud, "2026-12-15T10:00:00.000Z");
  pristine.switchUser(null);
  assert.equal(guestHasMeaningfulData(pristine.readStore(null)), false);
  pristine.switchUser(USER_A);
  pristine.pull();
  assert.equal(pristine.readStore(USER_A).pendingGuestImport, false);
  pristine.importGuestData();
  assert.equal(pristine.readStore(USER_A).habits.length, 7);
  assert.deepEqual(pristine.readStore(null).mergedIntoUserIds, []);

  const cloud = new MockCloud();
  const device = meaningfulGuestDevice(cloud);
  device.switchUser(USER_A);
  device.setClock("2026-12-15T10:00:00.000Z");
  device.pull();
  assert.equal(device.readStore(USER_A).pendingGuestImport, true);

  // Keep separate: account stays clean, guest untouched, decision is
  // stored only in this account's namespace.
  const fingerprint = guestFingerprint(device.readStore(null));
  device.dismissGuestImport();
  let accountA = device.readStore(USER_A);
  assert.equal(accountA.pendingGuestImport, false);
  assert.equal(accountA.guestImportDeclinedFingerprint, fingerprint);
  assert.deepEqual(accountA.days, {});
  assert.equal(accountA.habits.some((h) => h.name === "Guest yoga"), false);
  assert.equal(device.readStore(null).days[DAY]["water"], true);
  assert.deepEqual(device.readStore(null).mergedIntoUserIds, []);

  // Same guest history: no re-prompt loop on later sign-ins.
  device.pull();
  assert.equal(device.readStore(USER_A).pendingGuestImport, false);

  // Guest history changes: fingerprint changes, consent is asked again.
  device.switchUser(null);
  device.setClock("2026-12-16T09:00:00.000Z");
  assert.equal(device.toggle("move", DAY2), null);
  assert.notEqual(guestFingerprint(device.readStore(null)), fingerprint);
  device.switchUser(USER_A);
  device.pull();
  assert.equal(device.readStore(USER_A).pendingGuestImport, true);
  device.dismissGuestImport();
  accountA = device.readStore(USER_A);
  assert.equal(
    accountA.guestImportDeclinedFingerprint,
    guestFingerprint(device.readStore(null)),
  );

  // The decline is per-account: account B is still asked, and B's
  // namespace carries no fingerprint until B decides.
  device.switchUser(USER_B);
  device.pull();
  const accountB = device.readStore(USER_B);
  assert.equal(accountB.pendingGuestImport, true);
  assert.equal(accountB.guestImportDeclinedFingerprint, null);
  assert.deepEqual(accountB.days, {});
  // A's stored decision survived B's sign-in untouched.
  assert.equal(
    device.readStore(USER_A).guestImportDeclinedFingerprint,
    accountA.guestImportDeclinedFingerprint,
  );
});

// --- Manual item 5: account switching / sign-out isolation ------------------

test("SIM item 5: A -> guest -> B isolation of store and queue, A intact on return, clean sign-out purges cache only", () => {
  const cloud = new MockCloud();
  const device = new SimDevice("shared", cloud, "2026-12-15T08:00:00.000Z");

  // Guest history on the shared device.
  device.switchUser(null);
  assert.equal(device.toggle("water"), null);

  // Account A: own custom habit + check, synced; then an offline check.
  device.switchUser(USER_A);
  device.pull();
  const aHabit = customHabit(uuid(201), "A only habit", "2026-12-15T08:05:00.000Z");
  assert.equal(device.addHabit(aHabit), null);
  assert.equal(device.toggle(aHabit.id), null);
  const aMove = bySourceKey(device.readStore(USER_A).habits, "move");
  device.flush();
  device.online = false;
  device.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device.toggle(aMove.id), null);
  assert.equal(device.pendingCount(USER_A), 1);

  // Sign out with pending work: cache kept for A, guest sees none of it.
  const outA = device.signOut();
  assert.deepEqual(outA, { pending: 1, purged: false });
  const guest = device.readStore(null);
  assert.equal(guest.habits.some((h) => h.name === "A only habit"), false);
  assert.deepEqual(Object.keys(guest.days[DAY]), ["water"]);
  assert.equal(device.pendingCount(null), 0);
  // Namespaces really are distinct keys for guest/A/B and their queues.
  assert.equal(
    new Set([
      storageKey(null),
      storageKey(USER_A),
      storageKey(USER_B),
      queueKey(USER_A),
      queueKey(USER_B),
    ]).size,
    5,
  );

  // Account B: no A habit, history, or queue; guest import not silent.
  device.online = true;
  device.switchUser(USER_B);
  device.pull();
  let accountB = device.readStore(USER_B);
  assert.equal(accountB.habits.some((h) => h.name === "A only habit"), false);
  assert.deepEqual(accountB.days, {});
  assert.equal(accountB.pendingGuestImport, true);
  assert.equal(device.pendingCount(USER_B), 0);
  const bSleep = bySourceKey(accountB.habits, "sleep");
  assert.equal(device.toggle(bSleep.id), null);
  device.flush();
  assert.equal(cloud.entryFor(USER_B, DAY, bSleep.id)?.completed, true);

  // Even a foreign A op landing in B's queue file never executes as B.
  const aPendingOp = device.readQueue(USER_A).ops[0];
  assert.ok(aPendingOp);
  device.writeQueue(
    { ops: [aPendingOp], lastSyncedAt: null, lastError: null },
    USER_B,
  );
  assert.deepEqual(opsForUser(device.readQueue(USER_B).ops, USER_B), []);
  device.flush();
  assert.equal(cloud.entryFor(USER_A, DAY, aMove.id), undefined);
  assert.equal(device.readQueue(USER_B).ops.length, 1); // preserved, not run
  device.writeQueue({ ops: [], lastSyncedAt: null, lastError: null }, USER_B);

  // Back into A: store and queue intact, offline check now syncs.
  device.switchUser(USER_A);
  const accountA = device.readStore(USER_A);
  assert.equal(accountA.days[DAY][aHabit.id], true);
  assert.equal(accountA.days[DAY][aMove.id], true);
  assert.equal(device.pendingCount(USER_A), 1);
  device.flush();
  assert.equal(cloud.entryFor(USER_A, DAY, aMove.id)?.completed, true);
  assert.equal(device.status().state, "synced");

  // B and guest untouched by A's return.
  accountB = device.readStore(USER_B);
  assert.deepEqual(Object.keys(accountB.days[DAY]), [bSleep.id]);
  assert.deepEqual(Object.keys(device.readStore(null).days[DAY]), ["water"]);
  assert.deepEqual(device.readStore(null).mergedIntoUserIds, []);

  // Clean sign-out purges A's device cache only; cloud A survives and
  // re-downloads on next sign-in. Guest/B namespaces remain.
  const outClean = device.signOut();
  assert.deepEqual(outClean, { pending: 0, purged: true });
  assert.equal(device.storage.has(storageKey(USER_A)), false);
  assert.equal(device.storage.has(queueKey(USER_A)), false);
  assert.equal(device.storage.has(storageKey(null)), true);
  assert.equal(device.storage.has(storageKey(USER_B)), true);
  assert.equal(cloud.habitsFor(USER_A).some((h) => h.name === "A only habit"), true);
  device.switchUser(USER_A);
  device.pull();
  assert.equal(device.readStore(USER_A).days[DAY][aHabit.id], true);
  assert.equal(device.readStore(USER_A).days[DAY][aMove.id], true);
});

// --- Manual item 6: offline changes + sync status ---------------------------

test("SIM item 6: offline queue coalesces, reconnect flushes in dependency order, replay dedupes, failure is honest", () => {
  const cloud = new MockCloud();
  const device = new SimDevice("offline", cloud, "2026-12-15T08:00:00.000Z");
  device.switchUser(USER_A);
  device.pull();
  const water = bySourceKey(device.readStore().habits, "water");

  device.online = false;
  const yoga = customHabit(uuid(301), "Offline yoga", "2026-12-15T09:00:00.000Z");
  device.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device.addHabit(yoga), null);
  assert.equal(device.toggle(yoga.id), null);
  // Check then uncheck the same entry offline: one coalesced op, false.
  device.setClock("2026-12-15T09:05:00.000Z");
  assert.equal(device.toggle(water.id), null);
  device.setClock("2026-12-15T09:10:00.000Z");
  assert.equal(device.toggle(water.id), null);
  // Entry op enqueued before its habit op (scrambled arrival) must
  // still flush after the habit it depends on.
  const stretch = customHabit(uuid(302), "Offline stretch", "2026-12-15T09:15:00.000Z");
  device.setClock("2026-12-15T09:15:00.000Z");
  assert.equal(
    device.enqueue("entry", {
      habitId: stretch.id,
      entryDate: DAY,
      clientUpdatedAt: "2026-12-15T09:15:00.000Z",
      payload: {
        entryDate: DAY,
        habitId: stretch.id,
        completed: true,
        updatedAt: "2026-12-15T09:15:00.000Z",
        sourceKey: null,
      },
    }),
    true,
  );
  assert.equal(device.addHabit(stretch), null);
  const storeNow = device.readStore();
  device.writeStore({
    ...storeNow,
    days: { ...storeNow.days, [DAY]: { ...storeNow.days[DAY], [stretch.id]: true } },
    entryUpdatedAt: {
      ...storeNow.entryUpdatedAt,
      [DAY]: {
        ...storeNow.entryUpdatedAt[DAY],
        [stretch.id]: "2026-12-15T09:15:00.000Z",
      },
    },
  });
  device.setClock("2026-12-15T09:20:00.000Z");
  assert.equal(
    device.setSettings({ weekStart: 0, dailyGoal: 3, timezone: null }),
    null,
  );

  const queued = device.readQueue(USER_A).ops;
  // habit, entry(yoga), entry(water coalesced), entry(stretch),
  // habit(stretch), settings = 6 ops, not 7.
  assert.equal(queued.length, 6);
  const waterOps = queued.filter(
    (o) => o.kind === "entry" && o.habitId === water.id,
  );
  assert.equal(waterOps.length, 1);
  assert.equal(
    (waterOps[0].payload as { completed: boolean }).completed,
    false,
  );
  const statusOffline = device.status();
  assert.equal(statusOffline.state, "offline");
  assert.equal(statusOffline.pending, 6);
  // Nothing reached the cloud while offline; status never claimed synced.
  assert.equal(cloud.habitsFor(USER_A).some((h) => h.id === yoga.id), false);
  assert.equal(cloud.entryFor(USER_A, DAY, water.id), undefined);
  assert.deepEqual(device.flush(), { flushed: 0, error: null });
  assert.equal(device.pendingCount(), 6);

  // Dependency order: both habits before entries, settings last.
  const ordered = orderedOps(queued);
  assert.deepEqual(
    ordered.map((o) => o.kind),
    ["habit", "habit", "entry", "entry", "entry", "settings"],
  );
  assert.ok(
    ordered.findIndex((o) => o.kind === "habit" && o.habitId === stretch.id) <
      ordered.findIndex((o) => o.kind === "entry" && o.habitId === stretch.id),
  );

  // Reconnect: everything syncs once, final values win.
  const capturedOps = clone(queued);
  device.online = true;
  device.setClock("2026-12-15T10:00:00.000Z");
  assert.equal(device.status().state, "pending");
  assert.deepEqual(device.flush(), { flushed: 6, error: null });
  assert.equal(device.status().state, "synced");
  assert.equal(device.pendingCount(), 0);
  assert.equal(cloud.habitsFor(USER_A).filter((h) => h.id === yoga.id).length, 1);
  assert.equal(cloud.habitsFor(USER_A).filter((h) => h.id === stretch.id).length, 1);
  assert.equal(cloud.entryFor(USER_A, DAY, yoga.id)?.completed, true);
  assert.equal(cloud.entryFor(USER_A, DAY, stretch.id)?.completed, true);
  assert.equal(cloud.entryFor(USER_A, DAY, water.id)?.completed, false);
  assert.equal(cloud.account(USER_A).settings.weekStart, 0);
  assert.equal(cloud.account(USER_A).settings.dailyGoal, 3);

  // Lost-ack replay of the same ops dedupes: counts and values stable.
  const habitCount = cloud.habitsFor(USER_A).length;
  const entryCount = cloud.entriesFor(USER_A).length;
  for (const op of orderedOps(capturedOps)) cloud.applyOp(USER_A, op);
  assert.equal(cloud.habitsFor(USER_A).length, habitCount);
  assert.equal(cloud.entriesFor(USER_A).length, entryCount);
  assert.equal(cloud.entryFor(USER_A, DAY, water.id)?.completed, false);
  device.pull();
  assert.equal(device.readStore().habits.length, habitCount);

  // A failed flush stays queued and visible as error, then recovers.
  const move = bySourceKey(device.readStore().habits, "move");
  device.setClock("2026-12-15T11:00:00.000Z");
  assert.equal(device.toggle(move.id), null);
  cloud.failNextApply = true;
  const failed = device.flush();
  assert.equal(failed.error, "simulated network failure");
  assert.equal(device.pendingCount(), 1);
  assert.equal(device.readQueue(USER_A).ops[0].attempts, 1);
  const statusError = device.status();
  assert.equal(statusError.state, "error");
  if (statusError.state === "error") {
    assert.equal(statusError.error, "simulated network failure");
  }
  assert.equal(cloud.entryFor(USER_A, DAY, move.id), undefined);
  assert.deepEqual(device.flush(), { flushed: 1, error: null });
  assert.equal(device.status().state, "synced");
  assert.equal(cloud.entryFor(USER_A, DAY, move.id)?.completed, true);
});

// --- Manual item 7: account reset + conflicting resets ----------------------

test("SIM item 7: offline reset pauses mutations, acks once, reseeded defaults editable, resetId replay cannot delete post-reset work", () => {
  const cloud = new MockCloud();
  const device = new SimDevice("reset", cloud, "2026-12-15T08:00:00.000Z");
  device.switchUser(USER_A);
  device.pull();
  const water = bySourceKey(device.readStore().habits, "water");
  assert.equal(device.toggle(water.id), null);
  device.flush();
  assert.equal(cloud.entriesFor(USER_A).length, 1);

  // Offline: a pending check, then reset supersedes it; a duplicate
  // reset keeps the original resetId; intervening mutations pause and
  // the local namespace is NOT cleared before the ack.
  device.online = false;
  const move = bySourceKey(device.readStore().habits, "move");
  device.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device.toggle(move.id), null);
  assert.equal(device.pendingCount(), 1);
  device.setClock("2026-12-15T09:05:00.000Z");
  assert.equal(device.requestReset("sim-reset-1"), true);
  assert.equal(device.requestReset("sim-reset-2"), false);
  const queued = device.readQueue(USER_A).ops;
  assert.equal(queued.length, 1);
  assert.equal(queued[0].kind, "reset");
  assert.equal(
    (queued[0].payload as { resetId: string }).resetId,
    "sim-reset-1",
  );
  assert.equal(hasPendingReset(queued, USER_A), true);
  assert.equal(device.toggle(water.id), RESET_IN_PROGRESS_MESSAGE);
  assert.equal(
    device.addHabit(customHabit(uuid(401), "Blocked", "2026-12-15T09:06:00.000Z")),
    RESET_IN_PROGRESS_MESSAGE,
  );
  assert.equal(
    device.setSettings({ weekStart: 0, dailyGoal: null, timezone: null }),
    RESET_IN_PROGRESS_MESSAGE,
  );
  assert.equal(device.readStore().days[DAY][water.id], true); // intact pre-ack
  assert.equal(device.status().state, "offline");
  assert.equal(cloud.account(USER_A).resetGeneration, 0);

  // Reconnect: reset executes once, history gone, defaults reseeded.
  device.online = true;
  device.setClock("2026-12-15T10:00:00.000Z");
  device.flush();
  assert.equal(cloud.account(USER_A).resetGeneration, 1);
  assert.equal(cloud.entriesFor(USER_A).length, 0);
  let store = device.readStore(USER_A);
  assert.equal(store.resetGeneration, 1);
  assert.equal(store.resetAt, "2026-12-15T09:05:00.000Z");
  assert.deepEqual(store.days, {});
  assert.equal(store.habits.length, 7);
  assert.equal(device.pendingCount(), 0);
  assert.equal(device.status().state, "synced");

  // Reseeded defaults are editable and checkable (no lock-up).
  const reseededWater = bySourceKey(store.habits, "water");
  device.setClock("2026-12-15T10:05:00.000Z");
  assert.equal(device.toggle(reseededWater.id), null);
  assert.equal(device.editHabitName(reseededWater.id, "Drink water (edited)"), null);
  device.flush();
  assert.equal(cloud.entryFor(USER_A, DAY, reseededWater.id)?.completed, true);
  assert.equal(
    cloud.habitsFor(USER_A).find((h) => h.id === reseededWater.id)?.name,
    "Drink water (edited)",
  );

  // Lost-ack retry of the same resetId: same generation, and the
  // post-reset check above survives.
  const replayAck = cloud.reset(USER_A, "sim-reset-1", "2026-12-15T09:05:00.000Z");
  assert.equal(replayAck.reset_generation, 1);
  assert.equal(replayAck.current_generation, 1);
  assert.equal(cloud.account(USER_A).resetGeneration, 1);
  assert.equal(cloud.entryFor(USER_A, DAY, reseededWater.id)?.completed, true);
  store = device.readStore(USER_A);
  assert.equal(store.days[DAY][reseededWater.id], true);
});

test("SIM item 7 conflicting: stale offline device recovers to current generation, second reset wins, stale ack never regresses", () => {
  const cloud = new MockCloud();
  const device1 = new SimDevice("conflict-1", cloud, "2026-12-15T08:00:00.000Z");
  const device2 = new SimDevice("conflict-2", cloud, "2026-12-15T08:05:00.000Z");
  device1.switchUser(USER_A);
  device1.pull();
  device2.switchUser(USER_A);
  device2.pull();
  const water = bySourceKey(device1.readStore().habits, "water");
  const move = bySourceKey(device1.readStore().habits, "move");
  const kindness = bySourceKey(device1.readStore().habits, "kindness");
  const sleep = bySourceKey(device1.readStore().habits, "sleep");
  assert.equal(device1.toggle(water.id), null);
  device1.flush();
  device2.pull();
  assert.equal(device2.readStore().days[DAY][water.id], true);

  // Device 2 goes offline with a pre-reset pending check; device 1
  // resets (generation 1) and records post-reset work.
  device2.online = false;
  device2.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device2.toggle(move.id), null);
  assert.equal(device2.pendingCount(), 1);
  device1.setClock("2026-12-15T09:05:00.000Z");
  assert.equal(device1.requestReset("sim-reset-a"), true);
  device1.flush();
  assert.equal(cloud.account(USER_A).resetGeneration, 1);
  device1.setClock("2026-12-15T09:10:00.000Z");
  assert.equal(device1.toggle(water.id), null);
  device1.flush();

  // Device 2 reconnects: its stale pre-reset op is rejected/dropped,
  // local history purges to the reseeded state, generation catches up,
  // and old history does not resurrect.
  device2.online = true;
  device2.setClock("2026-12-15T09:15:00.000Z");
  device2.pull();
  let store2 = device2.readStore(USER_A);
  assert.equal(store2.resetGeneration, 1);
  assert.equal(store2.days[DAY][water.id], true); // post-reset check
  assert.equal(store2.days[DAY][move.id], undefined); // stale check gone
  assert.equal(device2.pendingCount(), 0);
  assert.equal(cloud.entryFor(USER_A, DAY, move.id), undefined);
  // Recovered device is not locked: new work syncs at generation 1.
  assert.equal(device2.toggle(kindness.id), null);
  device2.flush();
  assert.equal(cloud.entryFor(USER_A, DAY, kindness.id)?.completed, true);

  // Conflicting second reset from device 2 (generation 2) clears
  // generation-1 work; device 1 recovers on pull instead of locking.
  device2.setClock("2026-12-15T10:00:00.000Z");
  assert.equal(device2.requestReset("sim-reset-b"), true);
  device2.flush();
  assert.equal(cloud.account(USER_A).resetGeneration, 2);
  assert.equal(cloud.entriesFor(USER_A).length, 0);
  device1.setClock("2026-12-15T10:05:00.000Z");
  device1.pull();
  const store1 = device1.readStore(USER_A);
  assert.equal(store1.resetGeneration, 2);
  assert.deepEqual(store1.days, {});
  assert.equal(store1.habits.length, 7);
  assert.equal(device1.toggle(sleep.id), null);
  device1.flush();
  assert.equal(cloud.entryFor(USER_A, DAY, sleep.id)?.completed, true);

  // Generation arithmetic itself: stale ack never regresses, and an
  // ack carrying current_* ahead of its own reset still recovers.
  const known = { resetGeneration: 2, resetAt: "2026-12-15T10:00:00.000Z" };
  assert.deepEqual(
    applyResetAck(known, {
      reset_generation: 1,
      reset_at: "2026-12-15T09:05:00.000Z",
    }),
    known,
  );
  assert.deepEqual(
    applyResetAck(
      { resetGeneration: 1, resetAt: "2026-12-15T09:05:00.000Z" },
      {
        reset_generation: 1,
        reset_at: "2026-12-15T09:05:00.000Z",
        current_generation: 2,
        current_reset_at: "2026-12-15T10:00:00.000Z",
      },
    ),
    known,
  );
  assert.equal(monotonicResetGeneration(2, 1, "2", undefined), 2);
  store2 = device2.readStore(USER_A);
  assert.equal(store2.resetGeneration, 2);
});

// --- Manual item 8: clear device cache != delete cloud ----------------------

test("SIM item 8: clear cache refuses while unsynced, then re-downloads intact; guest/other namespaces untouched", () => {
  const cloud = new MockCloud();
  const device = new SimDevice("cache", cloud, "2026-12-15T08:00:00.000Z");

  device.switchUser(null);
  assert.equal(device.toggle("water"), null);
  // Guest has no cloud copy: clearing is refused with the real copy.
  assert.equal(
    device.clearDeviceCache(),
    "Guest history lives only on this device — use delete guest history instead.",
  );
  assert.equal(device.readStore(null).days[DAY]["water"], true);

  device.switchUser(USER_A);
  device.pull();
  const water = bySourceKey(device.readStore(USER_A).habits, "water");
  const move = bySourceKey(device.readStore(USER_A).habits, "move");
  const kindness = bySourceKey(device.readStore(USER_A).habits, "kindness");
  assert.equal(device.toggle(water.id), null);
  assert.equal(device.toggle(move.id), null);
  device.flush();

  // A second account namespace on the same device, with its own history.
  device.switchUser(USER_B);
  device.pull();
  const bSleep = bySourceKey(device.readStore(USER_B).habits, "sleep");
  assert.equal(device.toggle(bSleep.id), null);
  device.flush();
  device.switchUser(USER_A);
  device.pull();

  // Unsynced offline change: clear refuses and drops nothing.
  device.online = false;
  device.setClock("2026-12-15T09:00:00.000Z");
  assert.equal(device.toggle(kindness.id), null);
  assert.equal(device.pendingCount(USER_A), 1);
  assert.equal(
    device.clearDeviceCache(),
    "You have unsynced changes. Let sync finish (check the sync status), then clear the cache.",
  );
  assert.equal(device.readStore(USER_A).days[DAY][kindness.id], true);
  assert.equal(device.pendingCount(USER_A), 1);
  assert.equal(cloud.entryFor(USER_A, DAY, kindness.id), undefined);

  // After sync, clear removes only A's device cache; cloud history
  // re-downloads intact and guest/B namespaces are untouched.
  device.online = true;
  device.flush();
  const cloudEntriesBefore = cloud.entriesFor(USER_A).length;
  assert.equal(cloudEntriesBefore, 3);
  device.setClock("2026-12-15T10:00:00.000Z");
  assert.equal(device.clearDeviceCache(), null);
  assert.equal(cloud.entriesFor(USER_A).length, cloudEntriesBefore);
  assert.equal(cloud.habitsFor(USER_A).length, 7);
  const restored = device.readStore(USER_A);
  assert.equal(restored.days[DAY][water.id], true);
  assert.equal(restored.days[DAY][move.id], true);
  assert.equal(restored.days[DAY][kindness.id], true);
  assert.equal(device.pendingCount(USER_A), 0);
  assert.equal(device.status().state, "synced");
  assert.equal(device.storage.has(storageKey(null)), true);
  assert.equal(device.storage.has(storageKey(USER_B)), true);
  assert.equal(device.readStore(null).days[DAY]["water"], true);
  assert.equal(device.readStore(USER_B).days[DAY][bSleep.id], true);
});

// --- Drift guard: mirrored contracts still exist in production source ------

test("SIM drift guard: production contracts mirrored above still exist (source check only, not execution)", () => {
  const sync = readFileSync(new URL("./sync.ts", import.meta.url), "utf8");
  const useHabits = readFileSync(
    new URL("../hooks/use-habits.ts", import.meta.url),
    "utf8",
  );
  const useAuth = readFileSync(
    new URL("../hooks/use-auth.ts", import.meta.url),
    "utf8",
  );
  // Guest-import consent decision (item 4).
  assert.match(sync, /accountSnapshot\.guestImportDeclinedFingerprint === fingerprint/);
  assert.match(sync, /Boolean\(opts\.forceGuestImport\)/);
  assert.match(sync, /pendingGuestImport/);
  // Reset ack / pre-reset queue handling (item 7).
  assert.match(sync, /applyResetAck\(/);
  assert.match(sync, /dropPreResetOps\(/);
  assert.match(sync, /hasPendingReset\(loadQueue\(userId\)\.ops, userId\)/);
  // Clear-cache refusal copy (item 8), verbatim.
  assert.match(useHabits, /pendingSyncCount\(userId\) > 0/);
  assert.ok(
    useHabits.includes(
      "You have unsynced changes. Let sync finish (check the sync status), then clear the cache.",
    ),
  );
  assert.ok(
    useHabits.includes(
      "Guest history lives only on this device — use delete guest history instead.",
    ),
  );
  // Sign-out purge / pending retention (item 5).
  assert.match(useAuth, /clearStoreNamespace\(account\.id\)/);
  assert.match(useAuth, /pendingSyncCount\(account\.id\)/);
});
