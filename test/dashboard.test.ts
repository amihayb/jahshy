import { test } from "node:test";
import assert from "node:assert/strict";
import { calTasks, calendarView, shiftMonth, todayView, weekLabel, weekStart } from "../src/main/dashboard";
import type { Item, List } from "../src/shared/types";

const now = new Date(2026, 11, 2, 15, 0).getTime(); // Wed 2 Dec 2026, 15:00
const lists: List[] = [
  { id: "a", name: "Tasks", emoji: "💼", accent: "#4FC3B5", tags: { home: "#7BC47F" } },
  { id: "b", name: "Home", emoji: "🏠", accent: "#E8C468", tags: {} },
];
let n = 0;
const it = (list: string, title: string, o: Partial<Item> = {}): Item => ({
  id: `i${++n}`, list, title, tags: [], checked: false, star: false, due: null, parent: false, order: n, ...o,
});

test("today: overdue, due today, reminders later today and tomorrow, across lists", () => {
  const items = [
    it("a", "Late", { due: "2026-11-30" }),
    it("b", "Due today", { due: "2026-12-02", tags: ["home"] }),
    it("a", "Ping later", { remindAt: new Date(2026, 11, 2, 17, 30).getTime() }),
    it("a", "Ping passed", { remindAt: new Date(2026, 11, 2, 9, 0).getTime() }),
    it("b", "Tomorrow", { due: "2026-12-03" }),
    it("a", "Group", { parent: true, due: "2026-12-02" }),
    it("a", "Done today", { checked: true, checkedAt: new Date(2026, 11, 2, 10).getTime(), due: "2026-12-01" }),
    it("a", "Done Monday", { checked: true, checkedAt: new Date(2026, 10, 30, 10).getTime() }),
    it("a", "Done last week", { checked: true, checkedAt: new Date(2026, 10, 28, 10).getTime() }),
  ];
  const t = todayView(lists, items, [], now, false);
  assert.deepEqual(t.late.map((r) => r.title), ["Late"]);
  assert.deepEqual(t.due.map((r) => r.title), ["Due today"]);
  assert.equal(t.due[0].list, "🏠 Home");
  assert.deepEqual(t.reminders.map((r) => [r.title, r.at]), [["Ping later", "17:30"]]);
  assert.deepEqual(t.tomorrow.map((r) => r.title), ["Tomorrow"]);
  assert.equal(t.doneToday, 1);
  assert.equal(t.doneWeek, 2);
  assert.equal(t.greeting, "Good afternoon");
});

test("week starts on Sunday", () => {
  assert.equal(new Date(weekStart(now)).getDay(), 0);
  assert.equal(new Date(weekStart(now)).getDate(), 29);
});

test("calendar: due dates in the list's colour, selected day agenda", () => {
  const items = [it("b", "Pay rent", { due: "2026-12-05" }), it("a", "Group", { parent: true, due: "2026-12-05" })];
  assert.deepEqual(calTasks(lists, items).map((t) => [t.title, t.color]), [["Pay rent", "#E8C468"]]);
  const c = calendarView(lists, items, [], "2026-12", "2026-12-05", now, { feeds: [], syncing: false, syncedAt: 0 });
  assert.equal(c.monthLabel, "December 2026");
  assert.equal(c.agenda.length, 1);
  assert.equal(c.agenda[0].kind, "task");
  const cell = c.weeks.flat().find((x) => x.date === "2026-12-05")!;
  assert.equal(cell.selected, true);
  assert.equal(cell.labels[0].title, "Pay rent");
});

test("shift month across years", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("week label", () => {
  assert.equal(weekLabel("2026-12-06", "2026-12-12"), "6 – 12 Dec 2026");
  assert.equal(weekLabel("2026-11-29", "2026-12-05"), "29 Nov – 5 Dec 2026");
  assert.equal(weekLabel("2026-12-27", "2027-01-02"), "27 Dec 2026 – 2 Jan 2027");
});
