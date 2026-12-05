// Jahshy main process: tray icon, the small tasks panel, settings, start with Windows.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, powerMonitor, screen, shell, Tray, type MenuItemConstructorOptions } from "electron";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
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
import { Cards } from "./cards";
import { Companion, companionBox } from "./companion";
import { FOCUS_PRESETS, nextRound, startFocus, TEST_SCALE, toBreak, type FocusState } from "./focus";
import { remember, snapshot, toCelebrate, type Snapshot } from "./celebrate-logic";
import { inQuietHours, NORMAL_CONFIG, pauseUntil, Scheduler, SELF_CARE, SELF_CARE_TEXT, TEST_CONFIG, type PauseKind, type SelfCare } from "./selfcare";
import { Presence, type BusyReason } from "./presence";
import { autoUpdater } from "electron-updater";
import { pruneSeen } from "./reminders";
import { Calendars } from "./calendars";
import { calendarView, sampleEvents, todayView } from "./dashboard";
import { fmtTime, headsUpDue, newEventUrl, type CalEvent } from "./calendar-logic";
import { localDate } from "./view";
import { newNoteDoc, notePatch, NOTE_MAX, orderBetween, toNotes, type NoteDoc } from "./notes";
import { appendToInbox, backupTitle, dropNoteText, dropTaskTitle, findInbox, newInboxText, readDrop, retitle } from "./inbox";
import { noteTitle } from "../shared/markdown";
import { PALETTE } from "./rules";
import type { DashData, DashPage, DropData, Mood, PanelData } from "../shared/types";

// Filled in by build.mjs from google-oauth.json (null when the file is missing: sample tasks).
declare const __GOOGLE_CLIENT__: { clientId: string; clientSecret: string } | null;

const APP_NAME = "Jahshy";
const APP_ID = "com.blaurobotics.jahshy";
const PANEL_W = 440;
const PANEL_H = 600;
const MARGIN = 16;
const HAPPY_MS = 4000;
const BG = "#242424"; // b-list --panel
const CARD_BG = "#D2CCE3"; // lavender mist: keep equal to --bg in src/renderer/card.css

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
type ViewName = "panel" | "dash";
/** The task open in each window's details view, or null. */
const detailIds: Record<ViewName, string | null> = { panel: null, dash: null };
let calendars: Calendars;
let companion: Companion;
/** Calendar page: shown month (YYYY-MM) and selected day. */
let calMonth = "";
let calSelected = "";
let cards: Cards;
let lines: Lines = {};
let tray: Tray | null = null;
let panel: BrowserWindow | null = null;
let dash: BrowserWindow | null = null;
let quitting = false;
let happyUntil = 0;
let happyTimer: NodeJS.Timeout | undefined;

const resourcePath = (...p: string[]) => join(__dirname, "..", ...p);
const poseUrl = (m: Mood | "remind" | string) => pathToFileURL(resourcePath("assets", "figure", `figure_${m}.png`)).href;

function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  settings[k] = v;
  saveSettings(settings);
}

// ---- panel data ----------------------------------------------------------------
function currentListId(view: ViewName = "panel"): string {
  const lists = toLists(source.listDocs());
  const want = view === "dash" ? settings.dashListId || settings.listId : settings.listId;
  if (lists.some((l) => l.id === want)) return want;
  return (lists.find((l) => l.name.toLowerCase() === "tasks") ?? lists[0])?.id ?? "";
}

function panelData(view: ViewName = "panel"): PanelData {
  const now = Date.now();
  const happy = now < happyUntil;
  const conn = source.state();
  const lists = toLists(source.listDocs());
  const d = panelView(
    lists,
    toItems(source.itemDocs()),
    currentListId(view),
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
  const detailId = detailIds[view];
  if (detailId) {
    for (const [listId, docs] of source.itemDocs()) {
      const l = lists.find((x) => x.id === listId);
      if (l && docs.has(detailId)) d.detail = detailView(l, docs, detailId, now);
    }
    if (!d.detail) detailIds[view] = null;
  }
  const s = say[conn];
  if (s) Object.assign(d, { mood: s[0], pose: poseUrl(s[0]), line: s[1] });
  const notes = toNotes(source.noteDocs(), source.user().toLowerCase());
  // The panel's note: the one you picked, else the first (pinned first).
  const noteId = notes.some((n) => n.id === settings.panelNoteId) ? settings.panelNoteId : (notes[0]?.id ?? "");
  return { ...d, focus: settings.focus, mode: settings.panelMode, noteId, notes: { notes, palette: PALETTE, max: NOTE_MAX } };
}

function calEvents() {
  const ev = calendars.all();
  return source.sample && !calendars.info().feeds.length ? sampleEvents(Date.now()) : ev;
}

function dashData(): DashData {
  const now = Date.now();
  const lists = toLists(source.listDocs());
  const items = toItems(source.itemDocs());
  const info = calendars.info();
  const events = calEvents();
  const today = localDate(new Date(now));
  if (!calSelected) calSelected = today;
  if (!calMonth) calMonth = today.slice(0, 7);
  return {
    tasks: panelData("dash"),
    today: todayView(lists, items, events, now, info.feeds.length > 0 || source.sample),
    notes: { notes: toNotes(source.noteDocs(), source.user().toLowerCase()), palette: PALETTE, max: NOTE_MAX },
    calendar: calendarView(lists, items, events, calMonth, calSelected, now, info),
    settings: {
      startWithWindows: settings.startWithWindows,
      soundOn: settings.soundOn,
      user: source.user(),
      sample: source.sample,
      conn: source.state(),
      version: app.getVersion(),
      secure: info.secure,
      companionOn: settings.companionOn,
      celebrateOn: settings.celebrateOn,
      focusPreset: settings.focusPreset,
      testMode: testMode(),
      selfCareOn: settings.selfCareOn,
      selfCare: SELF_CARE.map((t) => ({ id: t, name: SELF_CARE_TEXT[t].name, on: settings.selfCare[t] })),
      dndFullscreen: settings.dndFullscreen,
      dndCalls: settings.dndCalls,
      quietOn: settings.quietOn,
      quietStart: settings.quietStart,
      quietEnd: settings.quietEnd,
      paused: pausedLabel(),
      busy: busyNow === "fullscreen" ? "Holding cards: a full-screen app is open" : busyNow === "call" ? "Holding cards: you're on a call" : "",
    },
  };
}

function pushPanel(): void {
  if (panel && !panel.isDestroyed()) panel.webContents.send("panel:data", panelData());
  refreshTrayTip();
}

function pushDash(): void {
  if (dash && !dash.isDestroyed() && dash.isVisible()) dash.webContents.send("dash:data", dashData());
}

function pushAll(): void {
  pushPanel();
  pushDash();
  companion?.push();
}

/** Fast timers, only while developing (a leftover setting doesn't affect the installed app). */
const testMode = () => settings.testMode && !app.isPackaged;

const pick = (key: string) => {
  const pool = lines[key] ?? [""];
  return pool[Math.floor(Math.random() * pool.length)];
};

// ---- focus mode -------------------------------------------------------------------------------
let focusTimer: NodeJS.Timeout | undefined;

function setFocus(s: FocusState | null): void {
  setSetting("focus", s);
  scheduleFocus();
  pushAll();
  refreshTrayMenu();
}

function scheduleFocus(): void {
  clearTimeout(focusTimer);
  const s = settings.focus;
  if (!s || s.waiting) return;
  const ms = s.endsAt - Date.now();
  focusTimer = setTimeout(focusPhaseEnded, Math.max(0, Math.min(ms, 2 ** 31 - 1)));
}

function startFocusMode(taskId: string | null): void {
  const it = taskId ? toItems(source.itemDocs()).find((i) => i.id === taskId) : undefined;
  const s = startFocus(settings.focusPreset, Date.now(), it ? { id: it.id, title: it.title } : null, 1, testMode() ? TEST_SCALE : 1);
  cards.dropCustom("focus");
  setFocus(s);
  const mins = FOCUS_PRESETS[s.preset].focus;
  companion.say(`${mins} minutes${it ? ` on “${it.title}”` : ""}. ${pick("focusStart")}`);
  log(`focus: started ${s.preset}${it ? " on a task" : ""}`);
}

function stopFocus(): void {
  cards.dropCustom("focus");
  setFocus(null);
}

function focusPhaseEnded(): void {
  const s = settings.focus;
  if (!s || s.waiting) return;
  const now = Date.now();
  if (s.phase === "focus") {
    const b = toBreak(s, now);
    setFocus(b);
    happyUntil = now + HAPPY_MS;
    const mins = Math.round((b.endsAt - b.startedAt) / 60_000 / s.scale);
    companion.cheer();
    cards.showCustom({
      tag: "focus",
      title: `Round ${s.round} done! ${mins}-minute break.`,
      meta: s.taskTitle ? `Focus: ${s.taskTitle}` : "",
      line: pick("focusDone"),
      pose: "happy",
      buttons: [
        { act: "ok", label: "OK, break", primary: true },
        ...(s.taskId ? [{ act: "taskDone", label: "Task done ✓" }] : []),
        { act: "skip", label: "Skip break" },
        { act: "stop", label: "Stop focus" },
      ],
      onAct: (a) => {
        if (a === "taskDone" && s.taskId) {
          happyUntil = Date.now() + HAPPY_MS;
          actions.check(s.taskId, true);
          stopFocus();
        } else if (a === "skip") focusNext();
        else if (a === "stop") stopFocus();
      },
    }, true);
  } else {
    setFocus({ ...s, waiting: true });
    cards.showCustom({
      tag: "focus",
      title: "Break's over",
      meta: s.taskTitle ? `Focus: ${s.taskTitle}` : "",
      line: pick("breakOver"),
      pose: "wave",
      buttons: [
        { act: "next", label: `Start round ${s.round + 1}`, primary: true },
        { act: "stop", label: "Stop focus" },
      ],
      onAct: (a) => {
        if (a === "next") focusNext();
        else if (a === "stop") stopFocus();
      },
    }, true);
  }
}

/** Next focus round now (after the break, or skipping it). */
function focusNext(): void {
  const s = settings.focus;
  if (!s) return;
  cards.dropCustom("focus");
  setFocus(nextRound(s, Date.now()));
}

function focusMenu(): MenuItemConstructorOptions {
  const s = settings.focus;
  if (s) {
    return {
      label: s.phase === "focus" ? "Focus (running)" : "Focus (break)",
      submenu: [
        ...(s.phase === "break" ? [{ label: s.waiting ? `Start round ${s.round + 1}` : "Skip the break", click: focusNext }] : []),
        { label: "Stop focus", click: stopFocus },
      ],
    };
  }
  return {
    label: "Focus",
    submenu: Object.entries(FOCUS_PRESETS).map(([k, p]) => ({
      label: `${p.focus} min focus, ${p.rest} min break`,
      click: () => {
        setSetting("focusPreset", k);
        startFocusMode(null);
      },
    })),
  };
}

// ---- self-care, don't disturb, pause, quiet hours ----------------------------------------------
const IDLE_MINUTES = 5;
let presenceWatch: Presence;
let scheduler: Scheduler;
let screenLocked = false;
let lastTick = Date.now();
let busyNow: BusyReason = null;

const paused = (now = Date.now()) => now < settings.pausedUntil;
const quietNow = (now = Date.now()) => settings.quietOn && inQuietHours(settings.quietStart, settings.quietEnd, now);
/** New cards wait: full screen, a call, or paused. */
const cardsHeld = () => busyNow !== null || paused();

function pause(kind: PauseKind | null): void {
  setSetting("pausedUntil", kind ? pauseUntil(kind, Date.now(), settings.quietOn ? settings.quietEnd : "08:00") : 0);
  log(kind ? `pause: ${kind}` : "pause: resumed");
  refreshTrayMenu();
  pushDash();
  if (!kind) cards.check();
}

function pausedLabel(): string {
  if (!paused()) return "";
  const d = new Date(settings.pausedUntil);
  const t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return localDate(d) === localDate(new Date()) ? `Paused until ${t}` : `Paused until tomorrow ${t}`;
}

function applySchedulerConfig(): void {
  scheduler.setConfig(testMode() ? TEST_CONFIG : NORMAL_CONFIG);
}

/** Every 15 s: presence, don't disturb, self-care. */
function tick(): void {
  const now = Date.now();
  const dt = Math.min(now - lastTick, 75_000); // ignore big jumps (sleep)
  lastTick = now;
  if (settings.pausedUntil && !paused(now)) pause(null); // pause over
  const was = busyNow;
  busyNow = presenceWatch.busy();
  if (was !== busyNow) {
    log(`dnd: ${busyNow ?? "off"}`);
    updateCompanionAway();
  }
  const away = screenLocked || powerMonitor.getSystemIdleTime() >= IDLE_MINUTES * 60;
  const r = scheduler.tick(dt, now, {
    away,
    busy: cardsHeld() || quietNow(now) || settings.focus?.phase === "focus",
    paused: !settings.selfCareOn || paused(now),
  });
  if (r) showSelfCare(r.id, r.type);
  cards.check();
  meetingTick(now);
}

// ---- meeting heads-up ---------------------------------------------------------------------------
// A card a few minutes before each timed calendar event (Google / Outlook feeds). Shown even in full
// screen or on a call (back-to-back meetings), but not while reminders are paused. It stays until
// you press a button; "In 5 min" brings it back (until the meeting ends).
const MEETING_LEAD_MIN = 10;
const MEETING_SNOOZE_MS = 5 * 60_000;
/** Snoozed meeting cards, back on screen at `at`. */
let meetingSnoozes: { e: CalEvent; at: number }[] = [];

function meetingTick(now: number): void {
  // Snoozed ones come back (until the meeting is over), and stay until you press a button.
  const due = meetingSnoozes.filter((s) => s.at <= now);
  meetingSnoozes = meetingSnoozes.filter((s) => s.at > now);
  for (const s of due) if (now < s.e.end) showMeeting(s.e, now);
  if (paused(now)) return;
  const e = headsUpDue(calendars.all(), now, MEETING_LEAD_MIN, new Set(settings.seenReminders));
  if (!e) return;
  // Remembered with the task reminders (key ends in "@<start ms>", so it is pruned the same way).
  setSetting("seenReminders", pruneSeen([...settings.seenReminders, e.key], now));
  log(`meeting: heads-up, starts in ${Math.max(1, Math.round((e.start - now) / 60_000))} min`);
  showMeeting(e, now);
}

function meetingMeta(e: CalEvent, now: number): string {
  const mins = Math.round(Math.abs(e.start - now) / 60_000);
  const when = e.start > now ? `in ${Math.max(1, mins)} min` : mins < 1 ? "starting now" : `started ${mins} min ago`;
  return `${fmtTime(e.start)}–${fmtTime(e.end)} · ${when}`;
}

function showMeeting(e: CalEvent, now: number): void {
  cards.showCustom(
    {
      tag: `meeting:${e.key}`,
      urgent: true,
      title: e.title,
      meta: meetingMeta(e, now),
      line: pick("meeting") || "",
      pose: "remind",
      buttons: [
        { act: "ok", label: "Got it", primary: true },
        { act: "snooze", label: "In 5 min" },
        { act: "calendar", label: "Calendar" },
      ],
      onAct: (a) => {
        if (a === "snooze") meetingSnoozes.push({ e, at: Date.now() + MEETING_SNOOZE_MS });
        if (a === "calendar") showDash("calendar");
      },
    },
    true,
  );
}

function showSelfCare(id: number, type: SelfCare): void {
  const t = SELF_CARE_TEXT[type];
  log(`self-care: ${type}`);
  cards.showCustom(
    {
      tag: "selfcare",
      title: t.title,
      meta: t.how,
      line: pick(`care_${type}`) || "",
      pose: t.pose,
      buttons: [
        { act: "done", label: "Done ✓", primary: true },
        { act: "snooze", label: "In 10 min" },
        { act: "skip", label: "Skip" },
      ],
      onAct: (a) => {
        scheduler.resolve(id, a === "done" ? "completed" : a === "snooze" ? "snoozed" : "dismissed", Date.now());
        if (a === "done") {
          happyUntil = Date.now() + HAPPY_MS;
          companion.cheer();
          pushAll();
        }
      },
    },
    false,
  );
}

function selfCareMenu(): MenuItemConstructorOptions {
  return {
    label: "Self-care reminders",
    submenu: [
      { label: "On", type: "checkbox", checked: settings.selfCareOn, click: (i) => setSelfCareOn(i.checked) },
      { type: "separator" },
      ...SELF_CARE.map((t): MenuItemConstructorOptions => ({
        label: SELF_CARE_TEXT[t].name,
        type: "checkbox",
        checked: settings.selfCare[t],
        enabled: settings.selfCareOn,
        click: (i) => setSelfCareType(t, i.checked),
      })),
      { type: "separator" },
      { label: "Remind me now", enabled: settings.selfCareOn, submenu: SELF_CARE.filter((t) => settings.selfCare[t]).map((t) => ({ label: SELF_CARE_TEXT[t].name, click: () => (scheduler.triggerNow(t), tick()) })) },
    ],
  };
}

function pauseMenu(): MenuItemConstructorOptions {
  if (paused()) return { label: `${pausedLabel()}: resume`, click: () => pause(null) };
  return {
    label: "Pause reminders",
    submenu: [
      { label: "For 30 minutes", click: () => pause("30m") },
      { label: "For 1 hour", click: () => pause("1h") },
      { label: "Until tomorrow", click: () => pause("tomorrow") },
    ],
  };
}

function setSelfCareOn(on: boolean): void {
  setSetting("selfCareOn", on);
  if (!on) cards.dropCustom("selfcare");
  refreshTrayMenu();
  pushDash();
}

function setSelfCareType(t: SelfCare, on: boolean): void {
  setSetting("selfCare", { ...settings.selfCare, [t]: on });
  refreshTrayMenu();
  pushDash();
}

// ---- auto-update -------------------------------------------------------------------------------
// Checks the GitHub releases of amihayb/jahshy, downloads in the background, asks once to restart
// (otherwise it installs when Jahshy quits).
let updateReady: string | null = null;

function setupUpdates(): void {
  if (!app.isPackaged) return;
  autoUpdater.logger = { info: (m: unknown) => log("update:", m), warn: (m: unknown) => log("update warn:", m), error: (m: unknown) => log("update error:", m), debug: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", (info) => {
    if (updateReady === info.version) return;
    updateReady = info.version;
    refreshTrayMenu();
    cards.showCustom(
      {
        tag: "update",
        title: `Version ${info.version} is ready`,
        meta: "Restart now, or it installs by itself next time Jahshy quits.",
        line: "I've been improving myself. New hooves, same donkey.",
        pose: "happy",
        buttons: [
          { act: "restart", label: "Restart now", primary: true },
          { act: "later", label: "Later" },
        ],
        onAct: (a) => a === "restart" && installUpdate(),
      },
      false,
    );
  });
  const check = () => autoUpdater.checkForUpdates().catch((e) => log("update check failed", e));
  setTimeout(check, 30_000);
  setInterval(check, 4 * 3_600_000);
}

function installUpdate(): void {
  if (!updateReady) return;
  log(`update: installing ${updateReady}`);
  quitting = true;
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
}

function updateMenu(): MenuItemConstructorOptions {
  if (updateReady) return { label: `Restart to update (v${updateReady})`, click: installUpdate };
  return {
    label: `Check for updates (v${app.getVersion()})`,
    enabled: app.isPackaged,
    click: () => {
      autoUpdater
        .checkForUpdates()
        .then((r) => {
          if (!r?.isUpdateAvailable) companion.say(`You have the newest me (v${app.getVersion()}). Naturally.`);
          else companion.say("Found a new version. Downloading it now...");
        })
        .catch((e) => log("update check failed", e));
    },
  };
}

// ---- celebration ----------------------------------------------------------------------------
let lastSnap: Snapshot | null = null;
let celebrateWin: BrowserWindow | null = null;
const celebrations: { title: string; text: string }[] = [];

function checkCelebrate(): void {
  if (!(source.sample || source.state() === "ready")) {
    lastSnap = null;
    return;
  }
  const now = Date.now();
  const today = localDate(new Date(now));
  const snap = snapshot(toItems(source.itemDocs()), now);
  const cheers = toCelebrate(lastSnap, snap, settings.celebrated, today);
  lastSnap = snap;
  for (const c of cheers) {
    setSetting("celebrated", remember(settings.celebrated, c, today));
    if (!settings.celebrateOn) continue;
    if (c.kind === "today") celebrations.push({ title: pick("celebrateToday"), text: "Nothing left due today. Take a bow." });
    else {
      const l = toLists(source.listDocs()).find((x) => x.id === c.listId);
      celebrations.push({ title: pick("celebrateList"), text: l ? `${l.emoji} ${l.name}: every task checked.` : "Every task checked." });
    }
  }
  if (cheers.length) companion.cheer();
  pumpCelebrations();
}

function pumpCelebrations(): void {
  if (celebrateWin || !celebrations.length) return;
  const c = celebrations.shift()!;
  const wa = screen.getPrimaryDisplay().workArea;
  celebrateWin = new BrowserWindow({
    ...wa,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: { preload: resourcePath("preload", "celebrate.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: "no-user-gesture-required" },
  });
  // You can keep working right through the confetti (no input is needed in this window).
  celebrateWin.setIgnoreMouseEvents(true);
  celebrateWin.setAlwaysOnTop(true, "screen-saver");
  celebrateWin.loadFile(resourcePath("renderer", "celebrate.html"));
  celebrateWin.webContents.once("did-finish-load", () => {
    celebrateWin?.showInactive();
    celebrateWin?.webContents.send("celebrate:show", { ...c, pose: poseUrl("done"), sound: settings.soundOn });
  });
  const close = () => {
    clearTimeout(safety);
    ipcMain.removeListener("celebrate:done", close);
    if (celebrateWin && !celebrateWin.isDestroyed()) celebrateWin.destroy();
    celebrateWin = null;
    setTimeout(pumpCelebrations, 1000);
  };
  const safety = setTimeout(close, 10_000);
  ipcMain.on("celebrate:done", close);
}

// ---- panel window --------------------------------------------------------------
function defaultBounds(): Bounds {
  const wa = screen.getPrimaryDisplay().workArea;
  // Next to Jahshy's corner, not on top of him.
  const right = settings.companionOn ? companionBox().x - 8 : wa.x + wa.width - MARGIN;
  return { x: right - PANEL_W, y: wa.y + wa.height - PANEL_H - MARGIN, width: PANEL_W, height: PANEL_H };
}

/** The saved position, if it is still on a connected screen. */
function savedBounds(): Bounds | null {
  const b = settings.panelBounds;
  if (!b) return null;
  const onScreen = screen.getAllDisplays().some((d) => {
    const wa = d.workArea;
    return b.x + 60 > wa.x && b.x < wa.x + wa.width - 60 && b.y >= wa.y - 10 && b.y < wa.y + wa.height - 60;
  });
  if (!onScreen) return null;
  // Saved on top of Jahshy's corner (the old default spot): move it next to him.
  const c = companionBox();
  if (settings.companionOn && b.x < c.x + c.width && b.x + b.width > c.x && b.y < c.y + c.height && b.y + b.height > c.y) return { ...b, x: c.x - 8 - b.width };
  return b;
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
  for (const ev of ["show", "hide", "moved", "resized", "minimize", "restore"] as const) panel.on(ev as "show", () => updateCompanionAway());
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

// ---- dashboard window -------------------------------------------------------------
const DASH_W = 1100;
const DASH_H = 760;

function dashBounds(): Partial<Bounds> {
  const b = settings.dashBounds;
  const wa = screen.getPrimaryDisplay().workArea;
  const fits = b && screen.getAllDisplays().some((d) => b.x + 100 > d.workArea.x && b.x < d.workArea.x + d.workArea.width - 100 && b.y >= d.workArea.y - 10 && b.y < d.workArea.y + d.workArea.height - 100);
  if (fits) return b!;
  const width = Math.min(DASH_W, wa.width - 40);
  const height = Math.min(DASH_H, wa.height - 40);
  return { width, height, x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2) };
}

let dashBoundsTimer: NodeJS.Timeout | undefined;
function createDash(page?: DashPage): void {
  dash = new BrowserWindow({
    ...dashBounds(),
    minWidth: 760,
    minHeight: 520,
    show: false,
    backgroundColor: "#1C1C1C",
    autoHideMenuBar: true,
    title: APP_NAME,
    icon: resourcePath("assets", "icon.png"),
    webPreferences: { preload: resourcePath("preload", "dashboard.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  dash.setMenu(null);
  const remember = () => {
    clearTimeout(dashBoundsTimer);
    dashBoundsTimer = setTimeout(() => dash && !dash.isDestroyed() && !dash.isMaximized() && setSetting("dashBounds", dash.getBounds()), 500);
  };
  dash.on("moved", remember);
  dash.on("resized", remember);
  // X hides it (it opens again instantly); Quit closes.
  dash.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      dash?.hide();
    }
  });
  dash.on("closed", () => (dash = null));
  dash.on("show", pushDash);
  dash.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  dash.loadFile(resourcePath("renderer", "dashboard.html"));
  dash.webContents.once("did-finish-load", () => {
    dash?.show();
    if (page) dash?.webContents.send("dash:page", page);
  });
}

function showDash(page?: DashPage): void {
  // The dashboard replaces the small panel.
  if (panel && !panel.isDestroyed() && panel.isVisible()) panel.hide();
  if (!dash || dash.isDestroyed()) return createDash(page);
  if (dash.isMinimized()) dash.restore();
  dash.show();
  dash.focus();
  pushDash();
  if (page) dash.webContents.send("dash:page", page);
}

// ---- IPC from the panel and the dashboard (same task actions, each window has its own list and open task) ----
const push = (view: ViewName) => (view === "panel" ? pushPanel() : pushDash());
for (const view of ["panel", "dash"] as const) {
  const on = (ch: string, fn: (...args: any[]) => void) => ipcMain.on(`${view}:${ch}`, (_e, ...args) => fn(...args));
  on("ready", () => push(view));
  on("setList", (id: string) => {
    setSetting(view === "panel" ? "listId" : "dashListId", String(id));
    push(view);
  });
  on("check", (id: string, checked: boolean) => {
    if (checked) {
      happyUntil = Date.now() + HAPPY_MS;
      clearTimeout(happyTimer);
      happyTimer = setTimeout(pushAll, HAPPY_MS + 50);
    }
    actions.check(String(id), !!checked);
  });
  on("star", (id: string, star: boolean) => actions.star(String(id), !!star));
  on("add", (text: string, due?: string | null) => actions.add(currentListId(view), String(text ?? ""), [], typeof due === "string" ? due : null));
  on("open", (id: string | null) => {
    detailIds[view] = id ? String(id) : null;
    push(view);
  });
  on("setTitle", (id: string, t: string) => actions.setTitle(String(id), String(t ?? "")));
  on("setTags", (id: string, tags: string[]) => actions.setTags(String(id), Array.isArray(tags) ? tags.map(String) : []));
  on("setParent", (id: string, p: boolean) => actions.setParent(String(id), !!p));
  on("setDue", (id: string, due: string | null) => actions.setDue(String(id), due ? String(due) : null));
  on("setReminder", (id: string, at: number | null) => actions.setReminder(String(id), typeof at === "number" && at > 0 ? at : null));
  on("setRepeat", (id: string, kind: string | null, n: number) => {
    const kinds = ["day", "weekdays", "week", "month", "year", "every"] as const;
    const k = kinds.find((x) => x === kind) ?? null;
    actions.setRepeat(String(id), k, Math.max(1, Math.min(365, Number(n) || 2)));
  });
  on("setNotes", (id: string, notes: string) => actions.setNotes(String(id), String(notes ?? "")));
  on("remove", (id: string) => {
    for (const v of ["panel", "dash"] as const) if (detailIds[v] === id) detailIds[v] = null;
    actions.remove(String(id));
  });
  on("addSub", (id: string, text: string) => actions.addSub(String(id), String(text ?? "")));
  on("move", (id: string, before: string, after: string) => actions.move(String(id), String(before ?? ""), String(after ?? "")));
  on("openWeb", (url?: string) => void shell.openExternal(typeof url === "string" && url.startsWith(WEB_URL) ? url : WEB_URL));
  on("signIn", () => source.signIn());
  on("focus", (id: string | null) => startFocusMode(typeof id === "string" && id ? id : null));
  on("focusStop", () => stopFocus());
  on("focusNext", () => focusNext());
  on("focusSkip", () => focusNext());
}
ipcMain.on("panel:close", () => panel?.hide());
ipcMain.on("panel:openDash", () => {
  // A task open in the panel opens on the dashboard's Tasks page.
  const id = detailIds.panel;
  const item = id ? toItems(source.itemDocs()).find((i) => i.id === id) : undefined;
  if (item) {
    setSetting("dashListId", item.list);
    detailIds.dash = item.id;
  }
  showDash(item ? "tasks" : undefined);
});

// Dashboard only.
ipcMain.on("dash:openTask", (_e, listId: string, id: string) => {
  if (toLists(source.listDocs()).some((l) => l.id === listId)) setSetting("dashListId", String(listId));
  detailIds.dash = String(id);
  pushDash();
});
ipcMain.on("dash:signOut", () => source.signOut());

// Notes: the dashboard's Notes page and the panel's Notes mode (sticky notes, shared with b-list: notes.ts).
let lastDeletedNote: { id: string; doc: NoteDoc } | null = null;
const noteEdit = (id: string, patch: Parameters<typeof notePatch>[0]) => {
  if (source.noteDocs().has(id)) source.writeNote(id, notePatch(patch, source.myName(), Date.now()));
};
for (const view of ["panel", "dash"] as const) {
  const on = (ch: string, fn: (...args: any[]) => void) => ipcMain.on(`${view}:${ch}`, (_e, ...args) => fn(...args));
  ipcMain.handle(`${view}:newNote`, () => {
    const id = randomUUID();
    const email = source.user().toLowerCase();
    source.setNote(id, newNoteDoc(source.noteDocs().size, source.uid() ?? "", email, source.myName(), Date.now()));
    if (view === "panel") setSetting("panelNoteId", id);
    return id;
  });
  on("setNoteText", (id: string, text: string) => noteEdit(String(id), { text: String(text ?? "") }));
  on("setNoteColor", (id: string, color: string) => {
    if (PALETTE.includes(String(color))) noteEdit(String(id), { color: String(color) });
  });
  on("pinNote", (id: string, pin: boolean) => noteEdit(String(id), { pinned: !!pin }));
  on("moveNote", (id: string, before: string, after: string) => {
    const docs = source.noteDocs();
    const at = (k: string) => (docs.has(k) ? docs.get(k)!.order ?? 0 : undefined);
    const order = orderBetween(at(String(before)), at(String(after)));
    if (order !== null && docs.has(String(id))) source.writeNote(String(id), { order });
  });
  on("deleteNote", (id: string, quiet: boolean) => {
    const d = source.noteDocs().get(String(id));
    if (!d) return;
    if (!quiet) lastDeletedNote = { id: String(id), doc: { ...d } };
    source.deleteNote(String(id));
  });
  on("openLink", (url: string) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  on("undoDeleteNote", () => {
    if (lastDeletedNote) {
      source.setNote(lastDeletedNote.id, lastDeletedNote.doc);
      if (view === "panel") setSetting("panelNoteId", lastDeletedNote.id);
    }
    lastDeletedNote = null;
  });
}
// Drop on Jahshy (inbox.ts): the text goes to the end of "📥 Inbox", or with Shift becomes a task on the panel's list.
function openNoteInPanel(id: string): void {
  setSetting("panelMode", "notes");
  setSetting("panelNoteId", id);
  showPanel();
}
function dropOnJahshy(d: DropData, shift: boolean): void {
  const x = readDrop(d);
  if (!x) return companion.say("Nothing I can keep there. Try some text or a link.");
  if (source.state() !== "ready" && !source.sample) return companion.say("Sign in first, then I'll hold on to that for you.");
  happyUntil = Date.now() + HAPPY_MS;
  companion.push();
  if (shift) {
    const listId = currentListId("panel");
    const title = dropTaskTitle(x);
    const list = toLists(source.listDocs()).find((l) => l.id === listId);
    if (!list || !title) return companion.say("I couldn't find a list for that task.");
    actions.add(listId, title);
    return companion.say(`Added to ${list.name} ✓`, () => {
      setSetting("panelMode", "tasks");
      showPanel();
    });
  }
  const add = dropNoteText(x);
  const docs = source.noteDocs();
  const now = Date.now();
  const me = source.myName();
  const newInbox = () => {
    const id = randomUUID();
    const email = source.user().toLowerCase();
    source.setNote(id, newNoteDoc(source.noteDocs().size, source.uid() ?? "", email, me, now, newInboxText(add, NOTE_MAX)));
    return id;
  };
  let id = findInbox(docs, settings.inboxNoteId);
  let line = "Saved to your Inbox ✓";
  if (!id) id = newInbox();
  else {
    const text = docs.get(id)?.text ?? "";
    const next = appendToInbox(text, add, NOTE_MAX);
    if (next !== null) source.writeNote(id, notePatch({ text: next }, me, now));
    else {
      // Full: this one becomes a backup, a fresh Inbox takes the drop.
      const backup = backupTitle([...docs.values()].map((n) => noteTitle(n.text ?? "")));
      source.writeNote(id, notePatch({ text: retitle(text, backup) }, me, now));
      id = newInbox();
      line = `Inbox was full, so I saved it as “${backup}” and started a new Inbox ✓`;
    }
  }
  setSetting("inboxNoteId", id);
  const noteId = id;
  companion.say(line, () => openNoteInPanel(noteId));
}

// Panel: Tasks or Notes, and which note.
ipcMain.on("panel:setMode", (_e, mode: string) => {
  setSetting("panelMode", mode === "notes" ? "notes" : "tasks");
  pushPanel();
});
ipcMain.on("panel:setNote", (_e, id: string) => {
  setSetting("panelNoteId", String(id ?? ""));
  pushPanel();
});
ipcMain.on("dash:calMonth", (_e, month: string) => {
  if (/^\d{4}-\d{2}$/.test(String(month))) calMonth = String(month);
  pushDash();
});
ipcMain.on("dash:calSelect", (_e, date: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    calSelected = String(date);
    calMonth = calSelected.slice(0, 7);
  }
  pushDash();
});
ipcMain.on("dash:newEvent", (_e, title: string, date: string, start: string, end: string) => {
  const t = (s: unknown) => (typeof s === "string" && /^\d{2}:\d{2}$/.test(s) ? s : "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return;
  void shell.openExternal(newEventUrl(String(title ?? "").slice(0, 200), String(date), t(start), t(end)));
});
ipcMain.handle("dash:addFeed", (_e, name: string, url: string) => calendars.add(String(name ?? ""), String(url ?? "")));
ipcMain.on("dash:removeFeed", (_e, id: string) => calendars.remove(String(id)));
ipcMain.on("dash:syncCalendars", () => void calendars.sync());
ipcMain.on("dash:setStartWithWindows", (_e, on: boolean) => {
  setSetting("startWithWindows", !!on);
  applyLoginItem();
  refreshTrayMenu();
  pushDash();
});
ipcMain.on("dash:setSound", (_e, on: boolean) => {
  setSetting("soundOn", !!on);
  refreshTrayMenu();
  pushDash();
});
ipcMain.on("dash:openDataFolder", () => void shell.openPath(app.getPath("userData")));
ipcMain.on("dash:setCompanion", (_e, on: boolean) => setCompanionOn(!!on));
ipcMain.on("dash:setSelfCare", (_e, on: boolean) => setSelfCareOn(!!on));
ipcMain.on("dash:setSelfCareType", (_e, t: string, on: boolean) => {
  if ((SELF_CARE as string[]).includes(t)) setSelfCareType(t as SelfCare, !!on);
});
ipcMain.on("dash:setDnd", (_e, kind: string, on: boolean) => {
  if (kind === "fullscreen") setSetting("dndFullscreen", !!on);
  if (kind === "calls") setSetting("dndCalls", !!on);
  pushDash();
});
ipcMain.on("dash:setQuiet", (_e, on: boolean, start: string, end: string) => {
  const ok = (t: unknown) => typeof t === "string" && /^\d{2}:\d{2}$/.test(t);
  setSetting("quietOn", !!on);
  if (ok(start)) setSetting("quietStart", start);
  if (ok(end)) setSetting("quietEnd", end);
  pushDash();
});
ipcMain.on("dash:pause", (_e, kind: string | null) => pause(kind === "30m" || kind === "1h" || kind === "tomorrow" ? kind : null));
ipcMain.on("dash:setCelebrate", (_e, on: boolean) => {
  setSetting("celebrateOn", !!on);
  pushDash();
});
ipcMain.on("dash:setFocusPreset", (_e, p: string) => {
  if (FOCUS_PRESETS[String(p)]) setSetting("focusPreset", String(p));
  pushDash();
});

/** Jahshy steps out of his corner while the panel stands in it. */
function updateCompanionAway(): void {
  if (!companion) return;
  const box = companionBox();
  const covered = (w: BrowserWindow | null) => {
    if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized()) return false;
    const b = w.getBounds();
    return b.x < box.x + box.width && b.x + b.width > box.x && b.y < box.y + box.height && b.y + b.height > box.y;
  };
  companion.setAway(covered(panel) || busyNow === "fullscreen");
}

function setCompanionOn(on: boolean): void {
  setSetting("companionOn", on);
  companion.set(on);
  updateCompanionAway();
  refreshTrayMenu();
  pushDash();
}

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
    { label: "Open dashboard", click: () => showDash() },
    focusMenu(),
    pauseMenu(),
    selfCareMenu(),
    { label: "Jahshy on the desktop", type: "checkbox", checked: settings.companionOn, click: (i) => setCompanionOn(i.checked) },
    { label: "Open b-list in the browser", click: () => void shell.openExternal(WEB_URL) },
    { type: "separator" },
    { label: "Sounds", type: "checkbox", checked: settings.soundOn, click: (i) => (setSetting("soundOn", i.checked), pushDash()) },
    {
      label: "Start with Windows",
      type: "checkbox",
      checked: settings.startWithWindows,
      click: (i) => {
        setSetting("startWithWindows", i.checked);
        applyLoginItem();
        pushDash();
      },
    },
    { label: "Open data folder", click: () => void shell.openPath(app.getPath("userData")) },
    updateMenu(),
    {
      // Only while developing (npm start); the installed app doesn't show it.
      visible: !app.isPackaged,
      label: "Test mode (fast timers)",
      type: "checkbox",
      checked: settings.testMode,
      click: (i) => {
        setSetting("testMode", i.checked);
        applySchedulerConfig();
        pushDash();
      },
    },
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
    // Dark title bars and pickers (Jahshy is dark only).
    nativeTheme.themeSource = "dark";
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
    cards = new Cards({
      bg: CARD_BG,
      preload: resourcePath("preload", "card.js"),
      page: resourcePath("renderer", "card.html"),
      icon: resourcePath("assets", "icon.png"),
      lists: () => toLists(source.listDocs()),
      items: () => toItems(source.itemDocs()),
      live: () => source.sample || source.state() === "ready",
      seen: () => settings.seenReminders,
      markSeen: (keys) => setSetting("seenReminders", pruneSeen([...settings.seenReminders, ...keys], Date.now())),
      lastAlive: () => settings.lastAlive,
      sound: () => settings.soundOn,
      poseUrl,
      line: (key) => {
        const pool = lines[key] ?? [""];
        return pool[Math.floor(Math.random() * pool.length)];
      },
      panel: () => panel,
      companion: () => (settings.companionOn ? companionBox() : null),
      held: () => cardsHeld(),
      done: (id) => {
        happyUntil = Date.now() + HAPPY_MS;
        actions.check(id, true);
      },
      snooze: (id, until) => actions.setReminder(id, until),
      open: (id) => {
        detailIds.panel = id;
        showPanel();
      },
      popped: () => scheduler?.notePop(Date.now()),
    });
    // Reminders: check every 15 s (also catches up after the PC sleeps), and remember we were running.
    scheduler = new Scheduler(testMode() ? TEST_CONFIG : NORMAL_CONFIG);
    scheduler.setOff((t) => !settings.selfCare[t]);
    presenceWatch = new Presence({ fullscreen: () => settings.dndFullscreen, calls: () => settings.dndCalls });
    powerMonitor.on("lock-screen", () => (screenLocked = true));
    powerMonitor.on("unlock-screen", () => (screenLocked = false));
    powerMonitor.on("resume", () => (lastTick = Date.now()));
    // Reminders: check every 15 s (also catches up after the PC sleeps), and remember we were running.
    setInterval(() => {
      tick();
      settings.lastAlive = Date.now();
      saveSettings(settings);
    }, 15_000);
    setInterval(() => source.state() === "ready" || source.sample ? actions.autoUncheck() : undefined, 60_000);
    calendars = new Calendars(() => pushDash());
    calendars.start();
    companion = new Companion({
      preload: resourcePath("preload", "companion.js"),
      page: resourcePath("renderer", "companion.html"),
      state: () => {
        const f = settings.focus;
        const mood: Mood | null = Date.now() < happyUntil ? "happy" : f?.phase === "focus" ? "thinking" : f?.phase === "break" ? "done" : null;
        return { pose: mood ? poseUrl(mood) : panelData().pose, focus: f };
      },
      line: () => {
        const f = settings.focus;
        if (f?.phase === "focus") return `Focusing${f.taskTitle ? ` on “${f.taskTitle}”` : ""}. You've got this.`;
        return Math.random() < 0.6 ? panelData().line : pick("click");
      },
      open: () => showPanel(),
      menu: () => [
        { label: "Open tasks", click: () => showPanel() },
        { label: "Open dashboard", click: () => showDash() },
        focusMenu(),
        { type: "separator" },
        { label: "Hide Jahshy", click: () => setCompanionOn(false) },
      ],
      drop: dropOnJahshy,
    });
    // Happy pose ends by itself; his window needs to hear about it.
    setInterval(() => companion.push(), 2000);
    source.onChange(() => {
      pushAll();
      checkCelebrate();
      cards.check();
      refreshTrayMenu();
    });
    applyLoginItem();
    createTray();
    setupUpdates();
    // Started by Windows at sign-in: stay in the tray. Started by you: show the panel.
    const hidden = process.argv.includes("--hidden");
    createPanel(!hidden);
    companion.set(settings.companionOn);
    updateCompanionAway();
    // Focus mode survives a restart, unless it ended long ago.
    if (settings.focus && Date.now() - settings.focus.endsAt > 60 * 60_000) setSetting("focus", null);
    scheduleFocus();
    checkCelebrate(); // the first look, to compare later changes with
    if (process.argv.includes("--dashboard")) showDash();
  } catch (e) {
    log("startup failed", e);
    throw e;
  }
});
