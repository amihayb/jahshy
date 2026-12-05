// Self-care reminders (water, breathe, move, mindful, meditate), plus quiet hours and pause.
// Pure (no Electron), tested in test/selfcare.test.ts. Time only counts while you're at the PC and not paused.
// One timer for all of them: a card every random 20-40 min of PC time, rotating through the types you have on.

export type SelfCare = "water" | "breathe" | "mindful" | "meditate" | "move";
export const SELF_CARE: SelfCare[] = ["water", "move", "mindful", "breathe", "meditate"];
export type Action = "completed" | "snoozed" | "dismissed";

export interface SchedulerConfig {
  /** Active time until the next card: random between these (ms). */
  minGapMs: number;
  maxGapMs: number;
  /** Minimum wall time after a card closes before the next one. */
  spacingMs: number;
  /** Once any card pops (self-care, a task reminder, focus), no self-care card pops for this long (wall ms). */
  popGapMs: number;
}

export interface DueReminder {
  id: number;
  type: SelfCare;
}

/** How often each type comes up in the rotation (water most, meditate least). */
export const WEIGHTS: Record<SelfCare, number> = { water: 4, move: 3, mindful: 3, breathe: 2, meditate: 1 };

export interface PresenceState {
  away: boolean; // idle past the threshold, or locked
  busy: boolean; // full screen, call, focus, quiet hours: cards wait
}

export class Scheduler {
  /** Active ms until the next card. */
  private remaining: number;
  private due = false;
  /** A snoozed type comes back as itself. */
  private comeBack: SelfCare | null = null;
  /** "Remind me now" from the tray. */
  private forced: SelfCare | null = null;
  private last: SelfCare | null = null;
  private showing: DueReminder | null = null;
  private lastCardClosedAt = -Infinity;
  private lastPopAt = -Infinity;
  private nextId = 1;
  /** Types switched off: they never show. */
  private off: (type: SelfCare) => boolean = () => false;

  constructor(
    private cfg: SchedulerConfig,
    private rand: () => number = Math.random,
  ) {
    this.remaining = this.randomGap();
  }

  private randomGap(): number {
    return this.cfg.minGapMs + this.rand() * (this.cfg.maxGapMs - this.cfg.minGapMs);
  }

  setConfig(cfg: SchedulerConfig): void {
    this.cfg = cfg;
    this.remaining = Math.min(this.remaining, cfg.maxGapMs);
  }

  setOff(fn: (type: SelfCare) => boolean): void {
    this.off = fn;
  }

  /** Some card just popped up (a task reminder, focus, self-care): self-care waits popGapMs after it. */
  notePop(nowWallMs: number): void {
    this.lastPopAt = nowWallMs;
  }

  get current(): DueReminder | null {
    return this.showing;
  }

  /** Active ms until the next card (0 when one is waiting to show). */
  get timeLeft(): number {
    return this.due ? 0 : this.remaining;
  }

  /** Pick the next type: weighted random among the types that are on, not the same as last time. */
  private pick(): SelfCare | null {
    let pool = SELF_CARE.filter((t) => !this.off(t));
    if (pool.length > 1) pool = pool.filter((t) => t !== this.last);
    if (!pool.length) return null;
    const total = pool.reduce((n, t) => n + WEIGHTS[t], 0);
    let r = this.rand() * total;
    for (const t of pool) {
      r -= WEIGHTS[t];
      if (r < 0) return t;
    }
    return pool[pool.length - 1];
  }

  /**
   * Advance time. Returns a reminder to show now, or null.
   * `dtMs` is the wall time since the last tick; it only counts when present and not paused.
   */
  tick(dtMs: number, nowWallMs: number, presence: PresenceState & { paused: boolean }): DueReminder | null {
    if (!presence.paused && !presence.away && !this.showing && !this.due) {
      this.remaining -= dtMs;
      if (this.remaining <= 0) {
        this.remaining = 0;
        this.due = true;
      }
    }
    if (this.comeBack && this.off(this.comeBack)) this.comeBack = null;
    if (this.forced && this.off(this.forced)) this.forced = null;

    if (this.showing || presence.paused || presence.away || presence.busy) return null;
    let type: SelfCare | null = null;
    if (this.forced) {
      type = this.forced;
      this.forced = null;
    } else {
      if (!this.due) return null;
      if (nowWallMs - this.lastCardClosedAt < this.cfg.spacingMs) return null;
      if (nowWallMs - this.lastPopAt < this.cfg.popGapMs) return null;
      type = this.comeBack ?? this.pick();
      if (!type) return null; // everything switched off: stays due
      this.due = false;
      this.comeBack = null;
    }
    const reminder: DueReminder = { id: this.nextId++, type };
    this.showing = reminder;
    this.lastPopAt = nowWallMs;
    return reminder;
  }

  /** You answered the card that's showing (or it went away). */
  resolve(id: number, action: Action, nowWallMs: number, snoozeMs = 10 * 60_000): void {
    const r = this.showing;
    if (!r || r.id !== id) return;
    this.showing = null;
    this.lastCardClosedAt = nowWallMs;
    this.due = false;
    if (action === "snoozed") {
      this.comeBack = r.type;
      this.remaining = snoozeMs;
    } else {
      this.last = r.type;
      this.remaining = this.randomGap();
    }
  }

  /** Show this type right away (tray "remind me now" / testing). */
  triggerNow(type: SelfCare): void {
    this.forced = type;
  }
}

const MIN = 60_000;

export const NORMAL_CONFIG: SchedulerConfig = {
  minGapMs: 20 * MIN,
  maxGapMs: 40 * MIN,
  spacingMs: 5 * MIN,
  popGapMs: 20 * MIN,
};

/** Fast timers so you can try everything in a few minutes. */
export const TEST_CONFIG: SchedulerConfig = {
  minGapMs: 0.5 * MIN,
  maxGapMs: 1 * MIN,
  spacingMs: 10_000,
  popGapMs: 20_000,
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
