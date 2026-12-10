import { HabitList } from "@/components/habit-list";

export default function Schedule() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Today's schedule</h1>
      <p className="mt-1 text-muted-foreground">
        Suggested times for each habit — tick them off here or on the Habits
        page; both stay in sync. Adjust the times to fit your own day.
      </p>
      <div className="mt-6">
        <HabitList showTimes />
      </div>
    </div>
  );
}
