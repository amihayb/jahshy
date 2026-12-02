// Jahshy's lines (content/lines.json). Pure, unit-tested.
import type { Mood } from "../shared/types";
import { moodFor, type Look } from "./view";

export type Lines = Record<string, string[]>;

export function fill(t: string, vars: Record<string, string | number>): string {
  return t.replace(/\{(\w+)\}/g, (_m, k) => String(vars[k] ?? ""));
}

/** Picks a line for the list state. `seed` keeps the same line until the state changes (no flicker on every refresh). */
export function lookFor(lines: Lines, s: { open: number; late: number; today: number; total: number }, seed: number, happy: boolean): Look {
  let mood: Mood = moodFor(s);
  let key: string = mood;
  if (happy && mood !== "done") {
    mood = "happy";
    key = "happy";
  } else if (mood === "idle" && s.today > 0) key = "today";
  const pool = lines[key]?.length ? lines[key] : lines.idle ?? [""];
  const line = pool[Math.abs(seed) % pool.length];
  return { mood, line: fill(line, s) };
}
