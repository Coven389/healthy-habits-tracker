import { useEffect, useState } from "react";
import { Archive, Pause, Play, RotateCcw, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHabits } from "@/hooks/use-habits";
import {
  HABIT_CATEGORIES,
  HABIT_COLORS,
  applyScheduleChange,
  currentPeriod,
  habitState,
  makeHabit,
  validateHabitInput,
  type HabitCategory,
  type HabitColor,
  type HabitDef,
} from "@/lib/habits";
import { COLOR_SWATCH, ICON_GROUPS, habitIcon, iconLabel } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface HabitEditorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing habit to edit, or null to create (prefill via `prefill`). */
  habit: HabitDef | null;
  prefill?: Partial<HabitDef>;
}

/** Create/edit habit dialog (Phase 1): name, icon, color, schedule, target. */
export function HabitEditor({ open, onOpenChange, habit, prefill }: HabitEditorProps) {
  const { store, addHabit, updateHabit, setHabitState, deleteHabit } = useHabits();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("sparkles");
  const [iconSearch, setIconSearch] = useState("");
  const [color, setColor] = useState<HabitColor>("teal");
  const [category, setCategory] = useState<HabitCategory>("Custom");
  const [scheduleDays, setScheduleDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [target, setTarget] = useState(7);
  const [timeOfDay, setTimeOfDay] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    const base = habit ?? prefill;
    const period = habit ? currentPeriod(habit) : null;
    setName(base?.name ?? "");
    setDescription(base?.description ?? "");
    setIcon(base?.icon ?? "sparkles");
    setColor(base?.color ?? "teal");
    setCategory(base?.category ?? "Custom");
    setScheduleDays(period?.scheduleDays ?? [0, 1, 2, 3, 4, 5, 6]);
    setTarget(period?.targetPerWeek ?? 7);
    setTimeOfDay(base?.timeOfDay ?? "");
    setError(null);
    setConfirmingDelete(false);
    setIconSearch("");
  }, [open, habit, prefill]);

  const visibleIconKeys = ICON_GROUPS.flatMap((group) =>
    group.icons.filter((k) =>
      k.includes(iconSearch.trim().toLowerCase().replace(/\s+/g, "-")),
    ),
  );
  const iconTabStop = visibleIconKeys.includes(icon) ? icon : visibleIconKeys[0];
  const weekStart = store.settings.weekStart;
  const orderedDays = Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7);
  const state = habit ? habitState(habit) : "active";

  // Roving tabindex for radio groups: one Tab stop, arrows/Home/End move
  // focus and selection together (WAI-ARIA radio group pattern).
  const handleRadioKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    group: string,
  ) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const buttons = Array.from(
      event.currentTarget
        .closest("[data-radio-root]")
        ?.querySelectorAll<HTMLButtonElement>(`[data-radio-group="${group}"]`) ?? [],
    );
    if (buttons.length === 0) return;
    event.preventDefault();
    const current = buttons.indexOf(event.currentTarget);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : event.key === "ArrowRight" || event.key === "ArrowDown"
            ? (current + 1) % buttons.length
            : (current - 1 + buttons.length) % buttons.length;
    buttons[nextIndex].focus();
    buttons[nextIndex].click();
  };

  const toggleDay = (day: number) => {
    setScheduleDays((prev) => {
      const next = prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort();
      setTarget((t) => Math.min(t, Math.max(1, next.length)));
      return next;
    });
  };

  const save = () => {
    const validation = validateHabitInput({
      name,
      description,
      scheduleDays,
      targetPerWeek: target,
    });
    if (validation) {
      setError(validation);
      return;
    }
    if (habit) {
      let next: HabitDef = {
        ...habit,
        name: name.trim(),
        description,
        icon,
        color,
        category,
        timeOfDay: timeOfDay || null,
      };
      const period = currentPeriod(habit);
      if (
        period.scheduleDays.join() !== [...scheduleDays].sort().join() ||
        period.targetPerWeek !== target
      ) {
        // Effective today; past history is never rewritten (CB-01).
        next = applyScheduleChange(next, { scheduleDays, targetPerWeek: target });
      }
      const err = updateHabit(next);
      if (err) {
        setError(err);
        return;
      }
      toast("Habit saved", `"${next.name}" was updated.`);
    } else {
      const created = makeHabit({
        name: name.trim(),
        description,
        icon,
        color,
        category,
        source: prefill?.source ?? "custom",
        sourceKey: prefill?.sourceKey ?? null,
        timeOfDay: timeOfDay || null,
      });
      const withSchedule = applyScheduleChange(created, {
        scheduleDays,
        targetPerWeek: target,
      });
      const err = addHabit(withSchedule);
      if (err) {
        setError(err);
        return;
      }
      toast("Habit added", `"${created.name}" is in your list.`);
    }
    onOpenChange(false);
  };

  const changeState = (next: "active" | "paused" | "archived") => {
    if (!habit) return;
    const err = setHabitState(habit.id, next);
    if (err) {
      setError(err);
      return;
    }
    toast(
      next === "active" ? "Habit resumed" : next === "paused" ? "Habit paused" : "Habit archived",
      next === "active"
        ? `"${habit.name}" is back in your daily list.`
        : `"${habit.name}" history is kept; restore it any time.`,
    );
    onOpenChange(false);
  };

  const remove = () => {
    if (!habit) return;
    const err = deleteHabit(habit.id);
    if (err) {
      setError(err);
      return;
    }
    toast("Habit deleted", `"${habit.name}" and its history were deleted.`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{habit ? "Edit habit" : "Add a habit"}</DialogTitle>
          <DialogDescription>
            Schedule changes apply from today — your past streaks and history
            never change. Please don't put private medical details or other
            sensitive information in habit names or descriptions.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Name
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="e.g. Read for 10 minutes"
              data-testid="input-habit-name"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Description (optional)
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="A short reminder of what counts"
            />
          </label>

          <fieldset>
            <legend className="text-sm font-medium">Icon</legend>
            <Input
              value={iconSearch}
              onChange={(e) => setIconSearch(e.target.value)}
              placeholder="Search icons…"
              className="mt-1"
              aria-label="Search icons"
            />
            <div data-radio-root className="mt-2 flex max-h-40 flex-col gap-2 overflow-y-auto pr-1" role="radiogroup" aria-label="Habit icon">
              {ICON_GROUPS.map((group) => {
                const icons = group.icons.filter((k) =>
                  k.includes(iconSearch.trim().toLowerCase().replace(/\s+/g, "-")),
                );
                if (icons.length === 0) return null;
                return (
                  <div key={group.group}>
                    <p className="text-xs font-medium text-muted-foreground">{group.group}</p>
                    <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`${group.group} icons`}>
                      {icons.map((key) => {
                        const Icon = habitIcon(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            role="radio"
                            data-radio-group="icon"
                            tabIndex={key === iconTabStop ? 0 : -1}
                            onKeyDown={(e) => handleRadioKeyDown(e, "icon")}
                            aria-checked={icon === key}
                            aria-label={iconLabel(key)}
                            title={iconLabel(key)}
                            onClick={() => setIcon(key)}
                            className={cn(
                              "flex h-11 w-11 items-center justify-center rounded-md border",
                              icon === key
                                ? "border-primary bg-primary/10"
                                : "border-border hover:bg-muted",
                            )}
                          >
                            <Icon className="h-5 w-5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium">Color</legend>
            <div data-radio-root className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Habit color">
              {HABIT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  data-radio-group="color"
                  tabIndex={color === c ? 0 : -1}
                  onKeyDown={(e) => handleRadioKeyDown(e, "color")}
                  aria-checked={color === c}
                  aria-label={c}
                  title={c}
                  onClick={() => setColor(c)}
                  className={cn(
                    "h-11 w-11 rounded-full border-2",
                    COLOR_SWATCH[c],
                    color === c ? "border-foreground" : "border-transparent",
                  )}
                />
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as HabitCategory)}
                className="min-h-11 rounded-md border border-input bg-background px-2 text-sm"
              >
                {HABIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Suggested time (optional)
              <Input
                type="time"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
              />
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-medium">Scheduled days</legend>
            <div className="mt-1 flex flex-wrap gap-1">
              {orderedDays.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={scheduleDays.includes(day)}
                  onClick={() => toggleDay(day)}
                  className={cn(
                    "h-11 min-w-11 rounded-md border px-2 text-sm font-medium",
                    scheduleDays.includes(day)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border hover:bg-muted",
                  )}
                >
                  {DAY_LABELS[day]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Rest days never break your streak.
            </p>
          </fieldset>

          <label className="flex items-center gap-3 text-sm font-medium">
            Weekly target
            <Input
              type="number"
              min={1}
              max={Math.max(1, scheduleDays.length)}
              value={target}
              onChange={(e) =>
                setTarget(
                  Math.min(
                    Math.max(1, Number(e.target.value) || 1),
                    Math.max(1, scheduleDays.length),
                  ),
                )
              }
              className="w-20"
              data-testid="input-habit-target"
            />
            <span className="font-normal text-muted-foreground">
              of {scheduleDays.length} scheduled days
              {target < scheduleDays.length
                ? " — flexible target, streak counts weeks"
                : ""}
            </span>
          </label>

          {error && (
            <p className="text-sm text-destructive" role="alert">{error}</p>
          )}

          {habit && (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {state === "active" && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => changeState("paused")}>
                    <Pause className="mr-1 h-4 w-4" /> Pause
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => changeState("archived")}>
                    <Archive className="mr-1 h-4 w-4" /> Archive
                  </Button>
                </>
              )}
              {state === "paused" && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => changeState("active")}>
                    <Play className="mr-1 h-4 w-4" /> Resume
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => changeState("archived")}>
                    <Archive className="mr-1 h-4 w-4" /> Archive
                  </Button>
                </>
              )}
              {state === "archived" && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => changeState("active")}>
                    <RotateCcw className="mr-1 h-4 w-4" /> Restore
                  </Button>
                  {confirmingDelete ? (
                    <>
                      <span className="text-sm">
                        Permanently delete “{habit.name}” and its history?
                      </span>
                      <Button type="button" variant="destructive" size="sm" onClick={remove}>
                        Yes, delete
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => setConfirmingDelete(false)}>
                        Keep it
                      </Button>
                    </>
                  ) : (
                    <Button type="button" variant="outline" size="sm" onClick={() => setConfirmingDelete(true)}>
                      <Trash2 className="mr-1 h-4 w-4" /> Delete permanently
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={save} data-testid="button-save-habit">
            {habit ? "Save changes" : "Add habit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
