// The dashboard's Today and Calendar pages. Pure (no Electron), unit-tested in test/dashboard.test.ts.
import type { CalendarData, FeedInfo, Item, List, TodayData, TodayRow } from "../shared/types";
import { agenda, fmtTime, monthGrid, weekDays, type CalEvent, type CalTask } from "./calendar-logic";
import { addDays, localDate, row } from "./view";

const parentsOf = (items: Item[], listId: string) => new Set(items.filter((i) => i.list === listId && i.parent).map((i) => i.title));

/** Sunday 00:00 of this week (b-list's weeks start on Sunday). */
export function weekStart(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()).getTime();
}

export function greeting(now: number): string {
  const h = new Date(now).getHours();
  return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Today across all your lists: overdue, due today, reminders later today, tomorrow; plus today's events. */
export function todayView(lists: List[], items: Item[], events: CalEvent[], now: number, hasCalendar: boolean): TodayData {
  const today = localDate(new Date(now));
  const tomorrow = addDays(today, 1);
  const byList = new Map(lists.map((l) => [l.id, l]));
  const parents = new Map(lists.map((l) => [l.id, parentsOf(items, l.id)]));
  const mk = (i: Item): TodayRow => {
    const l = byList.get(i.list)!;
    const at = i.remindAt && localDate(new Date(i.remindAt)) === today ? fmtTime(i.remindAt) : "";
    return { ...row(i, l, parents.get(l.id)!, today, now), listId: l.id, list: `${l.emoji} ${l.name}`.trim(), at };
  };
  const open = items.filter((i) => byList.has(i.list) && !i.checked && !i.parent);
  const byDue = (a: Item, b: Item) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.order - b.order);
  const late = open.filter((i) => i.due && i.due < today).sort(byDue);
  const due = open.filter((i) => i.due === today).sort((a, b) => a.order - b.order);
  const shown = new Set([...late, ...due].map((i) => i.id));
  const reminders = open
    .filter((i) => !shown.has(i.id) && i.remindAt && i.remindAt > now && localDate(new Date(i.remindAt)) === today)
    .sort((a, b) => a.remindAt! - b.remindAt!);
  const tmr = open.filter((i) => i.due === tomorrow).sort((a, b) => a.order - b.order);

  const startToday = new Date(today + "T00:00:00").getTime();
  const checked = items.filter((i) => byList.has(i.list) && i.checked && !i.parent && i.checkedAt);
  return {
    date: new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    greeting: greeting(now),
    late: late.map(mk),
    due: due.map(mk),
    reminders: reminders.map(mk),
    tomorrow: tmr.map(mk),
    events: agenda(events, [], today, now),
    hasCalendar,
    doneToday: checked.filter((i) => i.checkedAt! >= startToday).length,
    doneWeek: checked.filter((i) => i.checkedAt! >= weekStart(now)).length,
  };
}

/** b-list due dates on the calendar, in the colour of their list. */
export function calTasks(lists: List[], items: Item[]): CalTask[] {
  const byList = new Map(lists.map((l) => [l.id, l]));
  return items
    .filter((i) => i.due && !i.parent && byList.has(i.list))
    .map((i) => ({ id: i.id, listId: i.list, title: i.title, due: i.due!, color: byList.get(i.list)!.accent, checked: i.checked }));
}

export function calendarView(
  lists: List[],
  items: Item[],
  events: CalEvent[],
  month: string,
  selected: string,
  now: number,
  feeds: { feeds: FeedInfo[]; syncing: boolean; syncedAt: number },
): CalendarData {
  const today = localDate(new Date(now));
  const tasks = calTasks(lists, items);
  const [y, m] = month.split("-").map(Number);
  const week = weekDays(events, tasks, selected, today, now);
  return {
    month,
    monthLabel: new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    selected,
    selectedLabel: new Date(selected + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    today,
    weeks: monthGrid(events, tasks, month, selected, today),
    week,
    weekLabel: weekLabel(week[0].date, week[6].date),
    agenda: agenda(events, tasks, selected, now),
    feeds: feeds.feeds,
    syncing: feeds.syncing,
    synced: feeds.syncedAt ? `Updated ${fmtTime(feeds.syncedAt)}` : "",
  };
}

/** "29 Nov – 5 Dec 2026", or "6 – 12 Dec 2026" inside one month. */
export function weekLabel(first: string, last: string): string {
  const a = new Date(first + "T12:00:00");
  const b = new Date(last + "T12:00:00");
  const end = b.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${end}`;
  const opts: Intl.DateTimeFormatOptions = a.getFullYear() === b.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" };
  return `${a.toLocaleDateString("en-GB", opts)} – ${end}`;
}

/** Month YYYY-MM moved by n months. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Sample events so the Calendar page has something to show without a Google calendar. */
export function sampleEvents(now: number): CalEvent[] {
  const d = new Date(now);
  const at = (days: number, h: number, min = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, min).getTime();
  const day = (days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
  const ev = (key: string, title: string, start: number, end: number, allDay = false) => ({ key, title, start, end, allDay, free: false });
  return [
    ev("s1", "Stand-up", at(0, 9, 30), at(0, 9, 45)),
    ev("s2", "Design review", at(0, 13), at(0, 14)),
    ev("s3", "Gym", at(0, 18), at(0, 19)),
    ev("s4", "Dentist", at(1, 10), at(1, 10, 45)),
    ev("s5", "Robot demo", at(3, 15), at(3, 16, 30)),
    ev("s6", "Mom's birthday", day(5), day(6), true),
    ev("s7", "Team lunch", at(-2, 12, 30), at(-2, 13, 30)),
  ].sort((a, b) => a.start - b.start);
}
