// Jahshy main process: tray icon, the small tasks panel, settings, start with Windows.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, shell, Tray } from "electron";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { log } from "./log";
import { loadSettings, saveSettings, type Bounds, type Settings } from "./settings";
import { SampleSource, toItems, toLists, type TaskSource } from "./source";
import { Actions } from "./actions";
import { detailView, WEB_URL } from "./detail";
import { BlistSource } from "./blist";
import { lookFor, type Lines } from "./lines";
import { panelView } from "./view";
import type { Mood, PanelData } from "../shared/types";

// Filled in by build.mjs from google-oauth.json (null when the file is missing: sample tasks).
declare const __GOOGLE_CLIENT__: { clientId: string; clientSecret: string } | null;

const APP_NAME = "Jahshy";
const APP_ID = "com.blaurobotics.jahshy";
const PANEL_W = 440;
const PANEL_H = 600;
const MARGIN = 16;
const HAPPY_MS = 4000;
const BG = "#242424"; // b-list --panel

// ---- crash reporting ---------------------------------------------------------
process.on("uncaughtException", (e) => log("uncaught", e));
process.on("unhandledRejection", (e) => log("unhandled rejection", e));

// Dates as in b-list (dd/mm/yyyy) in date pickers.
app.commandLine.appendSwitch("lang", "en-GB");

// ---- single instance ---------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showPanel());
}

let settings: Settings;
let source: TaskSource;
let actions: Actions;
/** The task open in the details view, or null. */
let detailId: string | null = null;
let lines: Lines = {};
let tray: Tray | null = null;
let panel: BrowserWindow | null = null;
let quitting = false;
let happyUntil = 0;
let happyTimer: NodeJS.Timeout | undefined;

const resourcePath = (...p: string[]) => join(__dirname, "..", ...p);
const poseUrl = (m: Mood) => pathToFileURL(resourcePath("assets", "figure", `figure_${m}.png`)).href;

function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  settings[k] = v;
  saveSettings(settings);
}

// ---- panel data ----------------------------------------------------------------
function currentListId(): string {
  const lists = toLists(source.listDocs());
  if (lists.some((l) => l.id === settings.listId)) return settings.listId;
  return (lists.find((l) => l.name.toLowerCase() === "tasks") ?? lists[0])?.id ?? "";
}

function panelData(): PanelData {
  const now = Date.now();
  const happy = now < happyUntil;
  const conn = source.state();
  const lists = toLists(source.listDocs());
  const d = panelView(
    lists,
    toItems(source.itemDocs()),
    currentListId(),
    now,
    // Same line until the counts change, so it doesn't jump on every refresh.
    (s) => lookFor(lines, s, s.open * 31 + s.late * 7 + s.today * 3 + (happy ? 1 : 0), happy),
    poseUrl,
    { status: source.status(), sample: source.sample, conn, user: source.user() },
  );
  // Not connected: Jahshy says why, in his own words.
  const say: Partial<Record<typeof conn, [Mood, string]>> = {
    signedOut: ["wave", "Hi! I'm Jahshy. Sign in with Google and I'll carry your b-list tasks."],
    signingIn: ["thinking", "Waiting for you in the browser... I'm patient. For a donkey."],
    loading: ["thinking", "Fetching your lists. Trotting as fast as I can."],
    offline: ["sleepy", "No connection. I'll nap and try again in a minute."],
    error: ["sleepy", "Something went wrong. My ears are drooping."],
  };
  // The open task (it may have been deleted meanwhile, on this PC or another device).
  if (detailId) {
    for (const [listId, docs] of source.itemDocs()) {
      const l = lists.find((x) => x.id === listId);
      if (l && docs.has(detailId)) d.detail = detailView(l, docs, detailId, now);
    }
    if (!d.detail) detailId = null;
  }
  const s = say[conn];
  if (s) Object.assign(d, { mood: s[0], pose: poseUrl(s[0]), line: s[1] });
  return d;
}

function pushPanel(): void {
  if (panel && !panel.isDestroyed()) panel.webContents.send("panel:data", panelData());
  refreshTrayTip();
}

// ---- panel window --------------------------------------------------------------
function defaultBounds(): Bounds {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - PANEL_W - MARGIN, y: wa.y + wa.height - PANEL_H - MARGIN, width: PANEL_W, height: PANEL_H };
}

/** The saved position, if it is still on a connected screen. */
function savedBounds(): Bounds | null {
  const b = settings.panelBounds;
  if (!b) return null;
  const onScreen = screen.getAllDisplays().some((d) => {
    const wa = d.workArea;
    return b.x + 60 > wa.x && b.x < wa.x + wa.width - 60 && b.y >= wa.y - 10 && b.y < wa.y + wa.height - 60;
  });
  return onScreen ? b : null;
}

let boundsTimer: NodeJS.Timeout | undefined;
function rememberBounds(): void {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (panel && !panel.isDestroyed()) setSetting("panelBounds", panel.getBounds());
  }, 500);
}

function createPanel(show: boolean): void {
  panel = new BrowserWindow({
    ...(savedBounds() ?? defaultBounds()),
    minWidth: 360,
    minHeight: 420,
    show: false,
    frame: false,
    backgroundColor: BG,
    resizable: true,
    maximizable: false,
    minimizable: true,
    fullscreenable: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    title: `${APP_NAME} · Tasks`,
    icon: resourcePath("assets", "icon.png"),
    webPreferences: { preload: resourcePath("preload", "panel.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  panel.on("moved", rememberBounds);
  panel.on("resized", rememberBounds);
  // X hides to the tray; only Quit really closes.
  panel.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      panel?.hide();
    }
  });
  panel.on("closed", () => (panel = null));
  panel.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  panel.loadFile(resourcePath("renderer", "panel.html"));
  panel.webContents.once("did-finish-load", () => {
    pushPanel();
    if (show) panel?.show();
  });
}

function showPanel(focusAdd = false): void {
  if (!panel || panel.isDestroyed()) createPanel(true);
  else {
    pushPanel();
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
  }
  if (focusAdd) panel?.webContents.send("panel:focusAdd");
}

function togglePanel(): void {
  if (panel && !panel.isDestroyed() && panel.isVisible() && !panel.isMinimized()) panel.hide();
  else showPanel();
}

// ---- IPC from the panel ----------------------------------------------------------
ipcMain.on("panel:ready", () => pushPanel());
ipcMain.on("panel:setList", (_e, id: string) => {
  setSetting("listId", String(id));
  pushPanel();
});
ipcMain.on("panel:check", (_e, id: string, checked: boolean) => {
  if (checked) {
    happyUntil = Date.now() + HAPPY_MS;
    clearTimeout(happyTimer);
    happyTimer = setTimeout(pushPanel, HAPPY_MS + 50);
  }
  actions.check(String(id), !!checked);
});
ipcMain.on("panel:star", (_e, id: string, on: boolean) => actions.star(String(id), !!on));
ipcMain.on("panel:add", (_e, text: string) => actions.add(currentListId(), String(text ?? "")));
ipcMain.on("panel:open", (_e, id: string | null) => {
  detailId = id ? String(id) : null;
  pushPanel();
});
ipcMain.on("panel:setTitle", (_e, id: string, t: string) => actions.setTitle(String(id), String(t ?? "")));
ipcMain.on("panel:setTags", (_e, id: string, tags: string[]) => actions.setTags(String(id), Array.isArray(tags) ? tags.map(String) : []));
ipcMain.on("panel:setParent", (_e, id: string, on: boolean) => actions.setParent(String(id), !!on));
ipcMain.on("panel:setDue", (_e, id: string, due: string | null) => actions.setDue(String(id), due ? String(due) : null));
ipcMain.on("panel:setReminder", (_e, id: string, at: number | null) => actions.setReminder(String(id), typeof at === "number" && at > 0 ? at : null));
ipcMain.on("panel:setRepeat", (_e, id: string, kind: string | null, n: number) => {
  const kinds = ["day", "weekdays", "week", "month", "year", "every"] as const;
  const k = kinds.find((x) => x === kind) ?? null;
  actions.setRepeat(String(id), k, Math.max(1, Math.min(365, Number(n) || 2)));
});
ipcMain.on("panel:setNotes", (_e, id: string, notes: string) => actions.setNotes(String(id), String(notes ?? "")));
ipcMain.on("panel:remove", (_e, id: string) => {
  if (detailId === id) detailId = null;
  actions.remove(String(id));
});
ipcMain.on("panel:addSub", (_e, id: string, text: string) => actions.addSub(String(id), String(text ?? "")));
ipcMain.on("panel:move", (_e, id: string, before: string, after: string) => actions.move(String(id), String(before ?? ""), String(after ?? "")));
ipcMain.on("panel:openWeb", (_e, url?: string) => void shell.openExternal(typeof url === "string" && url.startsWith(WEB_URL) ? url : WEB_URL));
ipcMain.on("panel:close", () => panel?.hide());
ipcMain.on("panel:signIn", () => source.signIn());

// ---- tray --------------------------------------------------------------------------
function applyLoginItem(): void {
  // Only the installed app registers itself; `npm start` would register electron.exe.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, args: ["--hidden"] });
}

function refreshTrayTip(): void {
  if (!tray) return;
  const d = panelData();
  const late = d.lateCount ? ` · ${d.lateCount} overdue` : "";
  tray.setToolTip(`${APP_NAME}\n${d.emoji} ${d.listName}: ${d.openCount} open${late}`);
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: "Open tasks", click: () => showPanel() },
    { label: "Add a task...", click: () => showPanel(true) },
    { label: "Open b-list in the browser", click: () => void shell.openExternal(WEB_URL) },
    { type: "separator" },
    { label: "Sounds", type: "checkbox", checked: settings.soundOn, click: (i) => setSetting("soundOn", i.checked) },
    {
      label: "Start with Windows",
      type: "checkbox",
      checked: settings.startWithWindows,
      click: (i) => {
        setSetting("startWithWindows", i.checked);
        applyLoginItem();
      },
    },
    { label: "Open data folder", click: () => void shell.openPath(app.getPath("userData")) },
    ...(source.sample
      ? []
      : source.user()
        ? [{ label: `Sign out (${source.user()})`, click: () => source.signOut() }]
        : [{ label: "Sign in with Google...", click: () => source.signIn() }]),
    { type: "separator" },
    { label: `Quit ${APP_NAME}`, click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

function createTray(): void {
  // Electron picks tray@2x.png by itself on high-DPI screens.
  const img = nativeImage.createFromPath(resourcePath("assets", "tray.png"));
  log("tray icon", img.isEmpty() ? "EMPTY" : img.getSize());
  tray = new Tray(img);
  tray.on("click", togglePanel); // right-click shows the menu
  refreshTrayMenu();
  refreshTrayTip();
}

// ---- startup -------------------------------------------------------------------------
app.on("before-quit", () => (quitting = true));
// Closing the panel only hides it, so the app keeps running in the tray.
app.on("window-all-closed", () => {});

app.whenReady().then(() => {
  try {
    log(`starting ${APP_NAME} ${app.getVersion()} (packaged: ${app.isPackaged})`);
    app.setAppUserModelId(APP_ID);
    settings = loadSettings();
    lines = JSON.parse(readFileSync(resourcePath("content", "lines.json"), "utf8"));
    if (__GOOGLE_CLIENT__) {
      const b = new BlistSource(__GOOGLE_CLIENT__);
      source = b;
      b.start();
    } else {
      log("no google-oauth.json at build time: using sample tasks");
      source = new SampleSource();
    }
    actions = new Actions(source);
    setInterval(() => source.state() === "ready" || source.sample ? actions.autoUncheck() : undefined, 60_000);
    source.onChange(() => {
      pushPanel();
      refreshTrayMenu();
    });
    applyLoginItem();
    createTray();
    // Started by Windows at sign-in: stay in the tray. Started by you: show the panel.
    const hidden = process.argv.includes("--hidden");
    createPanel(!hidden);
  } catch (e) {
    log("startup failed", e);
    throw e;
  }
});
