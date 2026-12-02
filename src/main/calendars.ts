// Google Calendar feeds (secret iCal links). The links are like passwords: kept encrypted with
// Windows' data protection (safeStorage) in calendars.bin, never logged, never sent to a window.
import { app, net, safeStorage } from "electron";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";
import { parseIcs, type CalEvent } from "./calendar-logic";
import type { FeedInfo } from "../shared/types";

interface Feed {
  id: string;
  name: string;
  url: string;
}

interface FeedState {
  ok: boolean;
  error: string;
  count: number;
}

const SYNC_MS = 15 * 60_000;
const file = () => join(app.getPath("userData"), "calendars.bin");

/** A Google "secret address in iCal format", or another https .ics link. */
export function validFeedUrl(raw: string): string | null {
  let u = raw.trim();
  if (u.startsWith("webcal://")) u = "https://" + u.slice(9);
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    if (url.hostname === "calendar.google.com" && !url.pathname.includes("/ical/")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export class Calendars {
  private feeds: Feed[] = [];
  private state = new Map<string, FeedState>();
  private events: CalEvent[] = [];
  private syncedAt = 0;
  private syncing = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(private changed: () => void) {
    this.load();
  }

  start(): void {
    void this.sync();
    this.timer = setInterval(() => void this.sync(), SYNC_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  all(): CalEvent[] {
    return this.events;
  }

  info(): { feeds: FeedInfo[]; syncedAt: number; syncing: boolean; secure: boolean } {
    return {
      feeds: this.feeds.map((f) => {
        const s = this.state.get(f.id);
        return { id: f.id, name: f.name, ok: s?.ok ?? false, error: s?.error ?? "", count: s?.count ?? 0, pending: !s };
      }),
      syncedAt: this.syncedAt,
      syncing: this.syncing,
      secure: safeStorage.isEncryptionAvailable(),
    };
  }

  /** Returns an error message, or "" when the feed was added. */
  add(name: string, rawUrl: string): string {
    const url = validFeedUrl(rawUrl);
    if (!url) return "That doesn't look like a calendar link. In Google Calendar use “Secret address in iCal format”.";
    if (!safeStorage.isEncryptionAvailable()) return "Windows can't encrypt the link on this PC, so Jahshy won't store it.";
    if (this.feeds.some((f) => f.url === url)) return "That calendar is already here.";
    this.feeds.push({ id: randomUUID(), name: name.trim().slice(0, 60) || "Calendar", url });
    this.save();
    void this.sync();
    return "";
  }

  remove(id: string): void {
    this.feeds = this.feeds.filter((f) => f.id !== id);
    this.state.delete(id);
    this.save();
    void this.sync();
  }

  async sync(): Promise<void> {
    if (this.syncing) return;
    this.syncing = true;
    this.changed();
    const now = new Date();
    // From two months back to a year ahead: enough for the month view.
    const from = new Date(now.getFullYear(), now.getMonth() - 2, 1).getTime();
    const to = new Date(now.getFullYear() + 1, now.getMonth() + 1, 1).getTime();
    const all: CalEvent[] = [];
    for (const f of this.feeds) {
      try {
        const res = await net.fetch(f.url, { headers: { Accept: "text/calendar" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const evs = parseIcs(await res.text(), from, to).map((e) => ({ ...e, key: `${f.id}:${e.key}` }));
        all.push(...evs);
        this.state.set(f.id, { ok: true, error: "", count: evs.length });
      } catch (e) {
        // Only the feed's name in the log, never its link.
        const msg = (e as Error).message.replace(/https?:\/\/\S+/g, "<link>");
        log(`calendar "${f.name}": sync failed`, msg);
        this.state.set(f.id, { ok: false, error: msg.includes("HTTP 404") ? "Link not found (was it reset?)" : "Couldn't load it", count: 0 });
        // Keep this feed's previous events while offline.
        all.push(...this.events.filter((x) => x.key.startsWith(f.id + ":")));
      }
    }
    this.events = all.sort((a, b) => a.start - b.start);
    this.syncedAt = Date.now();
    this.syncing = false;
    this.changed();
  }

  private load(): void {
    try {
      if (!existsSync(file()) || !safeStorage.isEncryptionAvailable()) return;
      const list = JSON.parse(safeStorage.decryptString(readFileSync(file())));
      if (Array.isArray(list)) this.feeds = list.filter((f) => f && typeof f.url === "string" && typeof f.id === "string");
    } catch (e) {
      log("calendars: saved feeds unreadable", (e as Error).message);
    }
  }

  private save(): void {
    try {
      writeFileSync(file(), safeStorage.encryptString(JSON.stringify(this.feeds)));
    } catch (e) {
      log("calendars: save failed", (e as Error).message);
    }
  }
}
