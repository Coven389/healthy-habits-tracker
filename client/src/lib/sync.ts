import { neon } from "@/lib/neon";
import {
  MAX_ACTIVE_HABITS,
  currentPeriod,
  emptyStore,
  getStorePersistenceError,
  isActive,
  loadStore,
  saveStore,
  setStoreNamespace,
  storeNamespace,
  type HabitDef,
  type SchedulePeriod,
  type Settings,
  type Store,
} from "@/lib/habits";
import { deviceTimezone } from "@/lib/dates";
import {
  dedupeLocalHabits,
  entryWins,
  filterDeletedElsewhere,
  guestFingerprint,
  guestHasMeaningfulData,
  isNewer,
  mergeEntries,
  planMerge,
  purgeOrphanEntries,
  sourceKeyIdRemap,
  type CloudEntry,
} from "@/lib/merge";
import {
  PAGINATION_ORDERS,
  RESET_IN_PROGRESS_MESSAGE,
  applyResetAck,
  clearQueue,
  deriveStatus,
  dropPreResetOps,
  enqueueOp,
  fetchAllPages,
  hasPendingReset,
  loadQueue,
  monotonicResetGeneration,
  opsForUser,
  orderedOps,
  remapQueueOps,
  saveQueue,
  shouldRefreshOnFocus,
  type SyncOp,
  type SyncStatus,
} from "@/lib/sync-queue";

/**
 * Sync layer: localStorage (guest + per-account namespaces) <-> Neon.
 *
 * Corrective design (CB-05/06, RC-23/24/26/30/32):
 * - One authoritative session: setSyncUser switches namespace FIRST and
 *   bumps a generation counter; merges/pushes capture the generation and
 *   abort if the session changed underneath them.
 * - Merge is single-flight per account (useAuth is instantiated per
 *   component; concurrent callers share one merge).
 * - Every mutation goes through a durable per-account queue (persisted
 *   before network, coalesced, dependency-ordered, ack-only removal,
 *   visible status) — no fire-and-forget.
 * - Entries merge last-write-wins by mutation timestamp (uncheck works);
 *   server trigger enforces the same rule against stale replays.
 * - Server deletion markers purge local copies and reject stale upserts.
 * - Guest history imports only with explicit consent (RC-33), into one
 *   account at a time; queue ops are owner-bound (RC-36) and pre-reset
 *   stale uploads are dropped/rejected (RC-34).
 */

export const SYNC_EVENT = "healthy-habits-tracker:sync-changed";
export { RESET_IN_PROGRESS_MESSAGE };

let currentUserId: string | null = null;
let generation = 0;
let lastPullError: string | null = null;
let onlineListenerBound = false;

export function syncGeneration(): number {
  return generation;
}
export function currentSyncUser(): string | null {
  return currentUserId;
}

function emitSync() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SYNC_EVENT));
  }
}

export function setSyncUser(userId: string | null) {
  if (currentUserId === userId) return;
  currentUserId = userId;
  generation += 1;
  // Namespace-first (CB-06): UI reads/writes the right cache immediately,
  // before any merge network round-trip.
  setStoreNamespace(userId);
  if (userId) {
    bindOnlineListener();
    void flushQueue(userId);
  }
  emitSync();
}

let lastFocusRefreshAt = 0;
function bindOnlineListener() {
  if (onlineListenerBound || typeof window === "undefined") return;
  onlineListenerBound = true;
  window.addEventListener("online", () => {
    // RC-39: reconnect must pull fresh cloud data, not only flush uploads.
    lastFocusRefreshAt = Date.now();
    if (currentUserId) void mergeOnSignIn(currentUserId);
    emitSync();
  });
  window.addEventListener("offline", emitSync);
  // RC-39: returning to the app (focus / tab visible again) pulls
  // fresh cloud data so another device's changes appear without a
  // reload. Throttled; merge is single-flight per account.
  const refreshOnReturn = () => {
    if (!currentUserId) return;
    const visible =
      typeof document === "undefined" || document.visibilityState === "visible";
    if (!shouldRefreshOnFocus(lastFocusRefreshAt, Date.now(), visible)) return;
    lastFocusRefreshAt = Date.now();
    void mergeOnSignIn(currentUserId);
  };
  window.addEventListener("focus", refreshOnReturn);
  document.addEventListener("visibilitychange", refreshOnReturn);
}

/** RC-34B: a reset is queued/executing; mutations are paused. */
export function isResetInProgress(userId: string | null = currentUserId): boolean {
  return userId !== null && hasPendingReset(loadQueue(userId).ops, userId);
}

export function getSyncStatus(): SyncStatus {
  // RC-38: a memory-only store failure outranks everything, guest too.
  const storeError = getStorePersistenceError(currentUserId);
  if (storeError) {
    return {
      state: "error",
      pending: currentUserId ? pendingSyncCount(currentUserId) : 0,
      error: storeError,
      lastSyncedAt: null,
    };
  }
  if (!currentUserId) {
    return { state: "synced", pending: 0, lastSyncedAt: null };
  }
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  const status = deriveStatus(loadQueue(currentUserId), online);
  if (status.state === "synced" && lastPullError) {
    return {
      state: "error",
      pending: 0,
      error: lastPullError,
      lastSyncedAt: status.lastSyncedAt,
    };
  }
  return status;
}

export function retrySync() {
  // Explicit sync = push + pull (RC-39). Guest: retry persisting the
  // memory-only store (RC-38).
  if (currentUserId) void mergeOnSignIn(currentUserId);
  else saveStore(loadStore(null), null);
  emitSync();
}

// ---------------------------------------------------------------------------
// Row mapping
// ---------------------------------------------------------------------------
interface HabitRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  icon: string;
  color: HabitDef["color"];
  category: HabitDef["category"];
  source: HabitDef["source"];
  source_key: string | null;
  schedule_days: number[];
  target_per_week: number;
  time_of_day: string | null;
  sort_order: number;
  paused_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  reset_generation: number;
}
interface HistoryRow {
  user_id: string;
  habit_id: string;
  effective_from: string;
  effective_until: string | null;
  schedule_days: number[];
  target_per_week: number;
  state: SchedulePeriod["state"];
}

function habitToRow(habit: HabitDef, userId: string, resetGeneration = 0): HabitRow {
  const period = currentPeriod(habit);
  return {
    id: habit.id,
    user_id: userId,
    name: habit.name,
    description: habit.description,
    icon: habit.icon,
    color: habit.color,
    category: habit.category,
    source: habit.source,
    source_key: habit.sourceKey,
    schedule_days: period.scheduleDays,
    target_per_week: period.targetPerWeek,
    time_of_day: habit.timeOfDay,
    sort_order: habit.sortOrder,
    paused_at: period.state === "paused" ? new Date().toISOString() : null,
    archived_at: period.state === "archived" ? new Date().toISOString() : null,
    created_at: `${habit.createdDate}T12:00:00Z`,
    updated_at: habit.updatedAt,
    reset_generation: resetGeneration,
  };
}

function rowToHabit(row: HabitRow, history: HistoryRow[]): HabitDef {
  const periods: SchedulePeriod[] = history
    .filter((h) => h.habit_id === row.id)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from))
    .map((h) => ({
      effectiveFrom: h.effective_from,
      effectiveUntil: h.effective_until,
      scheduleDays: h.schedule_days,
      targetPerWeek: h.target_per_week,
      state: h.state,
    }));
  if (periods.length === 0) {
    periods.push({
      effectiveFrom: row.created_at.slice(0, 10),
      effectiveUntil: null,
      scheduleDays: row.schedule_days,
      targetPerWeek: row.target_per_week,
      state: row.archived_at ? "archived" : row.paused_at ? "paused" : "active",
    });
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    category: row.category,
    source: row.source,
    sourceKey: row.source_key,
    timeOfDay: row.time_of_day?.slice(0, 5) ?? null,
    sortOrder: row.sort_order,
    createdDate: row.created_at.slice(0, 10),
    updatedAt: row.updated_at,
    history: periods,
  };
}

async function pushHabitRows(
  habit: HabitDef,
  userId: string,
  allowSourceRecreate = false,
  allowPreReset = false,
  resetGeneration = loadStore(userId).resetGeneration,
): Promise<string> {
  if (!neon) return habit.id;
  const historyRows: HistoryRow[] = habit.history.map((p) => ({
    user_id: userId,
    habit_id: habit.id,
    effective_from: p.effectiveFrom,
    effective_until: p.effectiveUntil,
    schedule_days: p.scheduleDays,
    target_per_week: p.targetPerWeek,
    state: p.state,
  }));
  const { data, error } = await neon.rpc("upsert_habit_with_history", {
    p_habit: habitToRow(habit, userId, resetGeneration),
    p_history: historyRows,
    p_allow_source_recreate: allowSourceRecreate,
    p_allow_pre_reset: allowPreReset,
    p_expected_user: userId,
    p_expected_generation: resetGeneration,
  });
  if (error) throw new Error(error.message);
  return (data as string) ?? habit.id;
}

/** Remap a local habit id to the server-canonical id (RC-27). */
function remapLocalHabitId(userId: string, fromId: string, toId: string) {
  if (fromId === toId) return;
  const store = loadStore(userId);
  const remapped = remapDays(store, new Map([[fromId, toId]]));
  saveStore(
    {
      ...store,
      habits: store.habits.map((h) => (h.id === fromId ? { ...h, id: toId } : h)),
      days: remapped.days,
      entryUpdatedAt: remapped.entryUpdatedAt,
      syncedHabitIds: Array.from(
        new Set(store.syncedHabitIds.map((id) => (id === fromId ? toId : id))),
      ),
      overflowHabits: store.overflowHabits.map((h) =>
        h.id === fromId ? { ...h, id: toId } : h,
      ),
      tombstones: store.tombstones.map((t) =>
        t.habitId === fromId ? { ...t, habitId: toId } : t,
      ),
      pendingMergeDecisions: store.pendingMergeDecisions.map((d) => ({
        ...d,
        localHabitId: d.localHabitId === fromId ? toId : d.localHabitId,
        cloudHabitId: d.cloudHabitId === fromId ? toId : d.cloudHabitId,
      })),
    },
    userId,
  );
  // RC-37: queued mutations must follow the canonical id too.
  saveQueue(userId, remapQueueOps(loadQueue(userId), fromId, toId));
}

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const nowIso = () => new Date().toISOString();
const opId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

// ---------------------------------------------------------------------------
// Durable queue (RC-24)
// ---------------------------------------------------------------------------
function enqueue(userId: string, op: Omit<SyncOp, "id" | "userId" | "enqueuedAt" | "attempts" | "lastError">): boolean {
  const queue = loadQueue(userId);
  // RC-34B defense in depth (use-habits blocks before mutating local
  // state; enqueueOp enforces it again): nothing intervenes in a
  // pending reset, and a duplicate reset keeps the original resetId.
  if (hasPendingReset(queue.ops, userId)) return false;
  const payload =
    op.payload && typeof op.payload === "object"
      ? {
          ...(op.payload as Record<string, unknown>),
          resetGeneration:
            (op.payload as { resetGeneration?: number }).resetGeneration ??
            loadStore(userId).resetGeneration,
        }
      : op.payload;
  const next = enqueueOp(queue, {
    ...op,
    payload,
    id: opId(),
    userId,
    enqueuedAt: nowIso(),
    attempts: 0,
    lastError: null,
  });
  saveQueue(userId, next);
  emitSync();
  void flushQueue(userId);
  return true;
}

async function executeOp(userId: string, op: SyncOp): Promise<void> {
  if (!neon) return;
  switch (op.kind) {
    case "habit": {
      const { habit, allowSourceRecreate, resetGeneration } = op.payload as {
        habit: HabitDef;
        allowSourceRecreate?: boolean;
        resetGeneration?: number;
      };
      const canonical = await pushHabitRows(
        habit,
        userId,
        allowSourceRecreate ?? false,
        false,
        resetGeneration ?? loadStore(userId).resetGeneration,
      );
      remapLocalHabitId(userId, habit.id, canonical);
      return;
    }
    case "deleteHabit": {
      const { error } = await neon
        .from("habits")
        .delete()
        .eq("id", op.habitId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
      return;
    }
    case "entry": {
      const p = op.payload as {
        entryDate: string;
        habitId: string;
        completed: boolean;
        updatedAt: string;
        sourceKey: string | null;
        resetGeneration?: number;
      };
      const { error } = await neon.from("habit_entries").upsert(
        {
          user_id: userId,
          habit_id: p.habitId,
          habit_key: p.sourceKey,
          entry_date: p.entryDate,
          completed: p.completed,
          updated_at: p.updatedAt,
          reset_generation:
            p.resetGeneration ?? loadStore(userId).resetGeneration,
        },
        { onConflict: "user_id,habit_id,entry_date" },
      );
      if (error) throw new Error(error.message);
      return;
    }
    case "settings": {
      const p = op.payload as {
        settings: Settings;
        updatedAt: string;
        resetGeneration?: number;
      };
      const { error } = await neon.from("profiles").upsert(
        {
          user_id: userId,
          week_start: p.settings.weekStart,
          daily_goal: p.settings.dailyGoal,
          timezone: p.settings.timezone ?? deviceTimezone(),
          updated_at: p.updatedAt,
          settings_reset_generation:
            p.resetGeneration ?? loadStore(userId).resetGeneration,
        },
        { onConflict: "user_id" },
      );
      if (error) throw new Error(error.message);
      return;
    }
    case "reset": {
      // RC-34: server-side reset generation. The RPC deletes account
      // habit data, bumps profiles.reset_generation, stamps reset_at,
      // and reseeds defaults atomically; guards then reject pre-reset
      // stale uploads from other devices. Idempotent per resetId, so a
      // retry after a lost ack never deletes post-reset data.
      // RC-34B: the local namespace was NOT cleared when the reset was
      // requested; it is replaced only now, on ack, so offline
      // changes are never discarded before the reset actually runs
      // (intervening changes were paused while it was pending).
      const p = op.payload as {
        resetId: string;
        resetAt: string;
        resetGeneration?: number;
      };
      const { data, error } = await neon.rpc("reset_account_history", {
        p_reset_id: p.resetId,
        p_expected_user: userId,
        p_expected_generation:
          p.resetGeneration ?? loadStore(userId).resetGeneration,
      });
      if (error) throw new Error(error.message);
      // RC-34A: consume reset_generation/reset_at and, when present,
      // current_generation/current_reset_at defensively — max/latest
      // wins, an older ack never regresses known state.
      const before = loadStore(userId);
      const acked = applyResetAck(
        { resetGeneration: before.resetGeneration, resetAt: before.resetAt },
        data,
      );
      const resetAt = acked.resetAt ?? p.resetAt;
      saveStore(
        {
          ...emptyStore(),
          profile: before.profile,
          resetAt,
          resetGeneration: acked.resetGeneration,
        },
        userId,
      );
      saveQueue(
        userId,
        dropPreResetOps(loadQueue(userId), resetAt, acked.resetGeneration),
      );
      emitSync();
      // Pull the reseeded canonical defaults. If this flush is part of
      // a merge, single-flight returns that merge, which pulls anyway.
      void mergeOnSignIn(userId);
      return;
    }
  }
}

/** Remove a locally-held habit the server says was deleted (CB-05/RC-30). */
function purgeLocalHabit(userId: string, habitId: string) {
  const store = loadStore(userId);
  if (!store.habits.some((h) => h.id === habitId)) return;
  const allowed = new Set(
    store.habits.filter((h) => h.id !== habitId).map((h) => h.id),
  );
  const purged = purgeOrphanEntries(store.days, store.entryUpdatedAt, allowed);
  saveStore(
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

const flushing = new Map<string, Promise<void>>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function flushQueue(userId: string): Promise<void> {
  const existing = flushing.get(userId);
  if (existing) return existing;
  const run = (async () => {
    if (!neon) return;
    for (;;) {
      if (currentUserId !== userId) return; // session moved on
      const queue = loadQueue(userId);
      // RC-36: only this account's ops may execute under its session.
      const [op] = orderedOps(opsForUser(queue.ops, userId));
      if (!op) return;
      try {
        await executeOp(userId, op);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (currentUserId !== userId) return; // retry next sign-in (RC-36)
        if (message.includes("account_reset") && op.kind === "entry") {
          // Pre-reset stale check-in: drop the op, keep the habit.
          const q = loadQueue(userId);
          saveQueue(userId, {
            ...q,
            ops: q.ops.filter((o) => o.id !== op.id),
            lastSyncedAt: nowIso(),
          });
          emitSync();
          continue;
        }
        if (
          (message.includes("habit_deleted") ||
            message.includes("account_reset")) &&
          op.habitId
        ) {
          // Server deletion marker wins: purge locally, ack the op.
          purgeLocalHabit(userId, op.habitId);
          const q = loadQueue(userId);
          saveQueue(userId, {
            ...q,
            ops: q.ops.filter((o) => o.id !== op.id),
            lastSyncedAt: nowIso(),
          });
          emitSync();
          continue;
        }
        const q = loadQueue(userId);
        saveQueue(userId, {
          ...q,
          lastError: message,
          ops: q.ops.map((o) =>
            o.id === op.id
              ? { ...o, attempts: o.attempts + 1, lastError: message }
              : o,
          ),
        });
        emitSync();
        const delay = Math.min(60_000, 5_000 * (op.attempts + 1));
        const old = retryTimers.get(userId);
        if (old) clearTimeout(old);
        retryTimers.set(
          userId,
          setTimeout(() => void flushQueue(userId), delay),
        );
        return;
      }
      // Session switched mid-flight: keep the op for an idempotent
      // retry at next sign-in rather than acking under the wrong
      // account (RC-36).
      if (currentUserId !== userId) return;
      // Ack only if the op was not coalesced into a newer payload in flight.
      const q = loadQueue(userId);
      const current = q.ops.find((o) => o.id === op.id);
      saveQueue(userId, {
        ...q,
        lastError: null,
        lastSyncedAt: nowIso(),
        ops: current ? q.ops.filter((o) => o.id !== op.id) : q.ops,
      });
      emitSync();
    }
  })();
  flushing.set(userId, run);
  void run.finally(() => flushing.delete(userId));
  return run;
}

// ---------------------------------------------------------------------------
// Public push API (enqueue, never fire-and-forget)
// ---------------------------------------------------------------------------
export function pushHabit(
  habit: HabitDef,
  opts: { allowSourceRecreate?: boolean } = {},
) {
  if (!neon || !currentUserId || !isUuid(habit.id)) return;
  enqueue(currentUserId, {
    kind: "habit",
    habitId: habit.id,
    payload: { habit, allowSourceRecreate: opts.allowSourceRecreate ?? false },
    clientUpdatedAt: habit.updatedAt,
  });
}

export function pushDeleteHabit(habitId: string) {
  if (!neon || !currentUserId || !isUuid(habitId)) return;
  enqueue(currentUserId, {
    kind: "deleteHabit",
    habitId,
    payload: { habitId, deletedAt: nowIso() },
    clientUpdatedAt: nowIso(),
  });
}

export function pushSettings(settings: Settings, updatedAt: string = nowIso()) {
  if (!neon || !currentUserId) return;
  enqueue(currentUserId, {
    kind: "settings",
    payload: { settings, updatedAt },
    clientUpdatedAt: updatedAt,
  });
}

export function pushEntry(
  entryDate: string,
  habitId: string,
  completed: boolean,
  updatedAt: string = nowIso(),
) {
  if (!neon || !currentUserId || !isUuid(habitId)) return;
  const habit = loadStore(currentUserId).habits.find((h) => h.id === habitId);
  enqueue(currentUserId, {
    kind: "entry",
    habitId,
    entryDate,
    payload: {
      entryDate,
      habitId,
      completed,
      updatedAt,
      sourceKey: habit?.source === "default" ? habit.sourceKey : null,
    },
    clientUpdatedAt: updatedAt,
  });
}

/**
 * Account reset (RC-34/34B): cross-device, via durable queue + server
 * RPC. Enqueueing flushes immediately, so an online reset executes
 * right away; offline it stays queued (namespace intact, mutations
 * paused) until reconnect. Returns false if one is already pending —
 * the original resetId is kept for idempotent retry.
 */
export function pushReset(resetAt: string): boolean {
  if (!neon || !currentUserId) return false;
  return enqueue(currentUserId, {
    kind: "reset",
    payload: { resetId: opId(), resetAt },
    clientUpdatedAt: resetAt,
  });
}

/** Pending unsynced changes for an account (RC-36 sign-out warning). */
export function pendingSyncCount(userId: string): number {
  return opsForUser(loadQueue(userId).ops, userId).length;
}

export async function ensureProfile(userId: string, displayName: string) {
  if (!neon) return;
  // Insert-only: never bump profile updated_at (settings LWW uses it).
  const { error } = await neon
    .from("profiles")
    .upsert(
      { user_id: userId, display_name: displayName },
      { onConflict: "user_id", ignoreDuplicates: true },
    );
  if (error) console.warn("Neon sync (profile) failed:", error.message);
}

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
        )
      ) {
        (days[date] ??= {})[mapped] = done;
        (stamps[date] ??= {})[mapped] = stamp;
      }
    }
  }
  return { days, entryUpdatedAt: stamps };
}

// RC-33: meaningful-guest detection + fingerprint live in merge.ts.

// ---------------------------------------------------------------------------
// Sign-in merge (single-flight, generation-guarded, rebased)
// ---------------------------------------------------------------------------
const mergeInFlight = new Map<string, Promise<void>>();

export function mergeOnSignIn(
  userId: string,
  opts: { forceGuestImport?: boolean } = {},
): Promise<void> {
  const existing = mergeInFlight.get(userId);
  if (existing && !opts.forceGuestImport) return existing;
  const run = mergeWithRebase(userId, opts).finally(() => {
    mergeInFlight.delete(userId);
  });
  mergeInFlight.set(userId, run);
  return run;
}

async function mergeWithRebase(
  userId: string,
  opts: { forceGuestImport?: boolean },
): Promise<void> {
  const gen = generation;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const stable = await mergeOnce(userId, gen, opts);
    if (stable || generation !== gen || currentUserId !== userId) return;
    // Local edits landed during merge: re-run once against fresh snapshot
    // so nothing is clobbered (CB-05).
  }
}

/** Returns false when the account store changed mid-merge (rebase). */
async function mergeOnce(
  userId: string,
  gen: number,
  opts: { forceGuestImport?: boolean },
): Promise<boolean> {
  if (!neon) return true;
  const stale = () => generation !== gen || currentUserId !== userId;
  try {
    // Flush pending mutations first so the pull sees our latest writes.
    await flushQueue(userId);
    if (stale()) return true;
    // RC-34B: reset still pending (e.g. offline) — do not pull, push
    // or merge intervening state. Local namespace stays intact and
    // mutations stay paused until the reset acks, then we pull fresh.
    if (hasPendingReset(loadQueue(userId).ops, userId)) {
      emitSync();
      return true;
    }

    const guest = loadStore(null);
    const accountSnapshot = loadStore(userId);
    const snapshotJson = JSON.stringify({
      habits: accountSnapshot.habits,
      days: accountSnapshot.days,
    });

    const importedHere = guest.mergedIntoUserIds.includes(userId);
    // RC-33: meaningful guest history imports ONLY with explicit
    // consent, including into the first account (shared-device safety).
    // Pristine defaults never prompt. A "keep separate" decision is
    // remembered for this exact guest history in this account only.
    const meaningful = guestHasMeaningfulData(guest);
    const fingerprint = meaningful ? guestFingerprint(guest) : null;
    const declined =
      fingerprint !== null &&
      accountSnapshot.guestImportDeclinedFingerprint === fingerprint;
    const doImport =
      !importedHere && meaningful && Boolean(opts.forceGuestImport);
    const pendingGuestImport =
      !importedHere && meaningful && !declined && !doImport;

    let local: Store = doImport
      ? {
          ...accountSnapshot,
          habits: dedupeLocalHabits([
            ...accountSnapshot.habits,
            ...guest.habits,
          ]),
          days: { ...accountSnapshot.days },
          entryUpdatedAt: { ...accountSnapshot.entryUpdatedAt },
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
        }
      : { ...accountSnapshot };
    if (doImport) {
      const remapped = remapDays(
        { ...guest, days: guest.days, entryUpdatedAt: guest.entryUpdatedAt },
        new Map(),
      );
      for (const [date, day] of Object.entries(remapped.days)) {
        for (const [habitId, done] of Object.entries(day)) {
          const stamp = remapped.entryUpdatedAt[date][habitId];
          const existingStamp = local.entryUpdatedAt[date]?.[habitId];
          if (
            !existingStamp ||
            entryWins(
              { completed: done, updatedAt: stamp },
              {
                completed: local.days[date]?.[habitId] ?? false,
                updatedAt: existingStamp,
              },
            )
          ) {
            (local.days[date] ??= {})[habitId] = done;
            (local.entryUpdatedAt[date] ??= {})[habitId] = stamp;
          }
        }
      }
    }

    // RC-39/RI-11: paginate every pull so long histories cannot be
    // silently truncated by the Data API row cap.
    const client = neon;
    const fetchAll = (
      table: string,
      columns: string,
      keyOf: (row: Record<string, unknown>) => string,
    ) =>
      fetchAllPages<Record<string, unknown>>(
        async (from, to) => {
          // RC-39: unique deterministic ordering (PAGINATION_ORDERS),
          // chained so page boundaries cannot repeat/skip rows.
          let query = client.from(table).select(columns);
          for (const column of PAGINATION_ORDERS[table] ?? ["id"]) {
            query = query.order(column, { ascending: true });
          }
          const res = await query.range(from, to);
          return {
            data: (res.data ?? null) as Record<string, unknown>[] | null,
            error: res.error,
          };
        },
        { pageSize: 1000, keyOf },
      );
    const [habitsRes, historyRes, entriesRes, profileRes, deletionsRes] =
      await Promise.all([
        fetchAll("habits", "*", (r) => String(r.id)),
        fetchAll(
          "habit_schedule_history",
          "*",
          (r) => `${String(r.habit_id)}:${String(r.effective_from)}`,
        ),
        fetchAll(
          "habit_entries",
          "habit_id, habit_key, entry_date, completed, updated_at",
          (r) =>
            `${String(r.entry_date)}:${String(r.habit_id ?? "")}:${String(r.habit_key ?? "")}`,
        ),
        neon.from("profiles").select("*").eq("user_id", userId),
        fetchAll(
          "habit_deletions",
          "habit_id, source_key, deleted_at",
          (r) => String(r.habit_id),
        ),
      ]);
    if (stale()) return true;
    for (const res of [habitsRes, historyRes, entriesRes, profileRes, deletionsRes]) {
      if (res.error) throw new Error(res.error.message);
    }
    // RC-34: account was reset (maybe on another device) since this
    // cache was written. Purge pre-reset local state and queued stale
    // uploads; cloud rows below are post-reset truth. A pending reset
    // op of our own means the reset has not executed yet — keep local.
    const profileRow = (profileRes.data ?? [])[0] as
      | {
          week_start?: number;
          daily_goal?: number | null;
          timezone?: string | null;
          updated_at?: string;
          reset_generation?: number;
          reset_at?: string | null;
        }
      | undefined;
    const cloudResetAt = profileRow?.reset_at ?? null;
    const resetPending = loadQueue(userId).ops.some(
      (o) => o.kind === "reset",
    );
    if (
      cloudResetAt &&
      !resetPending &&
      (!local.resetAt || isNewer(cloudResetAt, local.resetAt))
    ) {
      saveQueue(
        userId,
        dropPreResetOps(
          loadQueue(userId),
          cloudResetAt,
          profileRow?.reset_generation,
        ),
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
        settings: { weekStart: 1, dailyGoal: null, timezone: deviceTimezone() },
        settingsUpdatedAt: cloudResetAt,
        resetAt: cloudResetAt,
        // RC-34A: never regress, even if this profile read is stale.
        resetGeneration: monotonicResetGeneration(
          local.resetGeneration,
          profileRow?.reset_generation,
        ),
      };
    } else if (profileRow?.reset_generation) {
      local = {
        ...local,
        resetGeneration: monotonicResetGeneration(
          local.resetGeneration,
          profileRow.reset_generation,
        ),
      };
    }

    const deletedIds = new Set(
      ((deletionsRes.data ?? []) as unknown as Array<{ habit_id: string }>).map(
        (d) => d.habit_id,
      ),
    );
    const cloudHabits = ((habitsRes.data ?? []) as unknown as HabitRow[]).map((row) =>
      rowToHabit(row, (historyRes.data ?? []) as unknown as HistoryRow[]),
    );

    // Tombstones: enqueue deletes; only clear after server ack (CB-05).
    for (const tomb of local.tombstones) {
      if (isUuid(tomb.habitId) && !deletedIds.has(tomb.habitId)) {
        enqueue(userId, {
          kind: "deleteHabit",
          habitId: tomb.habitId,
          payload: { habitId: tomb.habitId, deletedAt: tomb.deletedAt },
          clientUpdatedAt: tomb.deletedAt,
        });
      }
    }
    await flushQueue(userId);
    if (stale()) return true;
    const pendingDeletes = new Set(
      loadQueue(userId)
        .ops.filter((o) => o.kind === "deleteHabit")
        .map((o) => o.habitId),
    );
    const remainingTombstones = local.tombstones.filter((t) =>
      pendingDeletes.has(t.habitId),
    );
    const tombstoned = new Set(local.tombstones.map((t) => t.habitId));
    const cloud = cloudHabits.filter(
      (h) => !tombstoned.has(h.id) && !deletedIds.has(h.id),
    );

    const localCandidates = filterDeletedElsewhere(
      local.habits.filter((h) => !tombstoned.has(h.id) && !deletedIds.has(h.id)),
      cloud,
      local.syncedHabitIds,
    );
    const plan = planMerge(localCandidates, cloud);
    // Guest legacy ids matched by sourceKey also remap their entries.
    // Include pre-dedupe guest habits: dedupe can drop a guest default
    // when the account cache holds the seeded cloud copy, while guest
    // entries remain keyed by the legacy id.
    const idMap = sourceKeyIdRemap(
      [...local.habits, ...(doImport ? guest.habits : [])],
      cloud,
      plan.matched,
    );

    const created: HabitDef[] = [];
    for (const habit of plan.create) {
      const toCreate = isUuid(habit.id)
        ? habit
        : { ...habit, id: crypto.randomUUID() };
      try {
        const canonical = await pushHabitRows(toCreate, userId, false, doImport);
        if (stale()) return true;
        idMap.set(habit.id, canonical);
        created.push({ ...toCreate, id: canonical });
      } catch (err) {
        // Deleted on another device: do not resurrect via merge (CB-05).
        if (!(err instanceof Error) || !err.message.includes("habit_deleted")) {
          throw err;
        }
      }
    }

    const finalHabits: HabitDef[] = [];
    for (const cloudHabit of cloud) {
      const localMatch = localCandidates.find(
        (h) => idMap.get(h.id) === cloudHabit.id,
      );
      if (localMatch && isNewer(localMatch.updatedAt, cloudHabit.updatedAt)) {
        const winner = { ...localMatch, id: cloudHabit.id };
        await pushHabitRows(winner, userId, false, doImport);
        if (stale()) return true;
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
    const cloudEntries: CloudEntry[] = (
      (entriesRes.data ?? []) as unknown as Array<{
        habit_id: string | null;
        habit_key: string | null;
        entry_date: string;
        completed: boolean;
        updated_at: string;
      }>
    )
      .map((row) => {
        const habitId =
          row.habit_id ??
          cloud.find((h) => h.sourceKey === row.habit_key)?.id ??
          null;
        return habitId
          ? {
              habitId,
              entryDate: row.entry_date,
              completed: row.completed,
              updatedAt: row.updated_at,
            }
          : null;
      })
      .filter((e): e is CloudEntry => e !== null && !deletedIds.has(e.habitId));

    const entryMerge = mergeEntries(
      remapped.days,
      remapped.entryUpdatedAt,
      cloudEntries,
      allowedIds,
    );
    const localOnlyIds = new Set(localOnly.map((h) => h.id));
    const habitById = new Map(finalHabits.map((h) => [h.id, h]));
    const rows = entryMerge.toPush
      .filter((e) => !localOnlyIds.has(e.habitId) && isUuid(e.habitId))
      .map((e) => ({
        user_id: userId,
        habit_id: e.habitId,
        habit_key:
          habitById.get(e.habitId)?.source === "default"
            ? habitById.get(e.habitId)?.sourceKey ?? null
            : null,
        entry_date: e.entryDate,
        completed: e.completed,
        // Generation, not lifted timestamps, authorizes import (RC-34).
        updated_at: e.updatedAt,
        reset_generation: monotonicResetGeneration(
          local.resetGeneration,
          profileRow?.reset_generation,
        ),
      }));
    if (rows.length > 0) {
      const { error } = await neon
        .from("habit_entries")
        .upsert(rows, { onConflict: "user_id,habit_id,entry_date" });
      if (error) throw new Error(error.message);
      if (stale()) return true;
    }

    // Settings LWW (cloud profile updated_at vs local settings stamp).
    const profile = profileRow;
    let settings: Settings;
    let settingsUpdatedAt: string;
    if (
      profile &&
      !isNewer(local.settingsUpdatedAt, profile.updated_at ?? "1970-01-01")
    ) {
      settings = {
        weekStart: profile.week_start ?? 1,
        dailyGoal: profile.daily_goal ?? null,
        timezone: profile.timezone ?? deviceTimezone(),
      };
      settingsUpdatedAt = profile.updated_at ?? local.settingsUpdatedAt;
    } else {
      settings = { ...local.settings, timezone: deviceTimezone() };
      settingsUpdatedAt = local.settingsUpdatedAt;
      if (currentUserId === userId) pushSettings(settings, settingsUpdatedAt);
    }

    // Rebase check: account cache changed while merging?
    const nowSnapshot = loadStore(userId);
    const changed =
      JSON.stringify({ habits: nowSnapshot.habits, days: nowSnapshot.days }) !==
      snapshotJson;
    if (changed && storeNamespace() === userId) return false;

    const purged = purgeOrphanEntries(
      entryMerge.days,
      entryMerge.entryUpdatedAt,
      allowedIds,
    );
    const merged: Store = {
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
      tombstones: remainingTombstones,
      syncedHabitIds: finalHabits
        .filter((h) => !localOnlyIds.has(h.id))
        .map((h) => h.id),
      pendingGuestImport,
    };
    if (stale()) return true;
    saveStore(merged, userId);
    if (doImport) {
      const guestNow = loadStore(null);
      saveStore(
        {
          ...guestNow,
          mergedIntoUserIds: Array.from(
            new Set([...guestNow.mergedIntoUserIds, userId]),
          ),
        },
        null,
      );
    }
    lastPullError = null;
    emitSync();
    return true;
  } catch (err) {
    lastPullError =
      err instanceof Error ? err.message : "Could not refresh from cloud.";
    console.warn("Neon sync (merge) failed:", err);
    emitSync();
    return true;
  }
}

/** Explicit guest-import consent (RC-33): "Bring your habits with you?" */
export async function importGuestData(): Promise<void> {
  if (!currentUserId || isResetInProgress()) return;
  await mergeOnSignIn(currentUserId, { forceGuestImport: true });
}

/** "Keep separate" (RC-33): remember for this exact guest history. */
export function dismissGuestImport() {
  if (!currentUserId) return;
  const guest = loadStore(null);
  const store = loadStore(currentUserId);
  saveStore(
    {
      ...store,
      pendingGuestImport: false,
      guestImportDeclinedFingerprint: guestHasMeaningfulData(guest)
        ? guestFingerprint(guest)
        : store.guestImportDeclinedFingerprint,
    },
    currentUserId,
  );
}

/** Retry overflow habits after pause/archive frees a slot (CB-06). */
export function retryOverflow() {
  if (!currentUserId || isResetInProgress()) return;
  const store = loadStore(currentUserId);
  if (store.overflowHabits.length === 0) return;
  void mergeOnSignIn(currentUserId);
}

/** Resolve an ambiguous merge: merge into cloud habit, or keep separate. */
export async function resolveMergeDecision(
  localHabitId: string,
  merge: boolean,
): Promise<void> {
  const userId = currentUserId;
  if (isResetInProgress(userId)) return;
  const store = loadStore(userId);
  const decision = store.pendingMergeDecisions.find(
    (d) => d.localHabitId === localHabitId,
  );
  if (!decision) return;
  if (merge) {
    const idMap = new Map([[localHabitId, decision.cloudHabitId]]);
    const remapped = remapDays(store, idMap);
    const next: Store = {
      ...store,
      pendingMergeDecisions: store.pendingMergeDecisions.filter(
        (d) => d.localHabitId !== localHabitId,
      ),
      habits: store.habits.filter((h) => h.id !== localHabitId),
      days: remapped.days,
      entryUpdatedAt: remapped.entryUpdatedAt,
    };
    saveStore(next, userId);
    for (const [date, day] of Object.entries(next.days)) {
      if (decision.cloudHabitId in day) {
        pushEntry(
          date,
          decision.cloudHabitId,
          day[decision.cloudHabitId],
          next.entryUpdatedAt[date]?.[decision.cloudHabitId],
        );
      }
    }
    return;
  }
  const habit = store.habits.find((h) => h.id === localHabitId);
  if (!habit || !userId) return;
  if (isActive(habit) && store.habits.filter(isActive).length > MAX_ACTIVE_HABITS) {
    return; // keep the decision until a slot frees
  }
  pushHabit(habit);
  await flushQueue(userId);
  const stillPending = loadQueue(userId).ops.some(
    (o) => o.kind === "habit" && o.habitId === habit.id,
  );
  if (stillPending) return; // decision retained until ack
  const next: Store = {
    ...loadStore(userId),
    pendingMergeDecisions: store.pendingMergeDecisions.filter(
      (d) => d.localHabitId !== localHabitId,
    ),
    syncedHabitIds: Array.from(new Set([...store.syncedHabitIds, habit.id])),
  };
  saveStore(next, userId);
  for (const [date, day] of Object.entries(next.days)) {
    if (habit.id in day) {
      pushEntry(date, habit.id, day[habit.id], next.entryUpdatedAt[date]?.[habit.id]);
    }
  }
}

export { clearQueue };
