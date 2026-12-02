import { test } from "node:test";
import assert from "node:assert/strict";
import { agenda, monthGrid, newEventUrl, parseIcs } from "../src/main/calendar-logic";

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:a
DTSTART:20261202T080000Z
DTEND:20261202T090000Z
SUMMARY:Standup
RRULE:FREQ=DAILY;COUNT=3
END:VEVENT
BEGIN:VEVENT
UID:b
DTSTART;VALUE=DATE:20261205
DTEND;VALUE=DATE:20261206
SUMMARY:Birthday
END:VEVENT
END:VCALENDAR`;

const from = Date.UTC(2026, 11, 1);
const to = Date.UTC(2026, 11, 31);

test("parse recurring and all-day events", () => {
  const evs = parseIcs(ICS, from, to);
  assert.equal(evs.filter((e) => e.title === "Standup").length, 3);
  assert.equal(evs.find((e) => e.title === "Birthday")?.allDay, true);
});

test("agenda mixes events and b-list tasks", () => {
  const evs = parseIcs(ICS, from, to);
  const tasks = [{ id: "t", listId: "L", title: "Pay rent", due: "2026-12-05", color: "#F2A65A", checked: false }];
  const a = agenda(evs, tasks, "2026-12-05", Date.UTC(2026, 11, 5, 12));
  assert.deepEqual(a.map((e) => [e.kind, e.title]), [["event", "Birthday"], ["task", "Pay rent"]]);
});

test("month grid: six weeks from Sunday, labels and more", () => {
  const tasks = Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, listId: "L", title: `T${i}`, due: "2026-12-10", color: "#fff", checked: false }));
  const g = monthGrid([], tasks, "2026-12", "2026-12-10", "2026-12-02");
  assert.equal(g.length, 6);
  assert.equal(g[0][0].date, "2026-11-29");
  const c = g.flat().find((x) => x.date === "2026-12-10")!;
  assert.equal(c.labels.length, 3);
  assert.equal(c.more, 2);
  assert.equal(c.selected, true);
  assert.equal(g.flat().find((x) => x.date === "2026-12-02")!.today, true);
});

test("new event link", () => {
  assert.match(newEventUrl("Lunch", "2026-12-05", "", ""), /dates=20261205%2F20261206/);
  assert.match(newEventUrl("Lunch", "2026-12-05", "12:30", ""), /dates=20261205T123000%2F20261205T133000/);
});
