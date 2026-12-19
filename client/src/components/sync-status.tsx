import { useEffect, useState } from "react";
import { Check, CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  RESET_IN_PROGRESS_MESSAGE,
  SYNC_EVENT,
  currentSyncUser,
  getSyncStatus,
  isResetInProgress,
  retrySync,
} from "@/lib/sync";
import { STORE_EVENT } from "@/lib/habits";
import type { SyncStatus as Status } from "@/lib/sync-queue";

/** Visible sync state (RC-24): synced / waiting / offline / failed-retry. */
export function SyncStatus() {
  const [status, setStatus] = useState<Status>(() => getSyncStatus());
  const [signedIn, setSignedIn] = useState(() => currentSyncUser() !== null);
  const [resetting, setResetting] = useState(() => isResetInProgress());

  useEffect(() => {
    const refresh = () => {
      setStatus(getSyncStatus());
      setSignedIn(currentSyncUser() !== null);
      setResetting(isResetInProgress());
    };
    window.addEventListener(SYNC_EVENT, refresh);
    window.addEventListener(STORE_EVENT, refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener(SYNC_EVENT, refresh);
      window.removeEventListener(STORE_EVENT, refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  // Guests see this only for a memory-only storage failure (RC-38).
  if (!signedIn && status.state !== "error") return null;

  return (
    <div
      className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground"
      role="status"
      aria-live="polite"
      data-testid="sync-status"
    >
      {resetting ? (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />
          <span>{RESET_IN_PROGRESS_MESSAGE}</span>
        </>
      ) : status.state === "synced" ? (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden />
          <span>Synced</span>
        </>
      ) : status.state === "pending" ? (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />
          <span>
            Syncing {status.pending} change{status.pending === 1 ? "" : "s"}…
          </span>
        </>
      ) : status.state === "offline" ? (
        <>
          <CloudOff className="h-3.5 w-3.5" aria-hidden />
          <span>
            Saved on this device — will sync when you're back online (
            {status.pending} waiting)
          </span>
        </>
      ) : status.state === "error" ? (
        <>
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
          <span>{status.error}</span>
          <Button
            size="sm"
            variant="outline"
            className="h-11 min-h-11 px-3 text-xs"
            onClick={retrySync}
          >
            Retry
          </Button>
        </>
      ) : null}
    </div>
  );
}
