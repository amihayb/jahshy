// When to show reminder cards. Pure, unit-tested (test/reminders.test.ts).
// A reminder is due when its time (remindAt) has come, the task is still open, and this PC hasn't shown
// that exact reminder yet. Reminders that came while Jahshy wasn't running are shown once, together.
import type { Item } from "../shared/types";

/** Reminders older than this are not shown any more (the phone had them). */
export const MAX_AGE_MS = 12 * 3600_000;
/** A reminder that came less than this before start is still shown as a normal card. */
export const FRESH_MS = 2 * 60_000;

export const reminderKey = (i: { id: string; remindAt?: number | null }) => `${i.id}@${i.remindAt}`;

export interface DuePlan {
  /** Show as cards, oldest first. */
  now: Item[];
  /** Came while Jahshy wasn't running: one summary card. */
  missed: Item[];
}

/**
 * @param seen  reminder keys already shown on this PC
 * @param since when Jahshy last ran (0 = never): anything due before it was handled then
 * @param startedAt when this run started
 */
export function dueReminders(items: Item[], now: number, seen: Set<string>, since: number, startedAt: number): DuePlan {
  const due = items
    .filter((i) => !i.checked && i.remindAt && i.remindAt <= now && i.remindAt > now - MAX_AGE_MS && i.remindAt > since && !seen.has(reminderKey(i)))
    .sort((a, b) => a.remindAt! - b.remindAt!);
  const missed = due.filter((i) => i.remindAt! < startedAt - FRESH_MS);
  return { now: due.filter((i) => !missed.includes(i)), missed };
}

/** Keeps the seen list short: only keys for reminders that could still come up. */
export function pruneSeen(seen: string[], now: number): string[] {
  return seen.filter((k) => Number(k.split("@").pop()) > now - MAX_AGE_MS).slice(-500);
}
