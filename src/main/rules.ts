// How b-list changes items. Copied from the b-list web app so both write the same fields:
//   js/store.js  addItem, setChecked, autoUncheck, updateItem (due), ensureTag
//   js/util.js   nextDue, isOccurrence, shiftDays, reanchor
//   functions/index.js checkPatch (the reminder server does the same on "Done")
// When b-list changes how items are stored, change this file too. Pure, unit-tested.
import { addDays } from "./view";

export const PALETTE = ["#4FC3B5", "#F2A65A", "#E8C468", "#6CA8FF", "#B794F6", "#F48FB1", "#7BC47F", "#FF8A65", "#DCE775", "#90A4AE"];

export interface Repeat {
  kind: "day" | "weekdays" | "week" | "month" | "year" | "every";
  n?: number;
  days?: number[];
  dom?: number;
  md?: string;
}

/** The stored item document (only the fields Jahshy reads or writes). */
export interface ItemDoc {
  title: string;
  tags?: string[];
  checked?: boolean;
  star?: boolean;
  due?: string | null;
  notes?: string;
  parent?: boolean;
  order?: number;
  createdAt?: number;
  createdBy?: string;
  checkedAt?: number | null;
  checkedBy?: string;
  repeat?: Repeat | null;
  prevDue?: string | null;
  uncheckOn?: string | null;
  remindAt?: number | null;
  remindDue?: number | null;
  remindSentAt?: number | null;
  remindNag?: number | null;
  remindBy?: string | null;
}

export type Patch = Partial<ItemDoc>;

const pad = (n: number) => String(n).padStart(2, "0");
const strOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (s: string) => new Date(s + "T12:00:00");
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const todayOf = (now: number) => strOf(new Date(now));

/** Whole days from `today` to `d`. */
export const dayDiff = (d: string, today: string) => Math.round((Date.parse(d + "T12:00:00") - Date.parse(today + "T12:00:00")) / 864e5);
export function shiftDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

function isOccurrence(r: Repeat, s: string): boolean {
  const d = dateOf(s);
  const wd = d.getDay();
  if (r.kind === "weekdays") return wd <= 4;
  if (r.kind === "week") return (r.days?.length ? r.days : [wd]).includes(wd);
  if (r.kind === "month") return d.getDate() === Math.min(r.dom || 1, daysIn(d.getFullYear(), d.getMonth()));
  if (r.kind === "year") {
    const [mm, dd] = (r.md || "01-01").split("-").map(Number);
    return d.getMonth() + 1 === mm && d.getDate() === Math.min(dd, daysIn(d.getFullYear(), mm - 1));
  }
  return true; // day
}

/** The next date after checking (b-list util.nextDue). */
export function nextDue(r: Repeat | null | undefined, due: string | null | undefined, today: string): string | null {
  if (!r) return null;
  if (r.kind === "every") return addDays(today, Math.max(1, r.n || 1));
  let s = due && due > today ? due : today;
  for (let k = 0; k < 800; k++) {
    s = addDays(s, 1);
    if (isOccurrence(r, s)) return s;
  }
  return addDays(today, 1);
}

export function reanchor(r: Repeat | null | undefined, due: string | null): Repeat | null | undefined {
  if (!r || !due) return r;
  if (r.kind === "month") return { ...r, dom: dateOf(due).getDate() };
  if (r.kind === "year") return { ...r, md: due.slice(5) };
  return r;
}

/** Check an item (b-list setChecked, checked = true). */
export function checkPatch(i: ItemDoc, now: number, by: string): Patch {
  const today = todayOf(now);
  const p: Patch = { checked: true, checkedAt: now, checkedBy: by };
  if (i.remindDue || i.remindNag) Object.assign(p, { remindDue: null, remindNag: null });
  if (i.repeat) {
    const next = nextDue(i.repeat, i.due, today)!;
    Object.assign(p, { prevDue: i.due || null, due: next, uncheckOn: next });
    if (i.remindAt && i.due) {
      const at = shiftDays(i.remindAt, dayDiff(next, today) - dayDiff(i.due, today));
      Object.assign(p, { remindAt: at, remindDue: at, remindSentAt: null });
    }
  }
  return p;
}

/** Uncheck an item by hand (b-list setChecked, checked = false). `order` = end of its list. */
export function uncheckPatch(i: ItemDoc, now: number, order: number): Patch {
  const today = todayOf(now);
  const p: Patch = { checked: false, checkedAt: null, order };
  if (i.uncheckOn) {
    const due = i.prevDue ?? i.due ?? null;
    Object.assign(p, { due, prevDue: null, uncheckOn: null });
    if (i.remindAt && i.due && due) p.remindAt = shiftDays(i.remindAt, dayDiff(due, today) - dayDiff(i.due, today));
  }
  const at = p.remindAt ?? i.remindAt;
  if (at && at > now) Object.assign(p, { remindAt: at, remindDue: at, remindSentAt: null });
  else if (i.remindDue) p.remindDue = null;
  return p;
}

/** Repeating items whose day has come uncheck themselves (b-list autoUncheck). */
export function autoUncheckPatch(i: ItemDoc, now: number): Patch | null {
  if (!i.checked || !i.uncheckOn || i.uncheckOn > todayOf(now)) return null;
  return { checked: false, checkedAt: null, uncheckOn: null, prevDue: null };
}

/** A new item (b-list addItem): goes on top. */
export function newItem(title: string, tags: string[], now: number, by: string): ItemDoc {
  return { title, tags, checked: false, star: false, due: null, notes: "", parent: false, order: -now, createdAt: now, createdBy: by };
}

/** Change the due date (b-list detail sheet). `null` clears it, with its repeat. */
export function duePatch(i: ItemDoc, due: string | null): Patch {
  if (!due) return { due: null, repeat: null, uncheckOn: null, prevDue: null };
  const p: Patch = { due };
  if (i.repeat) p.repeat = reanchor(i.repeat, due) ?? null;
  if (i.checked && i.uncheckOn) p.uncheckOn = due;
  return p;
}

/** Colour for a tag new to a list (b-list ensureTag): same colour as in your other lists, else the next palette colour. */
export function tagColorFor(name: string, listTags: Record<string, string>, allLists: Record<string, string>[]): string {
  for (const t of allLists) if (t[name]) return t[name];
  return PALETTE[Object.keys(listTags).length % PALETTE.length];
}

// ---- details sheet (b-list app.js actions) -------------------------------------------
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A new repeat anchored on a due date (b-list util.makeRepeat). */
export function makeRepeat(kind: Repeat["kind"], due: string, opt: { days?: number[]; n?: number } = {}): Repeat {
  const d = dateOf(due);
  const r: Repeat = { kind };
  if (kind === "week") r.days = opt.days?.length ? [...opt.days].sort() : [d.getDay()];
  if (kind === "month") r.dom = d.getDate();
  if (kind === "year") r.md = due.slice(5);
  if (kind === "every") r.n = Math.max(1, Math.min(365, opt.n || 2));
  return r;
}

export function repeatLabel(r: Repeat | null | undefined): string {
  if (!r) return "";
  if (r.kind === "day") return "Every day";
  if (r.kind === "weekdays") return "Weekdays (Sun–Thu)";
  if (r.kind === "week") return "Weekly · " + (r.days || []).map((x) => WEEKDAYS[x]).join(", ");
  if (r.kind === "month") return `Monthly · day ${r.dom}`;
  if (r.kind === "year") return `Yearly · ${(r.md ?? "01-01").slice(3)}/${(r.md ?? "01-01").slice(0, 2)}`;
  if (r.kind === "every") return `Every ${r.n} days after done`;
  return "";
}

/** Set or clear a repeat (b-list setRepeat + saveRepeat). */
export function repeatPatch(i: ItemDoc, kind: Repeat["kind"] | null, n: number, now: number): Patch {
  if (!kind) return { repeat: null, uncheckOn: null, prevDue: null };
  const today = todayOf(now);
  // The due date a repeat counts from: for a checked repeating item, the date before it was checked.
  const base = (i.checked && i.uncheckOn ? i.prevDue || i.due : i.due) || today;
  const repeat = makeRepeat(kind, base, { ...(i.repeat ?? {}), n: kind === "every" ? n : i.repeat?.n });
  const p: Patch = { repeat, due: base };
  if (i.checked) {
    const next = nextDue(repeat, base, today)!;
    Object.assign(p, { prevDue: base, due: next, uncheckOn: next });
  }
  return p;
}

/** Set or clear a reminder (b-list setReminder). `uid` = who gets it. */
export function reminderPatch(at: number | null, uid: string | null): Patch {
  return at
    ? { remindAt: at, remindDue: at, remindBy: uid, remindSentAt: null, remindNag: null }
    : { remindAt: null, remindDue: null, remindBy: null, remindSentAt: null, remindNag: null };
}

/** Drag and drop: the order value between two neighbours (b-list moveItem). null = nothing to do. */
export function orderBetween(prev: number | undefined, next: number | undefined): number | null {
  if (prev !== undefined && next !== undefined) return (prev + next) / 2;
  if (prev !== undefined) return prev + 1;
  if (next !== undefined) return next - 1;
  return null;
}
