import { useState } from "react";
import { CheckSquare, Flame, Target, Trophy } from "lucide-react";
import { useHabits } from "@/hooks/use-habits";
import {
  bestStreak,
  completionRate,
  currentStreak,
  dateKey,
  dayCount,
  totalCheckIns,
  HABITS,
} from "@/lib/habits";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";

export default function Dashboard() {
  const { store, resetAllData } = useHabits();
  const [confirmingReset, setConfirmingReset] = useState(false);

  const stats = [
    {
      label: "Done today",
      value: `${dayCount(store, dateKey(0))}/${HABITS.length}`,
      icon: CheckSquare,
    },
    { label: "Current streak", value: `${currentStreak(store)} days`, icon: Flame },
    { label: "Best streak", value: `${bestStreak(store)} days`, icon: Trophy },
    { label: "Total check-ins", value: String(totalCheckIns(store)), icon: Target },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <p className="mt-1 text-muted-foreground">
        {completionRate(store, 7)}% completion this week ·{" "}
        {completionRate(store, 30)}% over the last 30 days.
      </p>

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
          <CardTitle className="text-base">Your data</CardTitle>
          <CardDescription>
            Everything is stored only in this browser on this device — there
            is no account and nothing is uploaded. Clearing browser site data
            will delete your history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {confirmingReset ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">
                Delete all habit history on this device?
              </span>
              <Button
                variant="destructive"
                onClick={() => {
                  resetAllData();
                  setConfirmingReset(false);
                  toast("History cleared", "Your habit history on this device was deleted.");
                }}
              >
                Yes, delete it
              </Button>
              <Button variant="outline" onClick={() => setConfirmingReset(false)}>
                Keep my history
              </Button>
            </div>
          ) : (
            <Button variant="outline" onClick={() => setConfirmingReset(true)}>
              Reset habit history
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
