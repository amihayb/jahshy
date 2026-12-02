import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, dueLabel, localDate, panelView, parseQuickAdd } from "../src/main/view";
import { fill, lookFor } from "../src/main/lines";
import type { Item, List } from "../src/shared/types";

const NOW = new Date(2026, 11, 2, 12, 0).getTime();
const TODAY = localDate(new Date(NOW));
const list: List = { id: "L", name: "Tasks", emoji: "💼", accent: "#6CA8FF", tags: { home: "#7BC47F", Robot: "#B794F6" } };
let n = 0;
const it = (title: string, x: Partial<Item> = {}): Item => ({ id: `i${++n}`, list: "L", title, tags: [], checked: false, star: false, due: null, parent: false, order: n, ...x });
const look = () => ({ mood: "idle" as const, line: "" });
const view = (items: Item[]) => panelView([list], items, "L", NOW, look, (m) => m, { status: "", sample: true, conn: "sample", user: "" });

test("parseQuickAdd matches b-list", () => {
  assert.deepEqual(parseQuickAdd("Buy milk #home #two_words #home"), { title: "Buy milk", tags: ["home", "two words"] });
  assert.deepEqual(parseQuickAdd("  #only "), { title: "", tags: ["only"] });
});

test("due labels", () => {
  assert.equal(dueLabel(TODAY, TODAY).label, "Today");
  assert.equal(dueLabel(addDays(TODAY, 1), TODAY).label, "Tomorrow");
  const late = dueLabel(addDays(TODAY, -1), TODAY);
  assert.equal(late.label, "Overdue · 01/12");
  assert.equal(late.late, true);
});

test("overdue and today go on top, in date order", () => {
  const items = [it("later"), it("today", { due: TODAY }), it("late", { due: addDays(TODAY, -2) })];
  const v = view(items);
  assert.deepEqual(v.urgent.map((r) => r.title), ["late", "today"]);
  assert.deepEqual(v.blocks.flatMap((b) => b.rows.map((r) => r.title)), ["later"]);
  assert.equal(v.lateCount, 1);
  assert.equal(v.openCount, 3);
});

test("sub-tasks group under their parent; checked ones go to Done", () => {
  const items = [it("Robot", { parent: true }), it("ears", { tags: ["Robot"] }), it("eyes", { tags: ["Robot"], checked: true, checkedAt: NOW }), it("loose")];
  const v = view(items);
  assert.equal(v.blocks.length, 2);
  assert.equal(v.blocks[0].parent?.title, "Robot");
  assert.equal(v.blocks[0].parent?.open, 1);
  assert.equal(v.blocks[0].parent?.total, 2);
  assert.deepEqual(v.blocks[0].rows.map((r) => r.title), ["ears"]);
  assert.equal(v.blocks[0].rows[0].chips[0].parent, true);
  assert.deepEqual(v.done.map((r) => r.title), ["eyes"]);
  assert.equal(v.openCount, 2); // parents don't count as tasks
});

test("tag colours come from the list; unknown tags are grey", () => {
  const v = view([it("x", { tags: ["home", "nope"] })]);
  assert.deepEqual(v.blocks[0].rows[0].chips.map((c) => c.color), ["#7BC47F", "#B8B8B8"]);
});

test("lines: mood and placeholders", () => {
  const lines = { idle: ["{open} open"], nag: ["{late} late"], done: ["done!"], happy: ["yay"], today: ["{today} today"], wave: ["hi"] };
  assert.deepEqual(lookFor(lines, { open: 3, late: 1, today: 0, total: 3 }, 0, false), { mood: "nag", line: "1 late" });
  assert.deepEqual(lookFor(lines, { open: 0, late: 0, today: 0, total: 2 }, 0, true), { mood: "done", line: "done!" });
  assert.deepEqual(lookFor(lines, { open: 2, late: 0, today: 1, total: 2 }, 0, false), { mood: "idle", line: "1 today" });
  assert.deepEqual(lookFor(lines, { open: 2, late: 0, today: 0, total: 2 }, 5, true), { mood: "happy", line: "yay" });
  assert.equal(fill("{a}-{b}", { a: 1 }), "1-");
});
