import {
  Activity, AlarmClock, Apple, Backpack, Bath, Bed, Bike, BookOpen, Brain,
  Briefcase, CalendarCheck, Carrot, Code, Coffee, Droplets, Dumbbell, Egg,
  Fish, Flower2, Footprints, GlassWater, GraduationCap, Guitar, HandHeart,
  Heart, HeartPulse, Languages, Leaf, MessageCircle, Milk, Moon, Mountain,
  Music, NotebookPen, Palette, Pencil, PersonStanding, Pill, Salad,
  ShowerHead, Sparkles, Sprout, Star, Stethoscope, Sun, Target, Timer,
  TreePine, Users, Utensils, Waves, Wind, type LucideIcon,
} from "lucide-react";
import type { HabitColor } from "./habits";

/** 52 curated icons (D2), grouped for the picker. Keys mirror the DB check. */
export const ICON_GROUPS: Array<{ group: string; icons: string[] }> = [
  { group: "Body", icons: ["footprints", "dumbbell", "bike", "person-standing", "heart-pulse", "activity", "timer", "target"] },
  { group: "Food", icons: ["salad", "apple", "carrot", "utensils", "coffee", "egg", "fish", "milk"] },
  { group: "Hydration & outdoors", icons: ["droplets", "glass-water", "sun", "leaf", "tree-pine", "wind", "waves", "mountain", "sprout", "flower-2"] },
  { group: "Rest", icons: ["moon", "bed", "alarm-clock", "bath", "shower-head"] },
  { group: "Mind", icons: ["book-open", "pencil", "notebook-pen", "brain", "music", "palette", "graduation-cap", "code", "languages", "guitar"] },
  { group: "Heart & social", icons: ["heart", "hand-heart", "users", "message-circle"] },
  { group: "General", icons: ["sparkles", "star", "calendar-check", "backpack", "briefcase", "pill", "stethoscope"] },
];

export const HABIT_ICON_KEYS: string[] = ICON_GROUPS.flatMap((g) => g.icons);

const ICONS: Record<string, LucideIcon> = {
  footprints: Footprints, dumbbell: Dumbbell, bike: Bike,
  "person-standing": PersonStanding, "heart-pulse": HeartPulse,
  activity: Activity, timer: Timer, target: Target,
  salad: Salad, apple: Apple, carrot: Carrot, utensils: Utensils,
  coffee: Coffee, egg: Egg, fish: Fish, milk: Milk,
  droplets: Droplets, "glass-water": GlassWater, sun: Sun, leaf: Leaf,
  "tree-pine": TreePine, wind: Wind, waves: Waves, mountain: Mountain,
  sprout: Sprout, "flower-2": Flower2,
  moon: Moon, bed: Bed, "alarm-clock": AlarmClock, bath: Bath,
  "shower-head": ShowerHead,
  "book-open": BookOpen, pencil: Pencil, "notebook-pen": NotebookPen,
  brain: Brain, music: Music, palette: Palette,
  "graduation-cap": GraduationCap, code: Code, languages: Languages,
  guitar: Guitar,
  heart: Heart, "hand-heart": HandHeart, users: Users,
  "message-circle": MessageCircle,
  sparkles: Sparkles, star: Star, "calendar-check": CalendarCheck,
  backpack: Backpack, briefcase: Briefcase, pill: Pill,
  stethoscope: Stethoscope,
};

export function habitIcon(key: string): LucideIcon {
  return ICONS[key] ?? Sparkles;
}

export function iconLabel(key: string): string {
  return key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Color is never the sole signal — icon + name always accompany it. */
export const COLOR_CLASSES: Record<HabitColor, string> = {
  teal: "text-teal-600 dark:text-teal-400",
  blue: "text-blue-600 dark:text-blue-400",
  violet: "text-violet-600 dark:text-violet-400",
  amber: "text-amber-600 dark:text-amber-400",
  rose: "text-rose-600 dark:text-rose-400",
  green: "text-green-600 dark:text-green-400",
  slate: "text-slate-600 dark:text-slate-400",
};
export const COLOR_SWATCH: Record<HabitColor, string> = {
  teal: "bg-teal-500", blue: "bg-blue-500", violet: "bg-violet-500",
  amber: "bg-amber-500", rose: "bg-rose-500", green: "bg-green-500",
  slate: "bg-slate-500",
};
