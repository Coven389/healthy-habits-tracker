import { useEffect, useState } from "react";
import { BookOpen, CheckSquare, Flame, Link2, Target, Trophy } from "lucide-react";
import { Link } from "wouter";
import { articleOfTheDay } from "@/lib/articles";
import { Badge } from "@/components/ui/badge";
import { useHabits } from "@/hooks/use-habits";
import { useAuth } from "@/hooks/use-auth";
import { consumeAuthError } from "@/lib/auth-errors";
import { habitState } from "@/lib/habits";
import {
  activityStreak,
  bestActivityStreak,
  goalPercent,
  dayStats,
  fullCompletionStreak,
  totalCheckIns,
} from "@/lib/habit-math";
import { weeklySummary, weakestHabit } from "@/lib/insights";
import { addDays, dateKey, formatKey } from "@/lib/dates";
import { downloadExport } from "@/lib/export-data";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";
import { dismissGuestImport, importGuestData } from "@/lib/sync";
import { SyncStatus } from "@/components/sync-status";

function ConnectedAccountsCard() {
  const { account, listLinkedProviders, linkSocialAccount } = useAuth();
  const [providers, setProviders] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // A failed link attempt returns here with ?error=<code>.
    setMessage(consumeAuthError());
    let cancelled = false;
    listLinkedProviders().then((list) => {
      if (!cancelled) setProviders(list);
    });
    return () => {
      cancelled = true;
    };
  }, [listLinkedProviders]);

  if (!account) return null;

  const connect = (provider: "google" | "microsoft") => {
    setBusy(provider);
    setMessage(null);
    linkSocialAccount(provider).catch((err: unknown) => {
      setMessage(
        err instanceof Error
          ? err.message
          : "Couldn't start connecting. Please try again.",
      );
      setBusy(null);
    });
  };

  const rows = [
    { id: "credential", label: "Email & password / magic link" },
    { id: "google", label: "Google" },
    { id: "microsoft", label: "Microsoft" },
  ] as const;

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-base">
          <Link2 className="h-4 w-4 text-primary" />
          Connected sign-in methods
        </CardTitle>
        <CardDescription>
          Connect Google or Microsoft to {account.email} so any of them
          signs into this same account and habit history. The provider
          account must use the same email.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {rows.map((row) => {
          const connected = providers?.includes(row.id);
          return (
            <div
              key={row.id}
              className="flex items-center justify-between gap-3"
            >
              <span className="text-sm font-medium">{row.label}</span>
              {providers === null ? (
                <span className="text-sm text-muted-foreground">
                  Checking…
                </span>
              ) : connected ? (
                <span
                  className="text-sm text-muted-foreground"
                  data-testid={`connected-${row.id}`}
                >
                  Connected
                </span>
              ) : row.id === "credential" ? (
                <span className="text-sm text-muted-foreground">
                  Not set up
                </span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => connect(row.id)}
                  data-testid={`button-connect-${row.id}`}
                >
                  {busy === row.id
                    ? "Redirecting…"
                    : `Connect ${row.label}`}
                </Button>
              )}
            </div>
          );
        })}
        {message && (
          <p className="text-sm text-muted-foreground" role="status">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ArticleOfTheDayCard() {
  const article = articleOfTheDay();
  return (
    <Card className="mt-6">
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          Article of the day
          <Badge variant="secondary">{article.category}</Badge>
          <span>{article.readMinutes} min read</span>
        </CardDescription>
        <CardTitle as="h2" className="text-lg leading-snug">
          <Link href={`/articles/${article.slug}`} className="hover:underline">
            {article.title}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="line-clamp-2 text-sm text-muted-foreground">
          {article.paragraphs[0]}
        </p>
        <Button asChild variant="ghost" className="px-0 pt-2">
          <Link href={`/articles/${article.slug}`}>Read today's article</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function SettingsCard() {
  const { store, updateSettings, resetInProgress } = useHabits();
  const { settings } = store;
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle as="h2" className="text-base">Settings</CardTitle>
        <CardDescription>
          Week start shapes weekly targets, summaries and charts. The daily
          goal is optional and off unless you turn it on.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <label className="flex items-center gap-3 text-sm font-medium">
          Week starts on
          <select
            disabled={resetInProgress}
            value={settings.weekStart}
            onChange={(e) =>
              updateSettings({ ...settings, weekStart: Number(e.target.value) })
            }
            className="min-h-11 rounded-md border border-input bg-background px-2 text-sm"
            data-testid="select-week-start"
          >
            <option value={1}>Monday</option>
            <option value={0}>Sunday</option>
            <option value={6}>Saturday</option>
          </select>
        </label>
        <label className="flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={settings.dailyGoal !== null}
            onChange={(e) =>
              updateSettings({
                ...settings,
                dailyGoal: e.target.checked ? 3 : null,
              })
            }
            className="h-5 w-5"
          />
          Daily goal
          {settings.dailyGoal !== null && (
            <Input
              disabled={resetInProgress}
              type="number"
              min={1}
              max={20}
              value={settings.dailyGoal}
              onChange={(e) =>
                updateSettings({
                  ...settings,
                  dailyGoal: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                })
              }
              className="w-20"
              aria-label="Habits per day goal"
            />
          )}
        </label>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadExport(store, "json")}>
            Export data (JSON)
          </Button>
          <Button variant="outline" onClick={() => downloadExport(store, "csv")}>
            Export check-ins (CSV)
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Archived habits:{" "}
          {store.habits.filter((h) => habitState(h) === "archived").length} —
          restore them from the Habits page.
        </p>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { store, clearDeviceCache, resetAccountHistory, resetInProgress } = useHabits();
  const { account } = useAuth();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingClearCache, setConfirmingClearCache] = useState(false);

  const today = dateKey(0);
  const todayStats = dayStats(store.habits, store.days, today);
  const summary = weeklySummary(store);
  const weak = weakestHabit(store);
  const stats = [
    {
      label: "Done today",
      value:
        todayStats.scheduled === 0
          ? "Rest day"
          : `${todayStats.done}/${todayStats.scheduled}`,
      icon: CheckSquare,
    },
    { label: "Activity streak", value: `${activityStreak(store)} days`, icon: Flame },
    {
      label: "Full-completion streak",
      value: `${fullCompletionStreak(store)} days`,
      icon: Trophy,
    },
    { label: "Total check-ins", value: String(totalCheckIns(store.days)), icon: Target },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <p className="mt-1 text-muted-foreground">
        {summary.percent === null
          ? "No scheduled habits yet this week"
          : `${summary.percent}% of scheduled habits this week`}
        {summary.delta !== null &&
          ` (${summary.delta >= 0 ? "+" : ""}${summary.delta} vs last week)`}{" "}
        {goalPercent(store.habits, store.days, addDays(today, -29), today, store.settings.weekStart) !== null &&
          ` · ${goalPercent(store.habits, store.days, addDays(today, -29), today, store.settings.weekStart)}% over the last 30 days`} · best streak {bestActivityStreak(store)} days.
      </p>

      {store.pendingGuestImport && (
        <Card className="mt-6" role="dialog" aria-label="Bring your habits with you?">
          <CardHeader>
            <CardTitle as="h2" className="text-base">Bring your habits with you?</CardTitle>
            <CardDescription>
              This device has guest habit history. Import it into this
              account so it syncs everywhere, or keep it separate — it
              stays as guest history on this device only. Nothing is
              imported without your choice.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button
              onClick={async () => {
                await importGuestData();
                toast("Guest history imported", "Your guest habits now sync with this account.");
              }}
            >
              Import into my account
            </Button>
            <Button variant="outline" onClick={dismissGuestImport}>
              Keep separate
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-2">
                <stat.icon className="h-4 w-4 text-primary" />
                {stat.label}
              </CardDescription>
              <CardTitle className="text-3xl">{stat.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">This week</CardTitle>
          <CardDescription>
            {summary.checkIns} check-ins
            {summary.bestDay
              ? ` · best day ${formatKey(summary.bestDay)}`
              : ""}
            . Insights are free forever and computed from your own
            check-offs.
          </CardDescription>
        </CardHeader>
        {weak && weak.percent < 50 && (
          <CardContent>
            <p className="text-sm text-muted-foreground">
              “{weak.habit.name}” is at {weak.percent}% over the last 30
              scheduled days. Small steps count — browse the{" "}
              <Link href="/articles" className="underline">
                wellness library
              </Link>{" "}
              for ideas.
            </p>
          </CardContent>
        )}
      </Card>

      <ArticleOfTheDayCard />

      <SettingsCard />

      <ConnectedAccountsCard />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Your data</CardTitle>
          <CardDescription>
            {account
              ? `Signed in as ${account.email} — your check-offs sync to your account and are also kept on this device. Clearing this device's cache removes only the local copy. Resetting account history deletes your habit data on every device.`
              : "You're in guest mode: everything is stored only in this browser on this device. Create an account to sync across devices — clearing browser site data will delete guest history."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SyncStatus />
          {account && confirmingClearCache ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">
                Remove this device's local copy? Your account data stays
                safe and downloads again.
              </span>
              <Button
                onClick={() => {
                  const error = clearDeviceCache();
                  setConfirmingClearCache(false);
                  toast(
                    error ? "Cache not cleared" : "Device cache cleared",
                    error ??
                      "Only this device's copy was removed. Your account history is unchanged.",
                  );
                }}
              >
                Yes, clear this device
              </Button>
              <Button variant="outline" onClick={() => setConfirmingClearCache(false)}>
                Keep it
              </Button>
            </div>
          ) : confirmingReset ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">
                {account
                  ? "Reset account history on every device? All habits and check-ins in your account will be deleted. This cannot be undone. Being online is best — offline, the reset waits safely and changes pause until it finishes."
                  : "Delete all guest habit history on this device?"}
              </span>
              <Button
                variant="destructive"
                onClick={() => {
                  const result = resetAccountHistory();
                  setConfirmingReset(false);
                  toast(
                    result === "already-pending"
                      ? "Reset already in progress"
                      : result === "queued-offline"
                        ? "Reset queued"
                        : "History cleared",
                    result === "already-pending"
                      ? "Your account history is already being reset; changes are paused until it finishes."
                      : result === "queued-offline"
                        ? "You're offline, so the reset will run when you reconnect. Nothing was deleted yet, and changes are paused until it finishes."
                        : account
                          ? "Your account history is being reset everywhere; changes are paused until it finishes — watch the sync status."
                          : "Your guest habit history on this device was deleted.",
                  );
                }}
              >
                Yes, delete it
              </Button>
              <Button variant="outline" onClick={() => setConfirmingReset(false)}>
                Keep my history
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              {account && (
                <Button variant="outline" onClick={() => setConfirmingClearCache(true)}>
                  Clear this device's cache
                </Button>
              )}
              <Button
                variant="outline"
                disabled={resetInProgress}
                onClick={() => setConfirmingReset(true)}
              >
                {resetInProgress
                  ? "Reset in progress…"
                  : account
                    ? "Reset account history"
                    : "Delete guest history"}
              </Button>
            </div>
          )}
          {account && (
            <div className="rounded-md border p-3 text-sm leading-relaxed">
              <p className="font-medium">Delete your account</p>
              <p className="text-muted-foreground">
                Account deletion is handled by an administrator so your
                sign-in identity and all habit data are erased together.
                Export anything you want to keep first, then contact the
                privacy contact in the{" "}
                <Link href="/privacy" className="underline">
                  privacy policy
                </Link>{" "}
                from your account email. Resetting history above is not
                account deletion — it keeps your account. Parents or
                guardians can use the same contact about a child's data.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
