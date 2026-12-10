import { Flame } from "lucide-react";
import { HabitList } from "@/components/habit-list";
import { useHabits } from "@/hooks/use-habits";
import {
  HABITS,
  currentStreak,
  dateKey,
  dayCount,
  encouragement,
} from "@/lib/habits";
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
  const done = dayCount(store, dateKey(0));
  const streak = currentStreak(store);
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
          <CardTitle className="flex items-center justify-between text-base">
            <span>
              {done} of {HABITS.length} habits done today
            </span>
            <span className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
              <Flame className="h-4 w-4 text-primary" />
              {streak}-day streak
            </span>
          </CardTitle>
          <CardDescription>{encouragement(done)}</CardDescription>
        </CardHeader>
        <CardContent>
          <Progress value={(done / HABITS.length) * 100} />
        </CardContent>
      </Card>

      <div className="mt-6">
        <HabitList />
      </div>
    </div>
  );
}
