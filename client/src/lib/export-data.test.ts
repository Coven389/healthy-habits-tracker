import { test } from "node:test";
import assert from "node:assert/strict";
import { exportCsv } from "./export-data";
import type { Store } from "./habits";

test("RC-14: CSV export neutralizes formula-leading habit names", () => {
  const store = {
    habits: [{ id: "h1", name: '=HYPERLINK("http://evil","x")' }],
    days: { "2026-12-13": { h1: true } },
  } as unknown as Store;
  const csv = exportCsv(store);
  assert.ok(csv.includes(`"'=HYPERLINK`), csv);
  assert.ok(!csv.includes(`"=HYPERLINK`), csv);
});

test("RI-10: CSV neutralizes whitespace/control-prefixed formulas, keeps normal names", () => {
  const names = ["  =2+2", "\t@SUM(A1)", "\u0001+cmd", " -2+2", "Water", "a=b"];
  const store = {
    habits: names.map((name, i) => ({ id: `h${i}`, name })),
    days: { "2026-12-13": Object.fromEntries(names.map((_, i) => [`h${i}`, true])) },
  } as unknown as Store;
  const csv = exportCsv(store);
  for (const bad of ['"  =', '"\t@', '"\u0001+', '" -']) assert.ok(!csv.includes(bad), csv);
  assert.ok(csv.includes('"Water"') && csv.includes('"a=b"'), csv);
});

test("RC-30: exports exclude orphaned entries for deleted habits", () => {
  const store = {
    habits: [{ id: "h1", name: "Water" }],
    days: { "2026-12-13": { h1: true, deleted1: true } },
  } as unknown as Store;
  assert.ok(!exportCsv(store).includes("deleted1"));
});
