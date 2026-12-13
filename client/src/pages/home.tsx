import { Flame, Target } from "lucide-react";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">
        {store.profile ? `Hello, ${store.profile.firstName}!` : "Hello!"}
      </h1>
      <p className="mt-1 text-muted-foreground">
        {todayLabel} — your daily wellness check.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span>
              {stats.scheduled === 0
                ? "Rest day"
                : `${stats.done} of ${stats.scheduled} scheduled habits done today`}
            </span>
            <span className="flex items-center gap-3 text-sm font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Flame className="h-4 w-4 text-primary" aria-hidden />
                {streak}-day streak
              </span>
              {fullStreak > 0 && <span>{fullStreak} full days</span>}
            </span>
          </CardTitle>
          <CardDescription>
            {encouragement(stats.done, stats.scheduled)}
            {goal !== null && (
              <span className="mt-1 flex items-center gap-1">
                <Target className="h-4 w-4" aria-hidden />
                Daily goal: {Math.min(stats.done, goal)}/{goal}
                {stats.done >= goal ? " — goal reached, well done!" : ""}
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Progress value={stats.percent ?? 0} aria-label="Today's completion" />
        </CardContent>
      </Card>

      <div className="mt-6">
        <HabitList />
      </div>
    </div>
  );
}
