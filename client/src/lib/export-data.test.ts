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
