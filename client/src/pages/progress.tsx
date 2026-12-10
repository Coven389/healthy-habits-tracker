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
import {
  HABITS,
  completionRate,
  currentStreak,
  dateKey,
  dayCount,
} from "@/lib/habits";
import { Progress } from "@/components/ui/progress";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function ProgressPage() {
  const { store } = useHabits();

  const lastSevenDays = Array.from({ length: 7 }, (_, i) => {
    const offset = i - 6;
    const key = dateKey(offset);
    return {
      day: new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "short",
      }),
      habits: dayCount(store, key),
    };
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Your progress</h1>
      <p className="mt-1 text-muted-foreground">
        {currentStreak(store)}-day streak · {completionRate(store, 7)}% of
        habits completed in the last 7 days.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Last 7 days</CardTitle>
          <CardDescription>
            Habits completed each day, out of {HABITS.length}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lastSevenDays}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} />
                <YAxis
                  domain={[0, HABITS.length]}
                  ticks={[0, 1, 2, 3, 4, 5, 6, 7]}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip />
                <Bar dataKey="habits" name="Habits done" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Habit by habit (30 days)</CardTitle>
          <CardDescription>
            How often each habit got done in the last 30 days.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {HABITS.map((habit) => {
            let done = 0;
            for (let i = 0; i < 30; i += 1) {
              if (store.days[dateKey(-i)]?.[habit.id]) done += 1;
            }
            return (
              <div key={habit.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium">{habit.title}</span>
                  <span className="text-muted-foreground">{done}/30 days</span>
                </div>
                <Progress value={(done / 30) * 100} />
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
