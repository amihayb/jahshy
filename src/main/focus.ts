// Focus mode (Pomodoro) as a tiny state machine. From Nibbi; adds "focus on this task". Pure, tested in test/focus.test.ts.

export interface FocusPreset {
  focus: number; // minutes
  rest: number;
  /** Every 4th break is this long (classic Pomodoro); 0 = same as `rest`. */
  longRest: number;
}

export const FOCUS_PRESETS: Record<string, FocusPreset> = {
  "25/5": { focus: 25, rest: 5, longRest: 15 },
  "50/10": { focus: 50, rest: 10, longRest: 0 },
  "90/15": { focus: 90, rest: 15, longRest: 0 },
};

/** Test mode: minutes become seconds-ish so a whole round takes a minute. */
export const TEST_SCALE = 1 / 30;

export interface FocusState {
  preset: string;
  phase: "focus" | "break";
  round: number; // 1-based focus round
  startedAt: number;
  endsAt: number;
  /** The task you focus on, if any. */
  taskId: string | null;
  taskTitle: string;
  /** 1 normally; TEST_SCALE in test mode. */
  scale: number;
  /** The break is over and Jahshy waits for you. */
  waiting?: boolean;
}

export function startFocus(preset: string, now: number, task: { id: string; title: string } | null = null, round = 1, scale = 1): FocusState {
  const key = FOCUS_PRESETS[preset] ? preset : "25/5";
  const p = FOCUS_PRESETS[key];
  return { preset: key, phase: "focus", round, startedAt: now, endsAt: now + p.focus * 60_000 * scale, taskId: task?.id ?? null, taskTitle: task?.title ?? "", scale };
}

export function breakMinutes(s: FocusState): number {
  const p = FOCUS_PRESETS[s.preset];
  return p.longRest && s.round % 4 === 0 ? p.longRest : p.rest;
}

/** Focus ended: go on a break. */
export function toBreak(s: FocusState, now: number): FocusState {
  return { ...s, phase: "break", startedAt: now, endsAt: now + breakMinutes(s) * 60_000 * s.scale };
}

/** Break ended (and you said yes): next focus round, same task. */
export function nextRound(s: FocusState, now: number): FocusState {
  return startFocus(s.preset, now, s.taskId ? { id: s.taskId, title: s.taskTitle } : null, s.round + 1, s.scale);
}

export function remainingLabel(s: FocusState, now: number): string {
  const sec = Math.max(0, Math.ceil((s.endsAt - now) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** 0..1 of the current phase done. */
export function progress(s: FocusState, now: number): number {
  const total = s.endsAt - s.startedAt;
  return total > 0 ? Math.min(1, Math.max(0, (now - s.startedAt) / total)) : 1;
}
