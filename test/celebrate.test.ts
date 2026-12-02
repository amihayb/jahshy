import { test } from "node:test";
import assert from "node:assert/strict";
import { remember, snapshot, toCelebrate } from "../src/main/celebrate-logic";
import type { Item } from "../src/shared/types";

const now = new Date(2026, 11, 2, 15).getTime();
const day = "2026-12-02";
const it = (id: string, list: string, o: Partial<Item> = {}): Item => ({ id, list, title: id, tags: [], checked: false, star: false, due: null, parent: false, order: 0, ...o });
const memo = { date: "", today: false, lists: [] as string[] };

test("today cleared by checking", () => {
  const a = [it("1", "L", { due: day }), it("2", "L")];
  const b = [it("1", "L", { due: day, checked: true }), it("2", "L")];
  assert.deepEqual(toCelebrate(snapshot(a, now), snapshot(b, now), memo, day), [{ kind: "today" }]);
});

test("whole list done wins over today", () => {
  const a = [it("1", "L", { due: day }), it("2", "L")];
  const b = [it("1", "L", { due: day, checked: true }), it("2", "L", { checked: true })];
  assert.deepEqual(toCelebrate(snapshot(a, now), snapshot(b, now), memo, day), [{ kind: "list", listId: "L" }]);
});

test("not when tasks vanish (sign-out), not twice a day, not on first load", () => {
  const a = [it("1", "L", { due: day })];
  assert.deepEqual(toCelebrate(snapshot(a, now), snapshot([], now), memo, day), []);
  const b = [it("1", "L", { due: day, checked: true })];
  const m = remember(memo, { kind: "list", listId: "L" }, day);
  const m2 = remember(m, { kind: "today" }, day);
  assert.deepEqual(toCelebrate(snapshot(a, now), snapshot(b, now), m2, day), []);
  assert.deepEqual(toCelebrate(null, snapshot(b, now), memo, day), []);
  // A new day forgets.
  assert.deepEqual(toCelebrate(snapshot(a, now), snapshot(b, now), m2, "2026-12-03"), [{ kind: "list", listId: "L" }]);
});
