import {
  BookOpen,
  Droplets,
  Footprints,
  Heart,
  Moon,
  Salad,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { HABITS, dateKey } from "@/lib/habits";
import { useHabits } from "@/hooks/use-habits";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const HABIT_ICONS: Record<string, LucideIcon> = {
  water: Droplets,
  move: Footprints,
  "healthy-meal": Salad,
  "fresh-air": Sun,
  learn: BookOpen,
  kindness: Heart,
  sleep: Moon,
};

export function HabitList({ showTimes = false }: { showTimes?: boolean }) {
  const { store, toggleHabit } = useHabits();
  const today = store.days[dateKey(0)] ?? {};

  return (
    <ul className="flex flex-col gap-3">
      {HABITS.map((habit) => {
        const Icon = HABIT_ICONS[habit.id] ?? Sun;
        const done = Boolean(today[habit.id]);
        return (
          <li
            key={habit.id}
            className={cn(
              "flex items-start gap-3 rounded-lg border bg-card p-4 transition-colors",
              done && "border-primary/40 bg-primary/5",
            )}
          >
            <Checkbox
              id={`habit-${habit.id}`}
              checked={done}
              onCheckedChange={() => toggleHabit(habit.id)}
              className="mt-1 h-5 w-5"
              data-testid={`checkbox-${habit.id}`}
            />
            <label htmlFor={`habit-${habit.id}`} className="flex-1 cursor-pointer">
              <span className="flex flex-wrap items-center gap-2">
                <Icon className="h-4 w-4 text-primary" />
                <span
                  className={cn(
                    "font-medium",
                    done && "text-muted-foreground line-through",
                  )}
                >
                  {habit.title}
                </span>
                <Badge variant="secondary">{habit.category}</Badge>
                {showTimes ? (
                  <span className="text-sm text-muted-foreground">
                    {habit.time}
                  </span>
                ) : null}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">
                {habit.description}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
