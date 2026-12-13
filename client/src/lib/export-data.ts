import { currentPeriod, habitState, type Store } from "./habits";
import { todayKey } from "./dates";

/** Client-side data export (JSON + CSV) — trust/privacy + rollback path. */
export function exportJson(store: Store): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      settings: store.settings,
      habits: store.habits.map((h) => ({
        id: h.id,
        name: h.name,
        description: h.description,
        icon: h.icon,
        color: h.color,
        category: h.category,
        source: h.source,
        sourceKey: h.sourceKey,
        timeOfDay: h.timeOfDay,
        state: habitState(h),
        createdDate: h.createdDate,
        scheduleHistory: h.history,
      })),
      days: store.days,
    },
    null,
    2,
  );
}

export function exportCsv(store: Store): string {
  const nameById = new Map(store.habits.map((h) => [h.id, h.name]));
  const rows = ["date,habit,completed"];
  for (const date of Object.keys(store.days).sort()) {
    for (const [habitId, done] of Object.entries(store.days[date])) {
      // RC-14: neutralize spreadsheet formula injection from custom names.
      const raw = nameById.get(habitId) ?? habitId;
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      const name = safe.replace(/"/g, '""');
      rows.push(`${date},"${name}",${done ? "yes" : "no"}`);
    }
  }
  return rows.join("\n");
}

export function downloadExport(store: Store, format: "json" | "csv") {
  const content = format === "json" ? exportJson(store) : exportCsv(store);
  const blob = new Blob([content], {
    type: format === "json" ? "application/json" : "text/csv",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `healthy-habits-export-${todayKey()}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}

export { currentPeriod };
