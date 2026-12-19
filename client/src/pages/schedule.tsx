import { useHabits } from "@/hooks/use-habits";
import { HabitList } from "@/components/habit-list";
import { habitState } from "@/lib/habits";
import { isScheduledOn } from "@/lib/habit-math";
import { addDays, dateKey, formatKey, weekStartOf } from "@/lib/dates";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Schedule() {
  const { store } = useHabits();
  const today = dateKey(0);
  const weekStart = weekStartOf(today, store.settings.weekStart);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const active = store.habits
    .filter((h) => habitState(h) === "active")
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>
      <p className="mt-1 text-muted-foreground">
        Your week at a glance. Rest days are part of the plan — they never
        break a streak.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle as="h2" className="text-base">This week</CardTitle>
          <CardDescription>
            Week starting {formatKey(weekStart)}. Filled dot = done, ring =
            scheduled, blank = rest day.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto" tabIndex={0} aria-label="Weekly schedule table, scrollable horizontally">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr>
                <th className="py-1 text-left font-medium">Habit</th>
                {weekDays.map((key) => (
                  <th
                    key={key}
                    className={cn(
                      "py-1 text-center font-medium",
                      key === today && "text-primary",
                    )}
                  >
                    {DAY_LABELS[new Date(`${key}T12:00:00Z`).getUTCDay()]}{key === today ? <span className="sr-only"> (today)</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.map((habit) => (
                <tr key={habit.id} className="border-t">
                  <td className="py-2 pr-2">{habit.name}</td>
                  {weekDays.map((key) => {
                    const scheduled = isScheduledOn(habit, key);
                    const done = Boolean(store.days[key]?.[habit.id]);
                    return (
                      <td key={key} className="py-2 text-center">
                        <span
                          role="img"
                          aria-label={`${habit.name} ${formatKey(key)}: ${
                            done ? "done" : scheduled ? "scheduled" : "rest day"
                          }`}
                          className={cn(
                            "inline-block h-3 w-3 rounded-full",
                            done
                              ? "bg-primary"
                              : scheduled
                                ? "border-2 border-primary/60"
                                : "bg-muted",
                          )}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {active.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No active habits yet — add one on the Habits page.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="mt-6">
        <HabitList showTimes />
      </div>
    </div>
  );
}
