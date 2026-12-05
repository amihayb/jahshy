// Settings: %APPDATA%\Jahshy\settings.json
import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";
import type { FocusInfo } from "../shared/types";
import type { CelebrateMemo } from "./celebrate-logic";
import type { SelfCare } from "./selfcare";

export interface Bounds { x: number; y: number; width: number; height: number }

export interface Settings {
  startWithWindows: boolean;
  soundOn: boolean;
  /** The one list the panel shows. "" = the list called "Tasks", else the first. */
  listId: string;
  panelBounds: Bounds | null;
  /** The list on the dashboard's Tasks page ("" = same rule as listId). */
  dashListId: string;
  dashBounds: Bounds | null;
  /** Reminders already shown on this PC ("itemId@time"). */
  seenReminders: string[];
  /** Last time Jahshy was running (ms), to find reminders missed while it was off. */
  lastAlive: number;
  /** Jahshy on the desktop. */
  companionOn: boolean;
  /** Focus mode running (kept across restarts). */
  focus: (FocusInfo & { scale: number }) | null;
  focusPreset: string;
  celebrateOn: boolean;
  celebrated: CelebrateMemo;
  /** Fast timers for trying things out (focus rounds of ~1 minute, self-care every minute or two). */
  testMode: boolean;
  /** Self-care reminders: master switch and each type. */
  selfCareOn: boolean;
  selfCare: Record<SelfCare, boolean>;
  /** Don't disturb: hold cards while a full-screen app runs / during calls (mic or camera on). */
  dndFullscreen: boolean;
  dndCalls: boolean;
  /** Quiet hours: no self-care cards (task reminders you set still come). */
  quietOn: boolean;
  quietStart: string;
  quietEnd: string;
  /** Pause everything until this time (ms), 0 = not paused. */
  pausedUntil: number;
  /** The panel shows tasks or one note, and which note. */
  panelMode: "tasks" | "notes";
  panelNoteId: string;
  /** The note text dropped on Jahshy goes to ("📥 Inbox"; found by its title if this one is gone). */
  inboxNoteId: string;
}

export const DEFAULT_SETTINGS: Settings = {
  startWithWindows: true,
  soundOn: true,
  listId: "",
  panelBounds: null,
  dashListId: "",
  dashBounds: null,
  seenReminders: [],
  lastAlive: 0,
  companionOn: true,
  focus: null,
  focusPreset: "25/5",
  celebrateOn: true,
  celebrated: { date: "", today: false, lists: [] },
  testMode: false,
  selfCareOn: true,
  selfCare: { water: true, move: true, mindful: true, breathe: true, meditate: true },
  dndFullscreen: true,
  dndCalls: true,
  quietOn: true,
  quietStart: "22:00",
  quietEnd: "08:00",
  pausedUntil: 0,
  panelMode: "tasks",
  panelNoteId: "",
  inboxNoteId: "",
};

const file = () => join(app.getPath("userData"), "settings.json");

export function loadSettings(): Settings {
  try {
    if (existsSync(file())) {
      const s = { ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(file(), "utf8")) };
      s.selfCare = { ...DEFAULT_SETTINGS.selfCare, ...s.selfCare };
      return s;
    }
  } catch (e) {
    log("settings: unreadable, using defaults", e);
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    mkdirSync(app.getPath("userData"), { recursive: true });
    writeFileSync(file(), JSON.stringify(s, null, 2));
  } catch (e) {
    log("settings: save failed", e);
  }
}
