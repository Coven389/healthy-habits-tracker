import { useMemo, useState } from "react";
import { Check, ChevronDown, Flame, Pencil, Plus, Search } from "lucide-react";
import { useHabits } from "@/hooks/use-habits";
import {
  habitState,
  type HabitDef,
} from "@/lib/habits";
import { habitStreak, habitWeeklyProgress, isScheduledOn } from "@/lib/habit-math";
import { dateKey } from "@/lib/dates";
import { COLOR_CLASSES, habitIcon } from "@/lib/habit-icons";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HabitEditor } from "@/components/habit-editor";
import { cn } from "@/lib/utils";

function HabitRow({
  habit,
  showTimes,
  scheduledToday,
  onEdit,
}: {
  habit: HabitDef;
  showTimes: boolean;
  scheduledToday: boolean;
  onEdit: (habit: HabitDef) => void;
}) {
  const { store, toggleHabit, resetInProgress } = useHabits();
  const today = dateKey(0);
  const done = Boolean(store.days[today]?.[habit.id]);
  const Icon = habitIcon(habit.icon);
  const streak = habitStreak(habit, store.days, store.settings.weekStart);
  const weekly = habitWeeklyProgress(habit, store.days, store.settings.weekStart);
  const state = habitState(habit);

  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-2xl border bg-[#FFFDF5] p-4 transition-colors sm:p-5",
        done && scheduledToday &&
          "border-[#E5BA55] bg-[#E5BA55]/20 shadow-[inset_4px_0_0_#E5BA55]",
      )}
    >
      <label
        htmlFor={`habit-${habit.id}`}
        className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-start justify-center pt-1.5"
        aria-label={`Mark ${habit.name} done today`}
      >
        <Checkbox
          id={`habit-${habit.id}`}
          checked={done}
          disabled={!scheduledToday || resetInProgress}
          onCheckedChange={() => toggleHabit(habit.id)}
          className="h-7 w-7 shrink-0 rounded-lg border-2"
          data-testid={`checkbox-${habit.sourceKey ?? habit.id}`}
          aria-label={`Mark ${habit.name} done today`}
        />
      </label>
      <label
        htmlFor={`habit-${habit.id}`}
        className={cn(
          "min-h-11 flex-1 py-0.5",
          scheduledToday && "cursor-pointer",
        )}
      >
        <span className="flex flex-wrap items-center gap-2">
          <Icon className={cn("h-5 w-5", COLOR_CLASSES[habit.color])} aria-hidden />
          <span
            className={cn(
              "text-base font-semibold",
              done && scheduledToday && "text-muted-foreground line-through",
            )}
          >
            {habit.name}
          </span>
          <Badge variant="secondary">{habit.category}</Badge>
          {done && scheduledToday && (
            <Badge className="bg-[#E5BA55] font-bold text-[#244C36] hover:bg-[#E5BA55]">
              <Check className="mr-1 h-3 w-3" aria-hidden /> Done
            </Badge>
          )}
          {state !== "active" && <Badge variant="outline">{state}</Badge>}
          {showTimes && habit.timeOfDay ? (
            <span className="text-sm text-muted-foreground">{habit.timeOfDay}</span>
          ) : null}
        </span>
        {habit.description && (
          <span className="mt-1 block text-sm text-muted-foreground">
            {habit.description}
          </span>
        )}
        <span className="mt-1.5 flex flex-wrap gap-3 text-sm text-muted-foreground">
          <span>
            {weekly.target === null
              ? `This week: ${weekly.done} done`
              : `This week: ${weekly.done}/${weekly.target}`}
          </span>
          {streak.count > 0 && (
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3 w-3 text-primary" aria-hidden />
              {streak.count}-{streak.unit === "weeks" ? "week" : "day"} streak
            </span>
          )}
        </span>
      </label>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 min-w-11"
        disabled={resetInProgress}
        onClick={() => onEdit(habit)}
        aria-label={`Edit ${habit.name}`}
        data-testid={`button-edit-${habit.sourceKey ?? habit.id}`}
      >
        <Pencil className="h-4 w-4" />
      </Button>
    </li>
  );
}

export function HabitList({ showTimes = false }: { showTimes?: boolean }) {
  const { store, resolveDecision } = useHabits();
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<HabitDef | null>(null);
  const today = dateKey(0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const habits = [...store.habits].sort((a, b) => a.sortOrder - b.sortOrder);
    return q
      ? habits.filter(
          (h) =>
            h.name.toLowerCase().includes(q) ||
            h.category.toLowerCase().includes(q),
        )
      : habits;
  }, [store.habits, search]);

  const scheduled = filtered.filter(
    (h) => habitState(h) === "active" && isScheduledOn(h, today),
  );
  const notToday = filtered.filter(
    (h) => habitState(h) === "active" && !isScheduledOn(h, today),
  );
  const paused = filtered.filter((h) => habitState(h) === "paused");
  const archived = filtered.filter((h) => habitState(h) === "archived");

  const openEditor = (habit: HabitDef | null) => {
    setEditing(habit);
    setEditorOpen(true);
  };

  const rows = (habits: HabitDef[], scheduledToday: boolean) => (
    <ul className="flex flex-col gap-3">
      {habits.map((habit) => (
        <HabitRow
          key={habit.id}
          habit={habit}
          showTimes={showTimes}
          scheduledToday={scheduledToday}
          onEdit={openEditor}
        />
      ))}
    </ul>
  );

  const section = (
    title: string,
    habits: HabitDef[],
    scheduledToday: boolean,
  ) =>
    habits.length > 0 ? (
      <section className="mt-6" aria-label={title}>
        <h3 className="mb-3 font-heading text-base font-bold">{title}</h3>
        {rows(habits, scheduledToday)}
      </section>
    ) : null;

  const collapsible = (title: string, habits: HabitDef[]) =>
    habits.length > 0 ? (
      <details className="group mt-6 rounded-2xl border bg-[#FAF7ED] px-4 py-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-heading text-base font-bold [&::-webkit-details-marker]:hidden">
          <span>
            {title}{" "}
            <span className="text-sm font-semibold text-muted-foreground">
              ({habits.length})
            </span>
          </span>
          <ChevronDown
            className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="pb-3 pt-1">{rows(habits, false)}</div>
      </details>
    ) : null;

  return (
    <div>
      {store.pendingMergeDecisions.map((decision) => (
        <div
          key={decision.localHabitId}
          className="mb-4 rounded-2xl border bg-[#FFFDF5] p-4 text-sm"
          role="status"
        >
          <p>
            You have a habit called “{decision.name}” on this device and one
            in your account. Are they the same habit?
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              onClick={() => void resolveDecision(decision.localHabitId, true)}
            >
              Yes, merge them
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void resolveDecision(decision.localHabitId, false)}
            >
              Keep both separate
            </Button>
          </div>
        </div>
      ))}
      {store.overflowHabits.length > 0 && (
        <p className="mb-4 rounded-2xl border bg-[#FFFDF5] p-4 text-sm" role="status">
          {store.overflowHabits.length} habit
          {store.overflowHabits.length === 1 ? "" : "s"} couldn't sync yet
          because your account already has 20 active habits. They're saved on
          this device — pause or archive one, then sign in again to retry.
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search habits…"
            className="min-h-11 rounded-xl bg-[#FFFDF5] pl-8"
            aria-label="Search habits"
          />
        </div>
        <Button
          onClick={() => openEditor(null)}
          data-testid="button-add-habit"
          className="min-h-11 rounded-xl px-5 font-heading text-base font-bold"
        >
          <Plus className="mr-1 h-5 w-5" aria-hidden /> Add a habit
        </Button>
      </div>

      {scheduled.length === 0 && !search && (
        <p className="mt-6 rounded-2xl border bg-[#FFFDF5] p-4 text-sm text-muted-foreground">
          Rest day — nothing scheduled today. Enjoy it, or add a habit above.
        </p>
      )}
      {section("Scheduled today", scheduled, true)}
      {collapsible("Not today", notToday)}
      {collapsible("Paused", paused)}
      {collapsible("Archived", archived)}
      {filtered.length === 0 && search && (
        <p className="mt-6 text-sm text-muted-foreground">
          No habits match “{search}”.
        </p>
      )}

      <HabitEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        habit={editing}
      />
    </div>
  );
}
