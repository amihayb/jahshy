import { test } from "node:test";
import assert from "node:assert/strict";
import { dueReminders, pruneSeen, reminderKey } from "../src/main/reminders";
import type { Item } from "../src/shared/types";

const H = 3600_000;
const NOW = 100 * H;
const it = (id: string, remindAt: number | null, x: Partial<Item> = {}): Item => ({ id, list: "L", title: id, tags: [], checked: false, star: false, due: null, parent: false, order: 0, remindAt, ...x });

test("due on time, once", () => {
  const items = [it("a", NOW - 1000), it("b", NOW + 1000), it("c", NOW - 5000, { checked: true }), it("d", null)];
  const p = dueReminders(items, NOW, new Set(), NOW - H, NOW - H);
  assert.deepEqual(p.now.map((i) => i.id), ["a"]);
  assert.deepEqual(p.missed, []);
  const p2 = dueReminders(items, NOW, new Set([reminderKey(items[0])]), NOW - H, NOW - H);
  assert.deepEqual(p2.now, []);
});

test("snoozed reminder (new time) comes again", () => {
  const seen = new Set([reminderKey(it("a", NOW - H))]);
  assert.deepEqual(dueReminders([it("a", NOW - 1000)], NOW, seen, 0, NOW - 2 * H).now.map((i) => i.id), ["a"]);
});

test("missed while off: summary, not older than 12 h, not before last run", () => {
  const started = NOW - 1000;
  const items = [it("old", NOW - 13 * H), it("handled", NOW - 5 * H), it("missed1", NOW - 2 * H), it("missed2", NOW - H), it("fresh", NOW - 60_000)];
  const p = dueReminders(items, NOW, new Set(), NOW - 3 * H, started);
  assert.deepEqual(p.missed.map((i) => i.id), ["missed1", "missed2"]);
  assert.deepEqual(p.now.map((i) => i.id), ["fresh"]);
});

test("prune seen", () => {
  assert.deepEqual(pruneSeen([`a@${NOW - 13 * H}`, `b@${NOW - H}`], NOW), [`b@${NOW - H}`]);
});
