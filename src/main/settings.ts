// Settings: %APPDATA%\Jahshy\settings.json
import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";

export interface Bounds { x: number; y: number; width: number; height: number }

export interface Settings {
  startWithWindows: boolean;
  soundOn: boolean;
  /** The one list the panel shows. "" = the list called "Tasks", else the first. */
  listId: string;
  panelBounds: Bounds | null;
}

export const DEFAULT_SETTINGS: Settings = {
  startWithWindows: true,
  soundOn: true,
  listId: "",
  panelBounds: null,
};

const file = () => join(app.getPath("userData"), "settings.json");

export function loadSettings(): Settings {
  try {
    if (existsSync(file())) return { ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(file(), "utf8")) };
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
