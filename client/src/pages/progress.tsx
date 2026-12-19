import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useHabits } from "@/hooks/use-habits";
import { isActive } from "@/lib/habits";
import { activityStreak, dayStats } from "@/lib/habit-math";
import {
  correlations,
  heatmap,
  perHabit30Day,
  weekdayPattern,
  weeklyTrend,
} from "@/lib/insights";
import { addDays, dateKey, formatKey } from "@/lib/dates";
import { Progress } from "@/components/ui/progress";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ARTICLES_DISCLAIMER } from "@/lib/articles";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function ProgressPage() {
  const { store } = useHabits();
  const today = dateKey(0);
  const trend = weeklyTrend(store, 8);
  const weekdays = weekdayPattern(store);
  const patterns = correlations(store);
  const grid = heatmap(store, 12);
  const lastSevenDays = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(today, i - 6);
    const stats = dayStats(store.habits, store.days, key);
    return {
      day: formatKey(key, { weekday: "short" }),
      percent: stats.percent ?? 0,
      scheduled: stats.scheduled,
    };
  });
  const maxScheduled = Math.max(1, ...lastSevenDays.map((d) => d.scheduled));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Your progress</h1>
      <p className="mt-1 text-muted-foreground">
        {activityStreak(store)}-day activity streak. Insights are free
        forever, computed on this device from your own check-offs.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Last 7 days</CardTitle>
          <CardDescription>
            Percentage of scheduled habits completed each day. Rest days
            count as neither success nor failure.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full" role="img" aria-label="Bar chart of daily completion percentage for the last 7 days">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lastSevenDays}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} tickLine={false} axisLine={false} unit="%" />
                <Tooltip />
                <Bar dataKey="percent" name="% of scheduled done" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="sr-only" aria-label="Daily completion values">
            {lastSevenDays.map((d) => <li key={d.day}>{d.day}: {d.percent}%</li>)}
          </ul>
          <p className="sr-only">Up to {maxScheduled} habits scheduled per day.</p>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Weekly trend (8 weeks)</CardTitle>
          <CardDescription>Completion of scheduled habits, week by week.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {trend.map((week) => (
            <div key={week.weekStart} className="flex items-center gap-3 text-sm">
              <span className="w-28 shrink-0 text-muted-foreground">
                {formatKey(week.weekStart, { month: "short", day: "numeric" })}
              </span>
              <Progress value={week.percent ?? 0} className="flex-1" aria-label={`Week of ${formatKey(week.weekStart)}: ${week.percent === null ? "no scheduled habits" : `${week.percent}% complete`}`} />
              <span className="w-12 text-right">
                {week.percent === null ? "—" : `${week.percent}%`}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Last 12 weeks</CardTitle>
          <CardDescription>
            Each square is a day; darker means more scheduled habits done.
            Hollow squares are rest days.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-1 overflow-x-auto pb-1" role="img" aria-label="12-week heatmap of daily completion. Darker squares mean more scheduled habits done; hollow squares are rest days." tabIndex={0}>
            {grid.map((week, w) => (
              <div key={w} className="flex flex-col gap-1">
                {week.map((cell) => (
                  <span
                    key={cell.key}
                    title={`${formatKey(cell.key)}: ${
                      cell.future
                        ? "upcoming"
                        : cell.percent === null
                          ? "rest day"
                          : `${cell.done}/${cell.scheduled} done (${cell.percent}%)`
                    }`}
                    className={cn(
                      "h-4 w-4 rounded-sm border",
                      cell.percent === null && "border-dashed bg-transparent",
                      cell.percent === 0 && "bg-muted",
                      cell.percent !== null && cell.percent > 0 && cell.percent < 50 && "bg-primary/30",
                      cell.percent !== null && cell.percent >= 50 && cell.percent < 100 && "bg-primary/60",
                      cell.percent === 100 && "bg-primary",
                      cell.key > today && "opacity-30",
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Habit by habit (30 days)</CardTitle>
          <CardDescription>
            Share of scheduled days completed. Editing a schedule never
            changes these past results.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {store.habits.filter(isActive).map((habit) => {
            const stats = perHabit30Day(habit, store.days);
            return (
              <div key={habit.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="min-w-0 break-words font-medium">{habit.name}</span>
                  <span className="text-muted-foreground">
                    {stats.scheduled === 0
                      ? "not scheduled"
                      : `${stats.done}/${stats.scheduled} scheduled days`}
                  </span>
                </div>
                <Progress value={stats.percent ?? 0} aria-label={`${habit.name}: ${stats.percent === null ? "not scheduled" : `${stats.percent}% of scheduled days complete`}`} />
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">Weekday pattern</CardTitle>
          <CardDescription>Average completion by weekday, last 8 weeks.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {weekdays.map((day) => (
            <div key={day.weekday} className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0">{DAY_LABELS[day.weekday]}</span>
              <Progress value={day.percent ?? 0} className="flex-1" aria-label={`${DAY_LABELS[day.weekday]}: ${day.percent === null ? "not enough data" : `${day.percent}% average completion`}`} />
              <span className="w-20 text-right text-muted-foreground">
                {day.percent === null ? "not enough data" : `${day.percent}%`}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      {patterns.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle as="h2" className="text-base">Patterns we noticed</CardTitle>
            <CardDescription>
              Observations from your check-offs only — patterns, not proof of
              cause.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {patterns.map((p) => (
              <p key={`${p.habitA.id}-${p.habitB.id}`}>
                On days you did “{p.habitA.name}”, you also did “
                {p.habitB.name}” {p.percentWhenADone}% of the time, compared
                with {p.percentWhenANotDone}% on other days (based on{" "}
                {p.sampleDays} days).
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      <p className="mt-6 text-xs text-muted-foreground">{ARTICLES_DISCLAIMER}</p>
    </div>
  );
}
