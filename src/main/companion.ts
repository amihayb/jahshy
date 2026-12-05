// Jahshy on the desktop: a small always-on-top window with the figure, always in the bottom-right corner.
// Click: he talks. Double-click: your tasks. Right-click: menu. Drop text on him: it goes to the Inbox note (inbox.ts).
//
// Built so Nibbi's click bug can't happen here: his window is never click-through (no setIgnoreMouseEvents)
// and never non-focusable. Instead it is only as big as he is, and grows for a moment when he talks.
import { BrowserWindow, ipcMain, Menu, screen, type MenuItemConstructorOptions } from "electron";
import type { CompanionState, DropData } from "../shared/types";
import { log } from "./log";

export const COMPANION_SIZE = { w: 132, h: 136 };
const SMALL = COMPANION_SIZE;
const BIG = { w: 300, h: 250 };
/** Gap to the screen edge (right). He stands on the taskbar, so no gap below. */
const EDGE = 6;

export interface CompanionDeps {
  preload: string;
  page: string;
  state(): CompanionState;
  /** Click: something to say. */
  line(): string;
  open(): void;
  menu(): MenuItemConstructorOptions[];
  /** Something dropped on him (shift: as a task). */
  drop(d: DropData, shift: boolean): void;
}

/** His box (the small window) on the primary screen: bottom-right corner. */
export function companionBox(): Electron.Rectangle {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - SMALL.w - EDGE, y: wa.y + wa.height - SMALL.h, width: SMALL.w, height: SMALL.h };
}

export class Companion {
  private win: BrowserWindow | null = null;
  private big = false;
  private away = false;
  private lastKey = "";
  /** What clicking the current speech bubble does (e.g. open the Inbox). */
  private bubbleAction: (() => void) | null = null;

  constructor(private d: CompanionDeps) {
    const mine = (e: Electron.IpcMainEvent) => !!this.win && !this.win.isDestroyed() && e.sender === this.win.webContents;
    ipcMain.on("companion:ready", (e) => mine(e) && this.push(true));
    ipcMain.on("companion:click", (e) => mine(e) && this.say(this.d.line()));
    ipcMain.on("companion:dblclick", (e) => mine(e) && this.d.open());
    ipcMain.on("companion:menu", (e) => {
      if (!mine(e)) return;
      Menu.buildFromTemplate(this.d.menu()).popup({ window: this.win! });
    });
    ipcMain.on("companion:quiet", (e) => {
      if (!mine(e)) return;
      this.bubbleAction = null;
      this.resize(false);
    });
    ipcMain.on("companion:drop", (e, d: DropData, shift: boolean) => {
      if (!mine(e) || !d || typeof d !== "object") return;
      const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200_000) : "");
      const files = Array.isArray(d.files) ? d.files.filter((f) => typeof f === "string").slice(0, 50) : [];
      this.d.drop({ text: str(d.text), html: str(d.html), uriList: str(d.uriList), files }, !!shift);
    });
    ipcMain.on("companion:bubble", (e) => {
      if (!mine(e)) return;
      const act = this.bubbleAction;
      this.bubbleAction = null;
      act?.();
    });
    // Screen size or taskbar changed: back to the corner.
    const replace = () => this.place();
    screen.on("display-metrics-changed", replace);
    screen.on("display-added", replace);
    screen.on("display-removed", replace);
  }

  get on(): boolean {
    return !!this.win && !this.win.isDestroyed();
  }

  /** Show or hide him (the setting). */
  set(on: boolean): void {
    if (on && !this.win) this.create();
    if (!on && this.win) {
      if (!this.win.isDestroyed()) this.win.destroy();
      this.win = null;
    }
  }

  /** The panel or a card stands in his corner: he steps away until it's gone. */
  setAway(away: boolean): void {
    if (!this.win || this.win.isDestroyed() || away === this.away) return;
    this.away = away;
    if (away) this.win.hide();
    else {
      this.place();
      this.win.showInactive();
    }
  }

  /** Send his state (pose, focus timer) when it changed. */
  push(force = false): void {
    if (!this.win || this.win.isDestroyed()) return;
    const s = this.d.state();
    const key = JSON.stringify(s);
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    this.win.webContents.send("companion:state", s);
  }

  /** onClick: what clicking the bubble does (else it just closes). */
  say(text: string, onClick?: () => void): void {
    if (!text || !this.win || this.win.isDestroyed() || !this.win.isVisible()) return;
    this.bubbleAction = onClick ?? null;
    this.resize(true);
    this.win.webContents.send("companion:say", text);
  }

  cheer(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send("companion:cheer");
  }

  // ---- window -------------------------------------------------------------------------------
  private create(): void {
    const b = companionBox();
    this.win = new BrowserWindow({
      ...b,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      movable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "Jahshy",
      webPreferences: { preload: this.d.preload, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    this.big = false;
    this.away = false;
    this.win.setAlwaysOnTop(true, "floating");
    this.win.on("closed", () => (this.win = null));
    this.win.loadFile(this.d.page);
    this.win.once("ready-to-show", () => {
      if (!this.away) this.win?.showInactive(); // never steal focus from what you're doing
    });
    log("companion: on");
  }

  /** In the corner, small or big (big: the bubble above him, the window kept on screen). */
  private place(): void {
    if (!this.win || this.win.isDestroyed()) return;
    const box = companionBox();
    if (!this.big) {
      this.win.setBounds(box);
      this.win.webContents.send("companion:big", false, 0);
      return;
    }
    const wa = screen.getPrimaryDisplay().workArea;
    const x = Math.min(Math.max(box.x - Math.round((BIG.w - SMALL.w) / 2), wa.x), wa.x + wa.width - BIG.w);
    const y = box.y - (BIG.h - SMALL.h);
    this.win.setBounds({ x, y, width: BIG.w, height: BIG.h });
    this.win.webContents.send("companion:big", true, box.x - x);
  }

  /** Grow for the speech bubble (he stays put), shrink after. */
  private resize(big: boolean): void {
    if (big === this.big) return;
    this.big = big;
    this.place();
  }
}
