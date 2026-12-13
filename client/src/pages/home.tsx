import { Flame, Sparkles, Target } from "lucide-react";
import { HabitList } from "@/components/habit-list";
import { useHabits } from "@/hooks/use-habits";
import { encouragement } from "@/lib/habits";
import {
  activityStreak,
  dayStats,
  effectiveDailyGoal,
  fullCompletionStreak,
} from "@/lib/habit-math";
import { dateKey } from "@/lib/dates";
import { Progress } from "@/components/ui/progress";

/** Simple inline sprout — no image generation, no external asset. */
function Sprout() {
  return (
    <svg
      viewBox="0 0 96 96"
      className="h-20 w-20 shrink-0 sm:h-24 sm:w-24"
      role="img"
      aria-label="A small green sprout growing"
    >
      <circle cx="74" cy="20" r="11" fill="#E5BA55" />
      <path
        d="M48 84c0-18 0-30 0-42"
        stroke="#608D58"
        strokeWidth="5"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M48 48C48 34 38 26 24 26c0 14 10 22 24 22Z"
        fill="#608D58"
      />
      <path
        d="M48 42c0-14 10-22 24-22 0 14-10 22-24 22Z"
        fill="#7FA874"
      />
      <path
        d="M28 84h40"
        stroke="#244C36"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function Home() {
  const { store } = useHabits();
  const today = dateKey(0);
  const stats = dayStats(store.habits, store.days, today);
  const streak = activityStreak(store);
  const fullStreak = fullCompletionStreak(store);
  const goal = effectiveDailyGoal(store);
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const flexibleOnly = stats.scheduled === 0 && stats.flexibleScheduled > 0;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {todayLabel}
        </p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
          {store.profile
            ? `Hello, ${store.profile.firstName}!`
            : "Hello! Ready for today?"}
        </h1>
      </header>

      <section
        aria-labelledby="welcome-heading"
        className="mt-6 flex items-center gap-4 rounded-3xl border border-[#cfe0c4] bg-[#E5EDDF] p-5 text-[#244C36] sm:gap-6 sm:p-7"
      >
        <div className="min-w-0">
          <h2
            id="welcome-heading"
            className="text-2xl font-extrabold leading-tight sm:text-3xl"
          >
            Small steps, stronger habits.
          </h2>
          <p className="mt-2 text-base leading-relaxed">
            You don&rsquo;t have to do everything. Just start with one small
            thing.
          </p>
        </div>
        <Sprout />
      </section>

      <section
        aria-labelledby="today-heading"
        className="mt-6 rounded-3xl border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="today-heading" className="text-xl font-extrabold">
            Today&rsquo;s habits
          </h2>
          <p className="text-sm font-medium text-muted-foreground">
            {stats.scheduled === 0
              ? flexibleOnly
                ? "Flexible day — no fixed habits due"
                : "Rest day — nothing scheduled"
              : `${stats.done} of ${stats.scheduled} done`}
          </p>
        </div>

        <div className="mt-4">
          <Progress
            value={stats.percent ?? 0}
            aria-label={
              stats.percent === null
                ? "No fixed habits scheduled today"
                : `Today's completion: ${stats.done} of ${stats.scheduled} habits done`
            }
            className="h-3 bg-[#E5EDDF] [&>div]:bg-[#E5BA55]"
          />
          <p className="mt-3 text-sm leading-relaxed" role="status">
            {flexibleOnly
              ? stats.flexibleDone > 0
                ? `Nice — ${stats.flexibleDone} flexible habit${stats.flexibleDone === 1 ? "" : "s"} done today. Every small step counts.`
                : "Pick any flexible habit below whenever you're ready. No pressure."
              : encouragement(stats.done, stats.scheduled)}
          </p>
          {goal !== null && (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <Target className="h-4 w-4" aria-hidden />
              Daily goal: {Math.min(stats.done, goal)}/{goal}
              {stats.done >= goal ? " — goal reached, well done!" : ""}
            </p>
          )}
        </div>

        <div className="mt-6">
          <HabitList />
        </div>
          {(streak > 0 || fullStreak > 0) && (
            <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {streak > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Flame className="h-4 w-4 text-[#608D58]" aria-hidden />
                  {streak}-day activity streak
                </span>
              )}
              {fullStreak > 0 && <span>{fullStreak} full days</span>}
            </p>
          )}

      </section>

      <section
        aria-labelledby="coach-heading"
        className="mt-6 rounded-3xl border border-dashed border-[#b9cdb0] bg-[#FAF7ED] p-5 text-[#244C36] sm:p-6"
      >
        <h2
          id="coach-heading"
          className="flex items-center gap-2 text-lg font-extrabold"
        >
          <Sparkles className="h-5 w-5 text-[#608D58]" aria-hidden />
          AI Coach
          <span className="rounded-full bg-[#E5BA55] px-2.5 py-0.5 text-xs font-bold text-[#244C36]">
            Coming soon
          </span>
        </h2>
        <p className="mt-2 text-sm leading-relaxed">
          A friendly coach to help you choose one small next step is on the
          way. Your habit tracking stays free, with or without it.
        </p>
      </section>
    </div>
  );
}
