import { test } from "node:test";
import assert from "node:assert/strict";
import { agenda, dayBlocks, headsUpDue, weekDays, feedSource, mergeEvents, monthGrid, newEventUrl, parseIcs, validFeedUrl, type CalEvent } from "../src/main/calendar-logic";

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

test("feed links: Google, Outlook (HTML link becomes ICS), others", () => {
  const g = "https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc/basic.ics";
  assert.equal(validFeedUrl(g), g);
  assert.equal(validFeedUrl("https://calendar.google.com/calendar/u/0/r"), null);
  const o = "https://outlook.office365.com/owa/calendar/abc@work.com/def/calendar";
  assert.equal(validFeedUrl(o + ".html"), o + ".ics");
  assert.equal(validFeedUrl(o + ".ics"), o + ".ics");
  assert.equal(validFeedUrl("https://outlook.office365.com/mail/"), null);
  assert.equal(validFeedUrl("webcal://example.com/a.ics"), "https://example.com/a.ics");
  assert.equal(validFeedUrl("http://example.com/a.ics"), null);
  assert.equal(feedSource(g), "google");
  assert.equal(feedSource(o + ".ics"), "outlook");
  assert.equal(feedSource("https://example.com/a.ics"), "other");
});

test("merge: same meeting in Google and Outlook shows once, one calendar keeps look-alikes", () => {
  const ev = (key: string, title: string, start: number, uid?: string, color = "g"): CalEvent => ({ key, title, start, end: start + 3600_000, allDay: false, free: false, uid, color });
  const google = [ev("g1", "Sync", 2000, "x@corp"), ev("g2", "Lunch", 1000)];
  const outlook = [ev("o1", "Weekly sync", 2000, "x@corp", "o"), ev("o2", "lunch", 1000, undefined, "o"), ev("o3", "Review", 3000, undefined, "o"), ev("o4", "Review", 3000, undefined, "o")];
  const m = mergeEvents([google, outlook]);
  assert.deepEqual(m.map((e) => e.key), ["g2", "g1", "o3", "o4"]);
});

test("parsed events keep their UID", () => {
  assert.equal(parseIcs(ICS, from, to)[0].uid, "a");
});

test("day blocks: placed by time, overlapping events side by side, clipped at midnight", () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
  const ev = (key: string, start: number, end: number, allDay = false): CalEvent => ({ key, title: key, start, end, allDay, free: false });
  const evs = [ev("a", at(2, 9), at(2, 10)), ev("b", at(2, 9, 30), at(2, 11)), ev("c", at(2, 10), at(2, 10, 30)), ev("d", at(2, 13), at(2, 14)), ev("late", at(2, 23), at(3, 1)), ev("bday", at(2, 0), at(3, 0), true)];
  const b = dayBlocks(evs, new Date(2026, 11, 2), at(2, 9, 45));
  const by = Object.fromEntries(b.map((x) => [x.title, x]));
  assert.equal(b.length, 5); // all-day not in the grid
  assert.deepEqual([by.a.top, by.a.height], [540, 60]);
  assert.deepEqual([by.a.lane, by.b.lane, by.c.lane, by.a.lanes], [0, 1, 0, 2]);
  assert.deepEqual([by.d.lane, by.d.lanes], [0, 1]);
  assert.equal(by.late.top + by.late.height, 1440);
  assert.equal(by.a.now, true);
  const next = dayBlocks(evs, new Date(2026, 11, 3), at(2, 12));
  assert.deepEqual(next.map((x) => [x.title, x.top, x.height]), [["late", 0, 60]]);
});

test("week: Sunday first, all-day events and due tasks on top", () => {
  const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
  const evs: CalEvent[] = [{ key: "x", title: "Trip", start: at(4, 0), end: at(5, 0), allDay: true, free: false }, { key: "y", title: "Call", start: at(4, 15), end: at(4, 16), allDay: false, free: false, color: "#C9A7FF" }];
  const tasks = [{ id: "t", listId: "L", title: "Pay rent", due: "2026-12-04", color: "#F2A65A", checked: false }];
  const w = weekDays(evs, tasks, "2026-12-02", "2026-12-02", at(2, 12));
  assert.deepEqual(w.map((d) => d.date), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  assert.equal(w[0].dow, "Sun");
  assert.equal(w[3].today && w[3].selected, true);
  assert.deepEqual(w[5].allDay.map((c) => [c.title, c.task]), [["Trip", false], ["Pay rent", true]]);
  assert.deepEqual(w[5].timed.map((b) => [b.title, b.color]), [["Call", "#C9A7FF"]]);
});

test("headsUpDue: timed busy event within the lead time, once", () => {
  const now = Date.UTC(2026, 11, 3, 9, 0);
  const ev = (key: string, inMin: number, extra: Partial<CalEvent> = {}): CalEvent =>
    ({ key, title: key, start: now + inMin * 60_000, end: now + (inMin + 30) * 60_000, allDay: false, free: false, ...extra }) as CalEvent;
  const events = [ev("allday", 5, { allDay: true }), ev("free", 5, { free: true }), ev("soon", 8), ev("later", 30)];
  assert.equal(headsUpDue(events, now, 10, new Set())?.key, "soon");
  assert.equal(headsUpDue(events, now, 10, new Set(["soon"])), null);
  assert.equal(headsUpDue([ev("started", -1)], now, 10, new Set()), null);
});
