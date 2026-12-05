import { test } from "node:test";
import assert from "node:assert/strict";
import { detailView, itemUrl } from "../src/main/detail";
import type { ItemDoc } from "../src/main/rules";

const NOW = new Date(2026, 11, 2, 12, 0).getTime();
const list = { id: "L", name: "Tasks", emoji: "💼", accent: "#6CA8FF", tags: { home: "#7BC47F", Robot: "#B794F6", work: "#111111" } };
const docs = new Map<string, ItemDoc>([
  ["p", { title: "Robot", parent: true, order: 1, createdBy: "Tuti", createdAt: NOW }],
  ["a", { title: "ears", tags: ["Robot", "home"], order: 2, checked: true }],
  ["b", { title: "eyes", tags: ["Robot"], order: 3, due: "2026-12-01", repeat: { kind: "day" } }],
]);

test("parent shows its sub-tasks, open first", () => {
  const d = detailView(list, docs, "p", NOW)!;
  assert.deepEqual(d.subs.map((s) => s.title), ["eyes", "ears"]);
  assert.equal(d.footer, "Created by Tuti · 02/12/2026");
  assert.deepEqual(d.otherTags.map((t) => t.name), ["home", "work"]);
});

test("done tags are not suggested", () => {
  const d = detailView({ ...list, doneTags: ["work"] }, docs, "p", NOW)!;
  assert.deepEqual(d.otherTags.map((t) => t.name), ["home"]);
});

test("sub-task links back to its main task", () => {
  const d = detailView(list, docs, "b", NOW)!;
  assert.deepEqual(d.parentOf, { id: "p", title: "Robot" });
  assert.equal(d.late, true);
  assert.equal(d.repeatLabel, "Every day");
  assert.equal(d.chips[0].parent, true);
});

test("web link", () => {
  assert.equal(itemUrl("L", "b"), "https://b-lists.web.app/#item=L/b");
  assert.equal(detailView(list, docs, "nope", NOW), null);
});
