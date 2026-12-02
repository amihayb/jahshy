// When to celebrate: everything due today got done, or a whole list got done. Pure, tested in test/celebrate.test.ts.
import type { Item } from "../shared/types";
import { localDate } from "./view";

export interface Snapshot {
  /** Open tasks due today or overdue, across your lists. */
  todayOpen: string[];
  /** Open tasks per list. */
  listOpen: Record<string, string[]>;
  checked: Set<string>;
}

/** Already celebrated today (kept in settings, so a restart doesn't celebrate twice). */
export interface CelebrateMemo {
  date: string;
  today: boolean;
  lists: string[];
}

export function snapshot(items: Item[], now: number): Snapshot {
  const today = localDate(new Date(now));
  const open = items.filter((i) => !i.checked && !i.parent);
  const listOpen: Record<string, string[]> = {};
  for (const i of open) (listOpen[i.list] ??= []).push(i.id);
  return {
    todayOpen: open.filter((i) => i.due && i.due <= today).map((i) => i.id),
    listOpen,
    checked: new Set(items.filter((i) => i.checked).map((i) => i.id)),
  };
}

export type Cheer = { kind: "today" } | { kind: "list"; listId: string };

/**
 * What to celebrate between two snapshots. Only when the open tasks were really checked off
 * (not when they vanished, e.g. on sign-out or a list being deleted).
 */
export function toCelebrate(prev: Snapshot | null, cur: Snapshot, memo: CelebrateMemo, today: string): Cheer[] {
  if (!prev) return [];
  const m = memo.date === today ? memo : { date: today, today: false, lists: [] };
  const allDone = (ids: string[]) => ids.length > 0 && ids.every((id) => cur.checked.has(id));
  const out: Cheer[] = [];
  for (const [listId, ids] of Object.entries(prev.listOpen)) {
    if (!cur.listOpen[listId]?.length && allDone(ids) && !m.lists.includes(listId)) out.push({ kind: "list", listId });
  }
  // A whole list done is the bigger news; don't also cheer for "today" in the same moment.
  if (!out.length && !m.today && !cur.todayOpen.length && allDone(prev.todayOpen)) out.push({ kind: "today" });
  return out;
}

export function remember(memo: CelebrateMemo, c: Cheer, today: string): CelebrateMemo {
  const m = memo.date === today ? { ...memo, lists: [...memo.lists] } : { date: today, today: false, lists: [] };
  if (c.kind === "today") m.today = true;
  else m.lists.push(c.listId);
  return m;
}
