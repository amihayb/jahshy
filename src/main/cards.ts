// Reminder cards: a small window above the tray with Jahshy, like Nibbi's cards.
import { BrowserWindow, ipcMain, screen } from "electron";
import type { CardAction, CardData, Item, List, Mood } from "../shared/types";
import { log } from "./log";
import { dueReminders, reminderKey } from "./reminders";
import { dueLabel, localDate } from "./view";

const CARD_W = 400;
const CARD_H = 172;
const MARGIN = 16;
const NAG_AFTER_MS = 2 * 60_000;
export const SNOOZE_MS = 10 * 60_000;

/** A card that isn't a task reminder: focus mode's "round done" / "break over", self-care. */
export interface CustomCard {
  /** One card per tag at a time ("focus", "selfcare"). */
  tag: string;
  title: string;
  meta: string;
  line: string;
  pose: string;
  buttons: CardData["buttons"];
  onAct(a: string): void;
  /** Shows even while cards are held (full screen, a call): a meeting heads-up can't wait. */
  urgent?: boolean;
}

type Shown = { mode: "remind"; item: Item } | { mode: "missed"; items: Item[] } | { mode: "custom"; card: CustomCard };

export interface CardDeps {
  bg: string;
  preload: string;
  page: string;
  icon: string;
  lists(): List[];
  items(): Item[];
  /** Ready to show reminders (signed in and loaded, or sample tasks). */
  live(): boolean;
  seen(): string[];
  markSeen(keys: string[]): void;
  /** When Jahshy last ran (0 = never). */
  lastAlive(): number;
  sound(): boolean;
  poseUrl(m: Mood | "remind" | string): string;
  /** Don't disturb / pause: new cards wait (the one on screen stays). */
  held(): boolean;
  line(key: string): string;
  /** The panel's window, to keep the card from covering it. */
  panel(): BrowserWindow | null;
  /** Jahshy's corner on the desktop (null when he's off), to keep the card next to him. */
  companion(): Electron.Rectangle | null;
  done(id: string): void;
  snooze(id: string, until: number): void;
  open(id: string | null): void;
  /** A card just came up on screen (any kind). */
  popped?(): void;
}

export class Cards {
  private win: BrowserWindow | null = null;
  private queue: Shown[] = [];
  private current: Shown | null = null;
  private startedAt = Date.now();
  private since: number;
  private missedChecked = false;

  constructor(private d: CardDeps) {
    // Never ran before: don't dig up old reminders, only ones from the last 10 minutes.
    this.since = d.lastAlive() || this.startedAt - 10 * 60_000;
    ipcMain.on("card:ready", () => this.push());
    ipcMain.on("card:act", (_e, a: CardAction) => this.act(a));
  }

  /** Called every few seconds and after every data change. */
  check(): void {
    // Cards held back (don't disturb, pause) come out once that's over.
    if (!this.current && this.queue.length && !this.d.held()) this.next();
    if (!this.d.live()) return;
    const now = Date.now();
    this.closeIfStale();
    const seen = new Set(this.d.seen());
    const plan = dueReminders(this.d.items(), now, seen, this.since, this.startedAt);
    const keys: string[] = [];
    if (!this.missedChecked) {
      this.missedChecked = true;
      if (plan.missed.length) {
        this.queue.push({ mode: "missed", items: plan.missed });
        keys.push(...plan.missed.map(reminderKey));
      }
    }
    for (const it of plan.now) {
      this.queue.push({ mode: "remind", item: it });
      keys.push(reminderKey(it));
    }
    if (keys.length) {
      log(`cards: ${keys.length} reminder(s) due`);
      this.d.markSeen(keys);
    }
    if (!this.current) {
      if (!this.d.held()) this.next();
    } else if (keys.length) this.push(); // "+N more"
  }

  /**
   * Show a custom card. `first`: right away (a reminder on screen waits behind it), else after the others.
   * Replaces an earlier card with the same tag. Waits while cards are held.
   */
  showCustom(card: CustomCard, first: boolean): void {
    const same = (s: Shown | null) => s?.mode === "custom" && s.card.tag === card.tag;
    this.queue = this.queue.filter((s) => !same(s));
    const entry: Shown = { mode: "custom", card };
    const held = this.d.held() && !card.urgent;
    if (same(this.current)) {
      this.current = entry;
      this.show();
    } else if (first && this.current && !held) {
      this.queue.unshift(this.current);
      this.current = entry;
      this.show();
    } else {
      if (first) this.queue.unshift(entry);
      else this.queue.push(entry);
      if (!this.current && !held) this.next();
      else this.push(); // "+N more"
    }
  }

  /** A custom card no longer applies (focus stopped elsewhere): it goes away. */
  dropCustom(tag: string): void {
    const same = (s: Shown | null) => s?.mode === "custom" && s.card.tag === tag;
    this.queue = this.queue.filter((s) => !same(s));
    if (same(this.current)) this.next();
  }

  /** Is a card with this tag on screen or waiting? */
  hasCustom(tag: string): boolean {
    return [this.current, ...this.queue].some((s) => s?.mode === "custom" && s.card.tag === tag);
  }

  /** The task was done or changed elsewhere (phone, web, panel): its card goes away. */
  private closeIfStale(): void {
    const c = this.current;
    if (!c || c.mode !== "remind") return;
    const now = this.d.items().find((i) => i.id === c.item.id);
    if (!now || now.checked || now.remindAt !== c.item.remindAt) this.next();
  }

  private next(): void {
    // While held, only an urgent card (meeting heads-up) comes out.
    const i = this.d.held() ? this.queue.findIndex((s) => s.mode === "custom" && !!s.card.urgent) : 0;
    this.current = i >= 0 ? (this.queue.splice(i, 1)[0] ?? null) : null;
    if (!this.current) {
      this.win?.destroy();
      this.win = null;
      return;
    }
    this.show();
  }

  private bounds(): Electron.Rectangle {
    const wa = screen.getPrimaryDisplay().workArea;
    let x = wa.x + wa.width - CARD_W - MARGIN;
    const y = wa.y + wa.height - CARD_H - MARGIN;
    // Next to Jahshy and the panel instead of on top of them.
    const p = this.d.panel();
    const away: Electron.Rectangle[] = [];
    const c = this.d.companion();
    if (c) away.push(c);
    if (p && !p.isDestroyed() && p.isVisible() && !p.isMinimized()) away.push(p.getBounds());
    for (let pass = 0; pass < 2; pass++) {
      for (const b of away) {
        const overlaps = x < b.x + b.width && x + CARD_W > b.x && y < b.y + b.height && y + CARD_H > b.y;
        if (overlaps) x = Math.max(wa.x + MARGIN, b.x - CARD_W - 8);
      }
    }
    return { x, y, width: CARD_W, height: CARD_H };
  }

  private show(): void {
    this.d.popped?.();
    if (this.win && !this.win.isDestroyed()) {
      this.push();
      this.win.showInactive();
      return;
    }
    this.win = new BrowserWindow({
      ...this.bounds(),
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: this.d.bg,
      title: "Jahshy · Reminder",
      icon: this.d.icon,
      webPreferences: { preload: this.d.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.win.setAlwaysOnTop(true, "screen-saver");
    this.win.on("closed", () => (this.win = null));
    this.win.loadFile(this.d.page);
    this.win.webContents.once("did-finish-load", () => {
      this.push();
      this.win?.showInactive(); // don't steal focus from what you're typing
    });
  }

  private data(): CardData | null {
    const c = this.current;
    if (!c) return null;
    const lists = this.d.lists();
    const base = {
      pose: this.d.poseUrl("remind"),
      nagPose: this.d.poseUrl("nag"),
      nagLine: this.d.line("remindNag"),
      nagAfterMs: NAG_AFTER_MS,
      more: this.queue.length,
      sound: this.d.sound(),
    };
    if (c.mode === "custom") {
      const f = c.card;
      return { ...base, mode: "focus", id: `${f.tag}:${f.title}`, title: f.title, listName: "", emoji: "", accent: "#4FC3B5", meta: f.meta, line: f.line, pose: this.d.poseUrl(f.pose), nagAfterMs: 0, items: [], buttons: f.buttons };
    }
    if (c.mode === "missed") {
      const name = (id: string) => lists.find((l) => l.id === id)?.name ?? "";
      return { ...base, mode: "missed", id: "missed", title: "", listName: "", emoji: "", accent: "#4FC3B5", meta: "", line: this.d.line("missed"), items: c.items.map((i) => ({ title: i.title, list: name(i.list) })) };
    }
    const it = c.item;
    const l = lists.find((x) => x.id === it.list);
    const due = dueLabel(it.due, localDate(new Date()));
    return {
      ...base,
      mode: "remind",
      id: reminderKey(it),
      title: it.title,
      listName: l?.name ?? "",
      emoji: l?.emoji ?? "",
      accent: l?.accent ?? "#4FC3B5",
      meta: due.label ? `Due ${due.label}` : "",
      line: this.d.line("remind"),
      items: [],
    };
  }

  private push(): void {
    const d = this.data();
    if (d && this.win && !this.win.isDestroyed()) this.win.webContents.send("card:data", d);
  }

  private act(a: CardAction): void {
    const c = this.current;
    if (!c) return;
    // Move on first: the action changes the task, which would otherwise close the next card too.
    this.next();
    if (c.mode === "remind") {
      if (a === "done") this.d.done(c.item.id);
      if (a === "snooze") this.d.snooze(c.item.id, Date.now() + SNOOZE_MS);
      if (a === "open") this.d.open(c.item.id);
    } else if (c.mode === "custom") c.card.onAct(a);
    else if (a === "open") this.d.open(null);
  }
}
