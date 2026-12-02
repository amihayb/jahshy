// Turns b-list lists + items into what the panel shows. Pure (no Electron), unit-tested.
import type { Block, Chip, Item, List, Mood, PanelData, Row } from "../shared/types";

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00");
  d.setDate(d.getDate() + n);
  return localDate(d);
}
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Same labels as b-list's dueInfo(). */
export function dueLabel(due: string | null, today: string): { label: string; late: boolean } {
  if (!due) return { label: "", late: false };
  if (due < today) return { label: `Overdue · ${ddmm(due)}`, late: true };
  if (due === today) return { label: "Today", late: false };
  if (due === addDays(today, 1)) return { label: "Tomorrow", late: false };
  const wd = new Date(due + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short" });
  return { label: `${wd} ${ddmm(due)}`, late: false };
}

/** Same as b-list's parseQuickAdd(): "#two_words" becomes the tag "two words". */
export function parseQuickAdd(text: string): { title: string; tags: string[] } {
  const tags: string[] = [];
  const rest: string[] = [];
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    if (w[0] === "#" && w.length > 1) {
      const t = w.slice(1).replace(/_/g, " ");
      if (!tags.includes(t)) tags.push(t);
    } else rest.push(w);
  }
  return { title: rest.join(" "), tags };
}

const FALLBACK_TAG = "#B8B8B8";

export function row(it: Item, list: List, parents: Set<string>, today: string, now: number): Row {
  const chips: Chip[] = it.tags.map((name) => ({ name, color: list.tags[name] ?? FALLBACK_TAG, parent: parents.has(name) }));
  const d = dueLabel(it.due, today);
  let remindLabel = "";
  if (it.remindAt && it.remindAt > now && !it.checked) {
    const r = new Date(it.remindAt);
    remindLabel = `⏰ ${localDate(r) === today ? "" : ddmm(localDate(r)) + " "}${pad(r.getHours())}:${pad(r.getMinutes())}`;
  }
  return { id: it.id, title: it.title, checked: it.checked, star: it.star, chips, dueLabel: d.label, late: d.late && !it.checked, remindLabel, due: it.due };
}

export interface Look {
  mood: Mood;
  line: string;
}

/** Builds the panel for one list. `look` picks the figure's mood and line. */
export function panelView(
  lists: List[],
  items: Item[],
  listId: string,
  now: number,
  look: (stats: { open: number; late: number; today: number; total: number }) => Look,
  posePath: (m: Mood) => string,
  extra: { status: string; sample: boolean; conn: PanelData["conn"]; user: string },
): Omit<PanelData, "mode" | "noteId" | "notes"> {
  const list = lists.find((l) => l.id === listId) ?? lists[0];
  const today = localDate(new Date(now));
  const mine = items.filter((i) => i.list === list?.id).sort((a, b) => a.order - b.order);
  const parentItems = mine.filter((i) => i.parent);
  const parents = new Set(parentItems.map((p) => p.title));
  const mk = (i: Item) => row(i, list, parents, today, now);

  const open = mine.filter((i) => !i.checked);
  const isUrgent = (i: Item) => !i.parent && !!i.due && i.due <= today;
  const urgent = open.filter(isUrgent).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.order - b.order));
  const urgentIds = new Set(urgent.map((i) => i.id));

  // Children belong to the first parent tag they carry (as in the web app).
  const parentOf = (i: Item) => (i.parent ? undefined : i.tags.find((t) => parents.has(t)));
  const blocks: Block[] = [];
  for (const i of mine) {
    if (i.parent) {
      const kids = mine.filter((k) => parentOf(k) === i.title);
      const openKids = kids.filter((k) => !k.checked && !urgentIds.has(k.id));
      if (i.checked && !openKids.length) continue;
      blocks.push({
        parent: { ...mk(i), color: list.tags[i.title] ?? FALLBACK_TAG, open: kids.filter((k) => !k.checked).length, total: kids.length },
        rows: openKids.map(mk),
      });
    } else if (!i.checked && !urgentIds.has(i.id) && !parentOf(i)) {
      blocks.push({ parent: null, rows: [mk(i)] });
    }
  }

  const done = mine
    .filter((i) => i.checked)
    .sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0))
    .map(mk);

  const openTasks = open.filter((i) => !i.parent);
  const stats = {
    open: openTasks.length,
    late: openTasks.filter((i) => i.due && i.due < today).length,
    today: openTasks.filter((i) => i.due === today).length,
    total: mine.filter((i) => !i.parent).length,
  };
  const l = look(stats);
  return {
    lists: lists.map(({ id, name, emoji, accent }) => ({ id, name, emoji, accent })),
    listId: list?.id ?? "",
    listName: list?.name ?? "",
    emoji: list?.emoji ?? "",
    accent: list?.accent ?? "#4FC3B5",
    urgent: urgent.map(mk),
    blocks,
    done,
    openCount: stats.open,
    lateCount: stats.late,
    mood: l.mood,
    pose: posePath(l.mood),
    line: l.line,
    status: extra.status,
    sample: extra.sample,
    conn: extra.conn,
    user: extra.user,
    detail: null,
    focus: null,
  };
}

/** Which pose fits the list right now (a fresh check shows "happy" for a moment; main handles that). */
export function moodFor(s: { open: number; late: number; total: number }): Mood {
  if (s.late > 0) return "nag";
  if (s.total > 0 && s.open === 0) return "done";
  if (s.total === 0) return "wave";
  return "idle";
}
