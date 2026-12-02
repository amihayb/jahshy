// Calendar feeds (Google secret iCal link, Outlook published ICS link) → plain events. From Nibbi (reference/Nibi). Pure, unit-tested in test/calendar.test.ts.
import ICAL from "ical.js";
import type { FeedSource } from "../shared/types";

// ---- feed links ----
const OUTLOOK_HOSTS = new Set(["outlook.office365.com", "outlook.office.com", "outlook.live.com"]);
/** Event colours per source, so you can tell the calendars apart. */
export const SOURCE_COLOR: Record<FeedSource, string> = { google: "#9EC4FF", outlook: "#C9A7FF", other: "#8FD8C8" };

export function feedSource(url: string): FeedSource {
  try {
    const h = new URL(url).hostname;
    if (h === "calendar.google.com") return "google";
    if (OUTLOOK_HOSTS.has(h)) return "outlook";
  } catch {
    /* fall through */
  }
  return "other";
}

/**
 * A Google "secret address in iCal format", an Outlook published-calendar ICS link, or another https .ics link.
 * Outlook shows an HTML and an ICS link side by side: a pasted HTML one is turned into the ICS one.
 */
export function validFeedUrl(raw: string): string | null {
  let u = raw.trim();
  if (u.startsWith("webcal://")) u = "https://" + u.slice(9);
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    if (url.hostname === "calendar.google.com" && !url.pathname.includes("/ical/")) return null;
    if (OUTLOOK_HOSTS.has(url.hostname)) {
      if (!url.pathname.includes("/calendar/")) return null;
      if (url.pathname.endsWith(".html")) url.pathname = url.pathname.slice(0, -5) + ".ics";
    }
    return url.href;
  } catch {
    return null;
  }
}

export interface CalEvent {
  /** Stable per occurrence: uid + start time. */
  key: string;
  title: string;
  start: number; // epoch ms
  end: number;
  allDay: boolean;
  /** "Free" events (TRANSP:TRANSPARENT) don't count as busy. */
  free: boolean;
  /** The event's UID, to spot the same meeting in two calendars. */
  uid?: string;
  /** Colour of the calendar it came from (Google / Outlook); default blue. */
  color?: string;
}

/**
 * Feeds merged into one list, sorted by start. The same meeting in two calendars (same UID and start,
 * or same title, start and end) is kept once: the first feed's copy wins.
 */
export function mergeEvents(feeds: CalEvent[][]): CalEvent[] {
  const seen = new Set<string>();
  const out: CalEvent[] = [];
  for (const evs of feeds) {
    const mine: string[] = [];
    for (const e of evs) {
      const ids = [`t:${e.title.toLowerCase()}|${e.start}|${e.end}`];
      if (e.uid) ids.push(`u:${e.uid}|${e.start}`);
      if (ids.some((k) => seen.has(k))) continue;
      mine.push(...ids);
      out.push(e);
    }
    // Only across feeds: two events in one calendar that look alike are both real.
    for (const k of mine) seen.add(k);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Parse an .ics feed and expand recurring events into occurrences between `from` and `to` (epoch ms).
 * Broken events are skipped instead of failing the whole feed.
 */
export function parseIcs(text: string, from: number, to: number): CalEvent[] {
  const comp = new ICAL.Component(ICAL.parse(text));
  // Register the feed's own time zones so TZID times convert correctly.
  for (const tz of comp.getAllSubcomponents("vtimezone")) {
    try {
      ICAL.TimezoneService.register(new ICAL.Timezone(tz));
    } catch {
      /* already known */
    }
  }
  const vevents = comp.getAllSubcomponents("vevent");
  // Moved/edited single occurrences (RECURRENCE-ID) replace their slot in the series.
  const exceptions = new Map<string, ICAL.Event[]>();
  for (const v of vevents) {
    if (v.hasProperty("recurrence-id")) {
      const uid = String(v.getFirstPropertyValue("uid"));
      exceptions.set(uid, [...(exceptions.get(uid) ?? []), new ICAL.Event(v)]);
    }
  }
  const out: CalEvent[] = [];
  const push = (ev: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    const s = start.toJSDate().getTime();
    const e = end.toJSDate().getTime();
    if (e <= from || s >= to) return;
    if (String(ev.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    out.push({
      key: `${ev.uid}@${s}`,
      uid: ev.uid,
      title: (ev.summary || "Busy").trim(),
      start: s,
      end: e,
      allDay: start.isDate,
      free: String(ev.component.getFirstPropertyValue("transp") ?? "").toUpperCase() === "TRANSPARENT",
    });
  };
  for (const v of vevents) {
    if (v.hasProperty("recurrence-id")) continue;
    try {
      const ev = new ICAL.Event(v);
      for (const x of exceptions.get(ev.uid) ?? []) ev.relateException(x);
      if (!ev.isRecurring()) {
        push(ev, ev.startDate, ev.endDate ?? ev.startDate);
        continue;
      }
      const it = ev.iterator();
      for (let n = 0, next = it.next(); next && n < 5000; next = it.next(), n++) {
        if (next.toJSDate().getTime() >= to) break;
        const d = ev.getOccurrenceDetails(next);
        push(d.item, d.startDate, d.endDate);
      }
    } catch {
      /* skip a broken event */
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Events that count as busy: timed, not marked free. */
const counts = (e: CalEvent) => !e.allDay && !e.free;

/** The event happening right now, if any. */
export function busyEvent(events: CalEvent[], now: number): CalEvent | null {
  return events.find((e) => counts(e) && e.start <= now && now < e.end) ?? null;
}

/** An event starting within `minutes` that hasn't had its heads-up yet. */
export function headsUpDue(events: CalEvent[], now: number, minutes: number, told: Set<string>): CalEvent | null {
  return events.find((e) => counts(e) && !told.has(e.key) && e.start > now && e.start - now <= minutes * 60_000) ?? null;
}

/** Everything on a local day (all-day events first), for the morning rundown and the dashboard. */
export function eventsOn(events: CalEvent[], day: Date): CalEvent[] {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const end = start + 86_400_000;
  return events.filter((e) => e.start < end && e.end > start).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
}

export function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** One short line per event: "10:00 Algorithms lecture" / "All day: Michael's birthday". */
export function eventLine(e: CalEvent): string {
  return e.allDay ? `All day: ${e.title}` : `${fmtTime(e.start)} ${e.title}`;
}

// ---- Jahshy: the Calendar page (month grid + one day's agenda), events and b-list due dates together ----
export interface CalTask {
  id: string;
  listId: string;
  title: string;
  due: string; // YYYY-MM-DD
  color: string;
  checked: boolean;
}

export interface AgendaEntry {
  kind: "event" | "task";
  /** "All day", "10:00–11:30", or "Task". */
  time: string;
  title: string;
  color: string;
  id?: string;
  listId?: string;
  checked?: boolean;
  now?: boolean;
  past?: boolean;
}

export interface MonthCell {
  date: string;
  day: number;
  inMonth: boolean;
  today: boolean;
  selected: boolean;
  /** Up to 3 short labels; `more` counts the rest. */
  /** Short title; `tip` adds the time (shown on hover). */
  labels: { title: string; tip: string; color: string; task: boolean }[];
  more: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const EVENT_COLOR = "#9EC4FF";

/** One day's agenda: all-day events, then tasks due that day, then timed events. */
export function agenda(events: CalEvent[], tasks: CalTask[], day: string, now: number): AgendaEntry[] {
  const d = new Date(day + "T00:00:00");
  const evs = eventsOn(events, d).map<AgendaEntry>((e) => ({
    kind: "event",
    time: e.allDay ? "All day" : `${fmtTime(e.start)}–${fmtTime(e.end)}`,
    title: e.title,
    color: e.color ?? EVENT_COLOR,
    now: !e.allDay && e.start <= now && now < e.end,
    past: !e.allDay && e.end <= now,
  }));
  const ts = tasks
    .filter((t) => t.due === day)
    .sort((a, b) => Number(a.checked) - Number(b.checked))
    .map<AgendaEntry>((t) => ({ kind: "task", time: "Task", title: t.title, color: t.color, id: t.id, listId: t.listId, checked: t.checked }));
  return [...evs.filter((e) => e.time === "All day"), ...ts, ...evs.filter((e) => e.time !== "All day")];
}

/** Six weeks (Sunday first) around `month` (YYYY-MM). */
export function monthGrid(events: CalEvent[], tasks: CalTask[], month: string, selected: string, today: string): MonthCell[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(y, m - 1, 1 - first.getDay());
  const weeks: MonthCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: MonthCell[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
      const date = dayStr(d);
      const labels = [
        ...eventsOn(events, d).map((e) => ({ title: e.title, tip: e.allDay ? e.title : `${fmtTime(e.start)} ${e.title}`, color: e.color ?? EVENT_COLOR, task: false })),
        ...tasks.filter((t) => t.due === date && !t.checked).map((t) => ({ title: t.title, tip: `Due: ${t.title}`, color: t.color, task: true })),
      ];
      row.push({ date, day: d.getDate(), inMonth: d.getMonth() === m - 1, today: date === today, selected: date === selected, labels: labels.slice(0, 3), more: Math.max(0, labels.length - 3) });
    }
    weeks.push(row);
  }
  return weeks;
}

// ---- Week and Day views: a time grid (minutes from midnight), all-day events and due tasks on top ----
export interface DayBlock {
  title: string;
  /** "10:00–11:30 Title" (hover). */
  tip: string;
  time: string;
  color: string;
  /** Minutes from midnight, clipped to this day. */
  top: number;
  height: number;
  /** Side-by-side columns for overlapping events. */
  lane: number;
  lanes: number;
  now: boolean;
  past: boolean;
}

export interface DayChip {
  title: string;
  color: string;
  task: boolean;
  id?: string;
  listId?: string;
  checked?: boolean;
}

export interface WeekDay {
  date: string;
  /** "Sun" */
  dow: string;
  day: number;
  today: boolean;
  selected: boolean;
  allDay: DayChip[];
  timed: DayBlock[];
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const minsOf = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

/** Timed events of one local day as blocks, overlapping ones side by side. */
export function dayBlocks(events: CalEvent[], day: Date, now: number): DayBlock[] {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const blocks = eventsOn(events, day)
    .filter((e) => !e.allDay)
    .map<DayBlock>((e) => {
      const top = e.start <= start ? 0 : minsOf(e.start);
      const bottom = e.end >= end ? 1440 : minsOf(e.end);
      const time = `${fmtTime(e.start)}–${fmtTime(e.end)}`;
      return { title: e.title, tip: `${time} ${e.title}`, time, color: e.color ?? EVENT_COLOR, top, height: Math.max(15, bottom - top), lane: 0, lanes: 1, now: e.start <= now && now < e.end, past: e.end <= now };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height);
  // Groups of events that overlap each other share the width; each takes the first free lane.
  let group: DayBlock[] = [];
  let groupEnd = -1;
  const close = () => {
    const n = Math.max(1, ...group.map((b) => b.lane + 1));
    for (const b of group) b.lanes = n;
    group = [];
  };
  for (const b of blocks) {
    if (b.top >= groupEnd) {
      close();
      groupEnd = -1;
    }
    const busy = new Set(group.filter((g) => g.top + g.height > b.top).map((g) => g.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    b.lane = lane;
    group.push(b);
    groupEnd = Math.max(groupEnd, b.top + b.height);
  }
  close();
  return blocks;
}

/** The week (Sunday first) around `selected`: each day's all-day events, due tasks and timed blocks. */
export function weekDays(events: CalEvent[], tasks: CalTask[], selected: string, today: string, now: number): WeekDay[] {
  const sel = new Date(selected + "T12:00:00");
  const out: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() - sel.getDay() + i);
    const date = dayStr(d);
    out.push({
      date,
      dow: DOW[d.getDay()],
      day: d.getDate(),
      today: date === today,
      selected: date === selected,
      allDay: [
        ...eventsOn(events, d)
          .filter((e) => e.allDay)
          .map<DayChip>((e) => ({ title: e.title, color: e.color ?? EVENT_COLOR, task: false })),
        ...tasks
          .filter((t) => t.due === date)
          .sort((a, b) => Number(a.checked) - Number(b.checked))
          .map<DayChip>((t) => ({ title: t.title, color: t.color, task: true, id: t.id, listId: t.listId, checked: t.checked })),
      ],
      timed: dayBlocks(events, d, now),
    });
  }
  return out;
}

/** A link that opens Google Calendar with a new event filled in (you press Save there). No time = all day. */
export function newEventUrl(title: string, date: string, start: string, end: string): string {
  const d = date.replace(/-/g, "");
  let dates: string;
  if (!start) {
    const next = new Date(date + "T12:00:00");
    next.setDate(next.getDate() + 1);
    dates = `${d}/${dayStr(next).replace(/-/g, "")}`;
  } else {
    const e = end && end > start ? end : `${pad(Math.min(23, Number(start.slice(0, 2)) + 1))}${start.slice(2)}`;
    dates = `${d}T${start.replace(":", "")}00/${d}T${e.replace(":", "")}00`;
  }
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: title, dates })}`;
}
