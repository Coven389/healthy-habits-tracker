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
  /** RC-38: set when persisting the queue failed (quota/blocked). Ops
   * are kept in memory and status must never claim durable/synced. */
  persistenceError?: string | null;
}

export const EMPTY_QUEUE: SyncQueueState = {
  ops: [],
  lastSyncedAt: null,
  lastError: null,
};

/** RC-38: explicit copy — a storage failure is memory-only, never
 * "saved on this device". Shown verbatim in sync status. */
export const STORAGE_MEMORY_ONLY_MESSAGE =
  "Storage is full or blocked, so your latest changes are only in memory right now and will be lost if you close the app or this tab. Keep this tab open, free up space or allow site storage, then retry sync.";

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
  // RC-34B: while a reset is pending, intervening habit/entry/settings
  // changes are prevented (not silently queued then discarded by the
  // reset). A second reset keeps the original op/resetId so a retry
  // after a lost ack stays idempotent server-side.
  const pendingReset = state.ops.find(
    (o) => o.kind === "reset" && o.userId === op.userId,
  );
  if (pendingReset) return state;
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

/** RC-34B: is an account reset queued/executing for this account? */
export function hasPendingReset(ops: SyncOp[], userId: string): boolean {
  return ops.some((o) => o.kind === "reset" && o.userId === userId);
}

export const RESET_IN_PROGRESS_MESSAGE =
  "Reset in progress — habit, check-in and settings changes are paused until it finishes, so nothing new is lost. Watch the sync status.";

/**
 * RC-34A: monotonic reset generation. An older/stale ack (or a stale
 * profile read from another device) must never regress the generation
 * this device already knows, or pre-reset uploads look current again.
 */
export function monotonicResetGeneration(
  current: number,
  ...candidates: Array<unknown>
): number {
  let best = Number.isFinite(current) && current > 0 ? Math.floor(current) : 0;
  for (const c of candidates) {
    const n =
      typeof c === "number"
        ? c
        : typeof c === "string" && c.trim() !== ""
          ? Number(c)
          : NaN;
    if (Number.isFinite(n) && n > best) best = Math.floor(n);
  }
  return best;
}

export interface ResetAckState {
  resetGeneration: number;
  resetAt: string | null;
}

/**
 * RC-34A: consume a reset RPC ack defensively. The RPC returns
 * reset_generation/reset_at and (newer SQL) also
 * current_generation/current_reset_at — the *current* fields describe
 * the server's latest reset, which may be newer than this resetId's
 * original ack if another device reset again. Take max generation and
 * latest reset time across current state + every ack field present;
 * never regress either.
 */
export function applyResetAck(
  current: ResetAckState,
  ack: unknown,
): ResetAckState {
  const a = (ack ?? {}) as Record<string, unknown>;
  const resetGeneration = monotonicResetGeneration(
    current.resetGeneration,
    a.reset_generation,
    a.current_generation,
    a.current_reset_generation,
  );
  let resetAt = current.resetAt;
  for (const candidate of [a.reset_at, a.current_reset_at]) {
    if (typeof candidate !== "string") continue;
    const t = Date.parse(candidate);
    if (Number.isNaN(t)) continue;
    if (!resetAt || t > Date.parse(resetAt)) resetAt = candidate;
  }
  return { resetGeneration, resetAt };
}

// ---------------------------------------------------------------------------
// RC-39: deterministic pagination
// ---------------------------------------------------------------------------
/** Unique, deterministic orderings for every paginated pull. A
 * non-unique order (e.g. entry_date alone) lets rows straddling a page
 * boundary repeat or vanish between pages. */
export const PAGINATION_ORDERS: Record<string, string[]> = {
  habits: ["id"],
  habit_schedule_history: ["habit_id", "effective_from"],
  habit_entries: ["entry_date", "habit_id", "habit_key"],
  habit_deletions: ["habit_id"],
};

export interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

/**
 * Fetch every page. Advances by the number of rows actually returned
 * (a server/Data-API cap below the requested page size must not skip
 * rows) and stops only on an empty page — a short page may be a cap,
 * not the end. Guards: a page larger than requested (range ignored),
 * a non-progressing duplicate page (when keyOf is given), and a page
 * count ceiling all fail loudly instead of truncating silently.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<PageResult<T>>,
  opts: {
    pageSize?: number;
    maxPages?: number;
    keyOf?: (row: T) => string;
  } = {},
): Promise<{ data: T[]; error: { message: string } | null }> {
  const pageSize = opts.pageSize ?? 1000;
  const maxPages = opts.maxPages ?? 10000;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    return { data: [], error: { message: "Invalid page size." } };
  }
  const all: T[] = [];
  const seen = new Set<string>();
  let from = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchPage(from, from + pageSize - 1);
    if (res.error) return { data: all, error: res.error };
    const rows = res.data ?? [];
    if (rows.length > pageSize) {
      return {
        data: all,
        error: {
          message: `Pagination page returned ${rows.length} rows, more than the ${pageSize} requested; refusing to guess at completeness.`,
        },
      };
    }
    if (rows.length === 0) return { data: all, error: null };
    if (opts.keyOf) {
      let fresh = 0;
      for (const row of rows) {
        const key = opts.keyOf(row);
        if (!seen.has(key)) {
          seen.add(key);
          fresh += 1;
        }
      }
      if (fresh === 0) {
        return {
          data: all,
          error: {
            message:
              "Pagination made no progress (duplicate page); refusing to treat a partial history as complete.",
          },
        };
      }
    }
    all.push(...rows);
    from += rows.length;
  }
  return {
    data: all,
    error: { message: `Pagination exceeded ${maxPages} pages; refusing to truncate.` },
  };
}

/** RC-39: app-focus/visibility refresh, throttled so alt-tabbing
 * cannot hammer the Data API; merge itself is single-flight. */
export function shouldRefreshOnFocus(
  lastRefreshAtMs: number,
  nowMs: number,
  visible: boolean,
  minIntervalMs = 15000,
): boolean {
  return visible && nowMs - lastRefreshAtMs >= minIntervalMs;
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
  if (queue.persistenceError) {
    return {
      state: "error",
      pending,
      error: queue.persistenceError,
      lastSyncedAt: queue.lastSyncedAt,
    };
  }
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
  resetGeneration?: number,
): SyncQueueState {
  const cutoff = Date.parse(resetAtIso);
  return {
    ...state,
    ops: state.ops.filter((o) => {
      if (o.kind === "reset") return true;
      const gen = (o.payload as { resetGeneration?: number } | null)
        ?.resetGeneration;
      // Generation is authoritative (RC-34); timestamp is legacy fallback.
      if (resetGeneration !== undefined && gen !== undefined) {
        return gen >= resetGeneration;
      }
      return Number.isNaN(cutoff) || Date.parse(o.clientUpdatedAt) > cutoff;
    }),
  };
}

/** RC-37: canonical-id remap must reach queued ops, not just the store. */
export function remapQueueOps(
  state: SyncQueueState,
  fromId: string,
  toId: string,
): SyncQueueState {
  if (fromId === toId) return state;
  return {
    ...state,
    ops: state.ops.map((o) => {
      const payload = o.payload as Record<string, unknown> | null;
      let nextPayload = o.payload;
      if (payload && typeof payload === "object") {
        const copy: Record<string, unknown> = { ...payload };
        if (copy.habitId === fromId) copy.habitId = toId;
        const habit = copy.habit as { id?: string } | undefined;
        if (habit && habit.id === fromId) copy.habit = { ...habit, id: toId };
        nextPayload = copy;
      }
      return {
        ...o,
        habitId: o.habitId === fromId ? toId : o.habitId,
        payload: nextPayload,
      };
    }),
  };
}

/** RC-38: parse persisted queue; corruption is surfaced, never silent. */
export function parseQueue(raw: string | null): SyncQueueState {
  if (!raw) return { ...EMPTY_QUEUE, ops: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<SyncQueueState>;
    if (!Array.isArray(parsed.ops)) throw new Error("queue ops missing");
    return {
      ops: parsed.ops,
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      lastError: parsed.lastError ?? null,
      persistenceError: parsed.persistenceError ?? null,
    };
  } catch {
    return {
      ops: [],
      lastSyncedAt: null,
      lastError: "Saved sync queue was unreadable and could not be restored; any unsynced changes in it are lost. New changes are only in memory and will be lost if you close the app or this tab until storage works again.",
      persistenceError:
        "Saved sync queue was unreadable and could not be restored; any unsynced changes in it are lost. New changes are only in memory and will be lost if you close the app or this tab until storage works again.",
    };
  }
}

const memoryQueues = new Map<string, SyncQueueState>();

export function loadQueue(userId: string): SyncQueueState {
  const memory = memoryQueues.get(userId);
  if (memory) return memory;
  if (typeof window === "undefined") return { ...EMPTY_QUEUE, ops: [] };
  try {
    return parseQueue(window.localStorage.getItem(queueKey(userId)));
  } catch {
    return {
      ops: [],
      lastSyncedAt: null,
      lastError: STORAGE_MEMORY_ONLY_MESSAGE,
      persistenceError: STORAGE_MEMORY_ONLY_MESSAGE,
    };
  }
}

export function saveQueue(userId: string, state: SyncQueueState): boolean {
  if (typeof window === "undefined") {
    memoryQueues.set(userId, {
      ...state,
      persistenceError:
        state.persistenceError ?? STORAGE_MEMORY_ONLY_MESSAGE,
    });
    return false;
  }
  try {
    const clean = { ...state, persistenceError: null };
    window.localStorage.setItem(queueKey(userId), JSON.stringify(clean));
    memoryQueues.delete(userId);
    return true;
  } catch {
    // RC-38: keep ops in memory for this session and surface the
    // failure in status; never claim durable storage.
    memoryQueues.set(userId, {
      ...state,
      persistenceError: STORAGE_MEMORY_ONLY_MESSAGE,
    });
    return false;
  }
}

export function clearQueue(userId: string) {
  memoryQueues.delete(userId);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(queueKey(userId));
  } catch {
    // ignore
  }
}
