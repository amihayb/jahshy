// Self-care reminders (water, breathe, move, mindful, meditate): the scheduler from Nibbi, plus quiet hours and pause.
// Pure (no Electron), tested in test/selfcare.test.ts. Time only counts while you're at the PC and not paused.

export type SelfCare = "water" | "breathe" | "mindful" | "meditate" | "move";
export const SELF_CARE: SelfCare[] = ["water", "move", "mindful", "breathe", "meditate"];
export type Action = "completed" | "snoozed" | "dismissed";

/** ms of active time between reminders, per type. */
export type Intervals = Record<SelfCare, number>;

export interface SchedulerConfig {
  intervals: Intervals;
  /** First reminder of each type comes after this much active time (spreads them out). */
  initialDelays: Intervals;
  /** Minimum time between two cards, in ms (wall-clock). */
  spacingMs: number;
}

export interface DueReminder {
  id: number;
  type: SelfCare;
}

/** Higher number = shown first when several are due. */
const PRIORITY: Record<SelfCare, number> = { meditate: 5, move: 4, breathe: 3, mindful: 2, water: 1 };

export interface PresenceState {
  away: boolean; // idle past the threshold, or locked
  busy: boolean; // full screen, call, focus, quiet hours: cards wait
}

export class Scheduler {
  private remaining: Record<SelfCare, number>;
  private due = new Set<SelfCare>();
  private showing: DueReminder | null = null;
  private lastCardClosedAt = -Infinity;
  private nextId = 1;
  /** Types switched off: their timers stop and they never show. */
  private off: (type: SelfCare) => boolean = () => false;

  constructor(private cfg: SchedulerConfig) {
    this.remaining = { ...cfg.initialDelays };
  }

  setConfig(cfg: SchedulerConfig): void {
    // Keep progress: cap each remaining time at the new interval.
    for (const t of SELF_CARE) this.remaining[t] = Math.min(this.remaining[t], cfg.intervals[t]);
    this.cfg = cfg;
  }

  setOff(fn: (type: SelfCare) => boolean): void {
    this.off = fn;
  }

  get current(): DueReminder | null {
    return this.showing;
  }

  /** Remaining active ms until each type is due (0 when already due). */
  get timers(): Record<SelfCare, number> {
    return { ...this.remaining };
  }

  /**
   * Advance time. Returns a reminder to show now, or null.
   * `dtMs` is the wall time since the last tick; it only counts when present and not paused.
   */
  tick(dtMs: number, nowWallMs: number, presence: PresenceState & { paused: boolean }): DueReminder | null {
    if (!presence.paused && !presence.away) {
      for (const t of SELF_CARE) {
        // A reminder whose card is on screen doesn't count down: its timer restarts when you answer.
        if (this.due.has(t) || this.showing?.type === t || this.off(t)) continue;
        this.remaining[t] -= dtMs;
        if (this.remaining[t] <= 0) {
          this.remaining[t] = 0;
          this.due.add(t);
        }
      }
    }
    for (const t of [...this.due]) if (this.off(t)) this.due.delete(t);

    if (this.showing || presence.paused || presence.away || presence.busy) return null;
    if (nowWallMs - this.lastCardClosedAt < this.cfg.spacingMs) return null;
    if (this.due.size === 0) return null;

    const type = [...this.due].sort((a, b) => PRIORITY[b] - PRIORITY[a])[0];
    this.due.delete(type);
    const reminder: DueReminder = { id: this.nextId++, type };
    this.showing = reminder;
    return reminder;
  }

  /** You answered the card that's showing (or it went away). */
  resolve(id: number, action: Action, nowWallMs: number, snoozeMs = 10 * 60_000): void {
    const r = this.showing;
    if (!r || r.id !== id) return;
    this.showing = null;
    this.lastCardClosedAt = nowWallMs;
    this.due.delete(r.type);
    this.remaining[r.type] = action === "snoozed" ? snoozeMs : this.cfg.intervals[r.type];
  }

  /** Make a type due right away (tray "remind me now" / testing). */
  triggerNow(type: SelfCare): void {
    this.remaining[type] = 0;
    this.due.add(type);
    this.lastCardClosedAt = -Infinity;
  }
}

const MIN = 60_000;

export const NORMAL_CONFIG: SchedulerConfig = {
  // Water every 30 min, move and mindfulness every hour, breathing every 3 h, meditation every 4 h.
  intervals: { water: 30 * MIN, move: 60 * MIN, mindful: 60 * MIN, breathe: 180 * MIN, meditate: 240 * MIN },
  // First reminders are staggered so they don't all arrive together.
  initialDelays: { water: 30 * MIN, move: 45 * MIN, mindful: 15 * MIN, breathe: 100 * MIN, meditate: 200 * MIN },
  spacingMs: 5 * MIN,
};

/** Fast timers so you can try everything in a few minutes. */
export const TEST_CONFIG: SchedulerConfig = {
  intervals: { water: 1 * MIN, move: 1.5 * MIN, mindful: 2 * MIN, breathe: 3 * MIN, meditate: 4 * MIN },
  initialDelays: { water: 0.25 * MIN, move: 0.75 * MIN, mindful: 1 * MIN, breathe: 2 * MIN, meditate: 3 * MIN },
  spacingMs: 15_000,
};

// ---- quiet hours and pause -----------------------------------------------------------------------
const mins = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2])) : -1;
};

/** Inside quiet hours (e.g. 22:00–08:00, may cross midnight)? Bad or equal times = never quiet. */
export function inQuietHours(start: string, end: string, now: number): boolean {
  const s = mins(start);
  const e = mins(end);
  if (s < 0 || e < 0 || s === e) return false;
  const d = new Date(now);
  const t = d.getHours() * 60 + d.getMinutes();
  return s < e ? t >= s && t < e : t >= s || t < e;
}

export type PauseKind = "30m" | "1h" | "tomorrow";

/** When a pause ends. "Until tomorrow" ends when quiet hours end (or 08:00) the next morning. */
export function pauseUntil(kind: PauseKind, now: number, morning = "08:00"): number {
  if (kind === "30m") return now + 30 * MIN;
  if (kind === "1h") return now + 60 * MIN;
  const m = Math.max(0, mins(morning));
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, Math.floor(m / 60), m % 60).getTime();
}

/** What each card says. */
export const SELF_CARE_TEXT: Record<SelfCare, { name: string; title: string; how: string; pose: string }> = {
  water: { name: "Water", title: "Time for a glass of water", how: "A few sips count too. I'll wait.", pose: "water" },
  move: { name: "Move", title: "Stand up and stretch", how: "A minute of moving: shoulders, back, legs. Walk to the window.", pose: "move" },
  mindful: { name: "Look away", title: "Rest your eyes for a moment", how: "Look at something far away and notice three things around you.", pose: "breathe" },
  breathe: { name: "Breathe", title: "Five slow breaths", how: "In for four, out for six. Shoulders down.", pose: "breathe" },
  meditate: { name: "Meditate", title: "Two quiet minutes", how: "Close your eyes and just sit. Thoughts come and go; let them.", pose: "meditate" },
};
