/**
 * Durable sync queue (RC-24). Every signed-in mutation is persisted to a
 * per-account localStorage key BEFORE any network attempt, coalesced,
 * flushed FIFO with dependency ordering, and only removed on server ack.
 * Failures stay visible in sync status instead of console.warn.
 */

export type SyncOpKind = "habit" | "deleteHabit" | "entry" | "settings" | "reset";

export interface SyncOp {
  id: string;
  /** Owning account (RC-36): an op must only ever execute under this
   * account's session, even if it somehow lands in another queue. */
  userId: string;
  kind: SyncOpKind;
  /** Habit id for habit/deleteHabit/entry ops. */
  habitId?: string;
  entryDate?: string;
  /** JSON payload snapshot captured at enqueue time. */
  payload: unknown;
  clientUpdatedAt: string;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export interface SyncQueueState {
  ops: SyncOp[];
  lastSyncedAt: string | null;
  lastError: string | null;
}

export const EMPTY_QUEUE: SyncQueueState = {
  ops: [],
  lastSyncedAt: null,
  lastError: null,
};

export function queueKey(userId: string): string {
  return `healthy-habits-tracker:v2:user:${userId}:sync-queue`;
}

function coalesceKey(op: SyncOp): string {
  switch (op.kind) {
    case "habit":
      return `habit:${op.habitId}`;
    case "deleteHabit":
      return `delete:${op.habitId}`;
    case "entry":
      return `entry:${op.habitId}:${op.entryDate}`;
    case "settings":
      return "settings";
    case "reset":
      return "reset";
  }
}

/**
 * Enqueue with coalescing: latest payload wins per key, original
 * enqueuedAt (FIFO position) is kept. deleteHabit supersedes pending
 * habit/entry ops for that habit; reset supersedes everything.
 */
export function enqueueOp(state: SyncQueueState, op: SyncOp): SyncQueueState {
  let ops = state.ops;
  if (op.kind === "reset") {
    ops = [];
  } else if (op.kind === "deleteHabit") {
    ops = ops.filter(
      (o) =>
        !(
          (o.kind === "habit" || o.kind === "entry") &&
          o.habitId === op.habitId
        ),
    );
  }
  const key = coalesceKey(op);
  const idx = ops.findIndex((o) => coalesceKey(o) === key);
  if (idx >= 0) {
    const merged = { ...op, enqueuedAt: ops[idx].enqueuedAt };
    ops = ops.map((o, i) => (i === idx ? merged : o));
  } else {
    ops = [...ops, op];
  }
  return { ...state, ops };
}

/** Dependency order: reset/habit/delete before entries/settings. */
export function orderedOps(ops: SyncOp[]): SyncOp[] {
  const rank: Record<SyncOpKind, number> = {
    reset: 0,
    habit: 1,
    deleteHabit: 1,
    entry: 2,
    settings: 3,
  };
  return [...ops].sort(
    (a, b) =>
      rank[a.kind] - rank[b.kind] ||
      a.enqueuedAt.localeCompare(b.enqueuedAt),
  );
}

export type SyncStatus =
  | { state: "synced"; pending: 0; lastSyncedAt: string | null }
  | { state: "pending"; pending: number; lastSyncedAt: string | null }
  | { state: "error"; pending: number; error: string; lastSyncedAt: string | null }
  | { state: "offline"; pending: number; lastSyncedAt: string | null };

export function deriveStatus(
  queue: SyncQueueState,
  online: boolean,
): SyncStatus {
  const pending = queue.ops.length;
  if (pending === 0) {
    return { state: "synced", pending: 0, lastSyncedAt: queue.lastSyncedAt };
  }
  if (!online) {
    return { state: "offline", pending, lastSyncedAt: queue.lastSyncedAt };
  }
  const failed = queue.ops.find((o) => o.lastError);
  if (failed?.lastError) {
    return {
      state: "error",
      pending,
      error: failed.lastError,
      lastSyncedAt: queue.lastSyncedAt,
    };
  }
  return { state: "pending", pending, lastSyncedAt: queue.lastSyncedAt };
}

// ---------------------------------------------------------------------------
// Persistence (per account; guest has no queue — import covers guest data)
// ---------------------------------------------------------------------------
/** RC-36: ops belonging to one account; foreign ops are preserved in
 * storage but never executed under another account's session. */
export function opsForUser(ops: SyncOp[], userId: string): SyncOp[] {
  return ops.filter((o) => o.userId === userId);
}

/**
 * RC-34: after an account reset, queued mutations stamped at/before the
 * reset are pre-reset stale uploads and are dropped. The reset op
 * itself and anything stamped after the reset are kept.
 */
export function dropPreResetOps(
  state: SyncQueueState,
  resetAtIso: string,
): SyncQueueState {
  const cutoff = Date.parse(resetAtIso);
  if (Number.isNaN(cutoff)) return state;
  return {
    ...state,
    ops: state.ops.filter(
      (o) => o.kind === "reset" || Date.parse(o.clientUpdatedAt) > cutoff,
    ),
  };
}

export function loadQueue(userId: string): SyncQueueState {
  if (typeof window === "undefined") return { ...EMPTY_QUEUE, ops: [] };
  try {
    const raw = window.localStorage.getItem(queueKey(userId));
    if (!raw) return { ...EMPTY_QUEUE, ops: [] };
    const parsed = JSON.parse(raw) as Partial<SyncQueueState>;
    return {
      ops: Array.isArray(parsed.ops) ? parsed.ops : [],
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      lastError: parsed.lastError ?? null,
    };
  } catch {
    return { ...EMPTY_QUEUE, ops: [] };
  }
}

export function saveQueue(userId: string, state: SyncQueueState): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(queueKey(userId), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearQueue(userId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(queueKey(userId));
  } catch {
    // ignore
  }
}
