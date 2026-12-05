// The big dashboard: Today, Tasks (list + details side by side), Calendar, Settings.
import "./panel.css";
import "./dashboard.css";
import "./notes.css";
import type { AgendaEntry, DashApi, DashData, DashPage, TodayRow, WeekDay } from "../shared/types";
import { createTaskUi, esc } from "./tasks-ui";
import { createFocusBar } from "./focus-bar";
import { createNotesUi } from "./notes-ui";

const api = (window as unknown as { jahshy: DashApi }).jahshy;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PAGES: DashPage[] = ["today", "tasks", "notes", "calendar", "settings"];
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LEFT = icon("M15 6l-6 6 6 6");
const RIGHT = icon("M9 6l6 6-6 6");
const SYNC = icon("M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4");
const EXT = icon("M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5");

let data: DashData | null = null;
let page: DashPage = (localStorage.getItem("page") as DashPage) || "today";
if (!PAGES.includes(page)) page = "today";

const ui = createTaskUi({
  api,
  listEl: $("list-body"),
  detailEl: $("detail"),
  key: "dash",
  rerender: () => data && renderTasks(data),
  signIn: () => api.signIn(),
});

const notes = createNotesUi({
  api,
  boardEl: $("note-board"),
  editorEl: $("note-editor"),
  emptyEl: $("note-empty"),
  undoEl: $("note-undo"),
  countEl: $("notes-count"),
});

const focusBar = createFocusBar($("focus-bar"), api, {
  idleButton: () => (data && connected(data) ? `🎯 Start focus (${data.settings.focusPreset.split("/")[0]} min)` : ""),
});

function connected(d: DashData): boolean {
  return d.tasks.conn === "ready" || d.tasks.conn === "sample";
}

// ---- pages -----------------------------------------------------------------------------
function show(p: DashPage): void {
  if (page === "notes" && p !== "notes") notes.flush();
  page = p;
  localStorage.setItem("page", p);
  if (data) render(data);
}

function render(d: DashData): void {
  data = d;
  document.documentElement.style.setProperty("--acc", d.tasks.accent);
  const pose = $<HTMLImageElement>("pose");
  if (pose.getAttribute("src") !== d.tasks.pose) pose.src = d.tasks.pose;
  $("line").textContent = d.tasks.line;
  focusBar.update(d.tasks.focus);
  const hold = $("hold");
  hold.hidden = !d.settings.paused && !d.settings.busy;
  hold.innerHTML = d.settings.paused
    ? `<span>⏸ ${esc(d.settings.paused)}</span><button type="button" data-act="resume">Resume</button>`
    : `<span>🔕 ${esc(d.settings.busy)}</span>`;
  const st = $("status");
  st.textContent = d.tasks.status;
  st.classList.toggle("sample", d.tasks.sample);
  st.classList.toggle("bad", d.tasks.conn === "error" || d.tasks.conn === "offline");
  const urgent = d.today.late.length + d.today.due.length;
  const badge = $("badge-today");
  badge.hidden = !urgent || !connected(d);
  badge.textContent = String(urgent);
  badge.classList.toggle("late", d.today.late.length > 0);
  const nb = $("badge-notes");
  nb.hidden = !d.notes.notes.length || !connected(d);
  nb.textContent = String(d.notes.notes.length);

  for (const b of document.querySelectorAll<HTMLElement>(".nav")) b.classList.toggle("on", b.dataset.page === page);
  // Without b-list only Settings works; the other pages ask you to sign in.
  const shown = connected(d) || page === "settings" ? page : "connect";
  for (const s of document.querySelectorAll<HTMLElement>(".page")) s.hidden = s.id !== `page-${shown}`;

  if (shown === "connect") renderConnect(d);
  else if (shown === "today") renderToday(d);
  else if (shown === "tasks") renderTasks(d);
  else if (shown === "notes") renderNotes(d);
  else if (shown === "calendar") renderCalendar(d);
  else renderSettings(d);
}

function renderConnect(d: DashData): void {
  const c = d.tasks.conn;
  const busy = c === "signingIn" || c === "loading";
  const btn = c === "loading" || c === "offline" ? "" : `<button class="btn primary big" type="button" data-act="signIn" ${busy ? "disabled" : ""}>${c === "signingIn" ? "Waiting for the browser..." : "Sign in with Google"}</button>`;
  $("page-connect").innerHTML = `<div class="connect big-connect"><img src="${esc(d.tasks.pose)}" alt=""><h1>${esc(d.tasks.line)}</h1>${btn}<p class="hint">Google's sign-in opens in your browser. Jahshy never sees your password.</p></div>`;
}

// ---- Today -------------------------------------------------------------------------------
function todayRow(r: TodayRow, extra = ""): string {
  const when = r.at ? `<span class="meta-rem">⏰ ${esc(r.at)}</span>` : r.dueLabel && r.dueLabel !== "Today" && r.dueLabel !== "Tomorrow" ? `<span class="meta-due ${r.late ? "due-over" : ""}">${esc(r.dueLabel)}</span>` : "";
  const chips = r.chips.map((c) => `<span class="chip ${c.parent ? "chip-parent" : ""}" style="--c:${esc(c.color)}" dir="auto">${esc(c.name)}</span>`).join("");
  return `<div class="row ${r.checked ? "is-done" : ""}" data-id="${esc(r.id)}" data-list="${esc(r.listId)}">
    <button class="check" type="button" data-act="check" aria-label="Mark done: ${esc(r.title)}"><span class="ring">${CHECK}</span></button>
    <button class="row-main" type="button" data-act="openTask"><span class="title" dir="auto">${esc(r.title)}</span>
      <div class="meta"><span class="t-list">${esc(r.list)}</span>${when}${chips}${extra}</div></button>
  </div>`;
}

function agendaHtml(list: AgendaEntry[], empty: string): string {
  if (!list.length) return `<p class="muted pad-empty">${empty}</p>`;
  return `<ul class="agenda">${list
    .map((e) =>
      e.kind === "task"
        ? `<li class="ag task ${e.checked ? "is-done" : ""}" style="--c:${esc(e.color)}"><span class="ag-time">Due</span><button class="ag-title link-like" type="button" data-act="openTask" data-id="${esc(e.id ?? "")}" data-list="${esc(e.listId ?? "")}" dir="auto">${esc(e.title)}</button></li>`
        : `<li class="ag ${e.now ? "now" : ""} ${e.past ? "past" : ""}" style="--c:${esc(e.color)}"><span class="ag-time">${esc(e.time)}</span><span class="ag-title" dir="auto">${esc(e.title)}</span>${e.now ? '<span class="ag-now">now</span>' : ""}</li>`,
    )
    .join("")}</ul>`;
}

function renderToday(d: DashData): void {
  const t = d.today;
  const tile = (n: number, label: string, cls = "") => `<div class="tile ${cls}"><b>${n}</b><span>${label}</span></div>`;
  const section = (title: string, rows: TodayRow[], cls = "") => (rows.length ? `<h2 class="section ${cls}">${title}</h2>${rows.map((r) => todayRow(r)).join("")}` : "");
  const nothing = !t.late.length && !t.due.length && !t.reminders.length;
  $("page-today").innerHTML = `
    <header class="today-head">
      <div><h1>${esc(t.greeting)}</h1><p class="muted">${esc(t.date)}</p></div>
      <div class="tiles">
        ${tile(t.late.length, "overdue", t.late.length ? "late" : "")}
        ${tile(t.due.length, "due today")}
        ${tile(t.doneToday, "done today", "good")}
        ${tile(t.doneWeek, "done this week", "good")}
      </div>
    </header>
    <div class="today-cols">
      <div class="card pane scroll">
        ${section("Overdue", t.late, "late")}
        ${section("Today", t.due)}
        ${section("Reminders later today", t.reminders)}
        ${nothing ? `<p class="nothing">Nothing due today. A free day! Well, freer.</p>` : ""}
        ${section("Tomorrow", t.tomorrow)}
      </div>
      <div class="card pane scroll">
        <h2 class="section">Calendar today</h2>
        ${t.hasCalendar ? agendaHtml(t.events, "No events today.") : `<p class="muted pad-empty">Add your Google or Outlook calendar in <button class="link-like" type="button" data-go="settings">Settings</button> to see your day here.</p>`}
      </div>
    </div>`;
}

// ---- Tasks -------------------------------------------------------------------------------
function renderTasks(d: DashData): void {
  if (ui.isDragging()) return;
  const t = d.tasks;
  const sel = $<HTMLSelectElement>("list");
  sel.innerHTML = t.lists.map((l) => `<option value="${esc(l.id)}"${l.id === t.listId ? " selected" : ""}>${esc(`${l.emoji} ${l.name}`)}</option>`).join("");
  $("tasks-count").textContent = `${t.openCount} open${t.lateCount ? ` · ${t.lateCount} overdue` : ""}`;
  ui.renderList(t);
  ui.renderDetail(t);
  $("detail").hidden = !t.detail;
  $("detail-empty").hidden = !!t.detail;
  const img = $<HTMLImageElement>("empty-pose");
  if (img.getAttribute("src") !== t.pose) img.src = t.pose;
  // Mark the open task in the list.
  for (const r of $("list-body").querySelectorAll<HTMLElement>(".row")) r.classList.toggle("is-open", r.dataset.id === t.detail?.id);
}

// ---- Notes -------------------------------------------------------------------------------
function renderNotes(d: DashData): void {
  const img = $<HTMLImageElement>("note-pose");
  if (img.getAttribute("src") !== d.tasks.pose) img.src = d.tasks.pose;
  notes.render(d.notes);
}

// ---- Calendar ------------------------------------------------------------------------------
type CalView = "month" | "week" | "day";
let calView: CalView = (["month", "week", "day"] as const).find((v) => v === localStorage.getItem("calView")) ?? "month";
/** Pixels per hour in the Week and Day time grid (matches --hour in dashboard.css). */
const HOUR_PX = 48;
/** The time grid scrolls to the morning (or to now) once each time it opens. */
let gridScrolled = false;

function setCalView(v: CalView): void {
  calView = v;
  localStorage.setItem("calView", v);
  gridScrolled = false;
  if (data) render(data);
}

function calendarSkeleton(): void {
  const box = $("page-calendar");
  if (box.dataset.built) return;
  box.dataset.built = "1";
  box.innerHTML = `
    <header class="page-head cal-head">
      <button class="icon-btn" type="button" data-act="prev" aria-label="Previous month">${LEFT}</button>
      <h1 id="cal-month"></h1>
      <button class="icon-btn" type="button" data-act="next" aria-label="Next month">${RIGHT}</button>
      <button class="btn ghost" type="button" data-act="today">Today</button>
      <div class="seg" role="group" aria-label="Calendar view">
        <button type="button" data-act="calView" data-view="month">Month</button><button type="button" data-act="calView" data-view="week">Week</button><button type="button" data-act="calView" data-view="day">Day</button>
      </div>
      <span class="grow"></span>
      <span id="cal-sync" class="muted small"></span>
      <button id="cal-sync-btn" class="icon-btn" type="button" data-act="sync" title="Refresh calendars" aria-label="Refresh calendars">${SYNC}</button>
    </header>
    <div class="cal-split">
      <div id="cal-time" class="tg" hidden>
        <div id="tg-head" class="tg-row tg-head"></div>
        <div id="tg-allday" class="tg-row tg-allday"></div>
        <div id="tg-scroll" class="tg-scroll"></div>
      </div>
      <div id="cal-monthbox" class="month">
        <div class="dow">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => `<span>${x}</span>`).join("")}</div>
        <div id="cal-grid" class="grid-month"></div>
      </div>
      <aside class="card pane day">
        <h2 id="cal-day" class="day-title"></h2>
        <div id="cal-agenda" class="scroll"></div>
        <form id="cal-task" class="day-form">
          <div class="lbl">Add a task due this day</div>
          <div class="inline-add"><input id="cal-task-title" type="text" placeholder="Task... (#tag works)" maxlength="300" autocomplete="off" dir="auto"><button class="btn ghost" type="submit">Add</button></div>
          <div id="cal-task-list" class="muted small"></div>
        </form>
        <form id="cal-event" class="day-form">
          <div class="lbl">New event in Google Calendar</div>
          <input id="cal-ev-title" type="text" placeholder="Event title" maxlength="200" autocomplete="off" dir="auto">
          <div class="field-row"><label class="small muted" for="cal-ev-start">From</label><input id="cal-ev-start" type="time"><label class="small muted" for="cal-ev-end">to</label><input id="cal-ev-end" type="time"></div>
          <button class="btn ghost" type="submit">Open in Google Calendar ${EXT}</button>
          <div class="muted small">No time = all day. You press Save in Google Calendar.</div>
        </form>
      </aside>
    </div>`;
}

function renderCalendar(d: DashData): void {
  calendarSkeleton();
  const c = d.calendar;
  $("cal-month").textContent = calView === "month" ? c.monthLabel : calView === "week" ? c.weekLabel : c.selectedLabel;
  for (const b of $("page-calendar").querySelectorAll<HTMLElement>(".seg button")) b.classList.toggle("on", b.dataset.view === calView);
  const unit = calView === "month" ? "month" : calView;
  $("page-calendar").querySelector('[data-act="prev"]')!.setAttribute("aria-label", `Previous ${unit}`);
  $("page-calendar").querySelector('[data-act="next"]')!.setAttribute("aria-label", `Next ${unit}`);
  $("cal-monthbox").hidden = calView !== "month";
  $("cal-time").hidden = calView === "month";
  if (calView !== "month") renderTimeGrid(calView === "week" ? c.week : c.week.filter((x) => x.selected), calView);
  $("cal-sync").textContent = c.feeds.length ? (c.syncing ? "Updating..." : c.synced) : d.settings.sample ? "Sample events" : "";
  $("cal-sync-btn").classList.toggle("spin", c.syncing);
  $("cal-grid").innerHTML = c.weeks
    .flat()
    .map(
      (cell) => `<button class="cell ${cell.inMonth ? "" : "out"} ${cell.today ? "today" : ""} ${cell.selected ? "sel" : ""}" type="button" data-act="day" data-date="${cell.date}">
        <span class="num">${cell.day}</span>
        ${cell.labels.map((l) => `<span class="lab ${l.task ? "lab-task" : ""}" style="--c:${esc(l.color)}" title="${esc(l.tip)}" dir="auto">${esc(l.title)}</span>`).join("")}
        ${cell.more ? `<span class="more">+${cell.more} more</span>` : ""}
      </button>`,
    )
    .join("");
  $("cal-day").textContent = c.selected === c.today ? `Today · ${c.selectedLabel}` : c.selectedLabel;
  const hint = !c.feeds.length && !d.settings.sample ? `<p class="muted small">Only b-list due dates so far. Add your Google or Outlook calendar in <button class="link-like" type="button" data-go="settings">Settings</button>.</p>` : "";
  $("cal-agenda").innerHTML = agendaHtml(c.agenda, "Nothing on this day.") + hint;
  const list = d.tasks.lists.find((l) => l.id === d.tasks.listId);
  $("cal-task-list").textContent = list ? `Goes to ${list.emoji} ${list.name}` : "";
}

/** Week (7 columns) or Day (1 column): day headers, all-day row, then 24 hours with events placed by time. */
function renderTimeGrid(days: WeekDay[], view: CalView): void {
  const cols = `style="--cols:${days.length}"`;
  const head = $("tg-head");
  const allDay = $("tg-allday");
  head.setAttribute("style", `--cols:${days.length}`);
  allDay.setAttribute("style", `--cols:${days.length}`);
  head.innerHTML =
    `<span class="tg-gutter"></span>` +
    days
      .map(
        (d) => `<button class="tg-dayhead ${d.today ? "today" : ""} ${d.selected && view === "week" ? "sel" : ""}" type="button" data-act="${view === "week" ? "openDay" : "day"}" data-date="${d.date}" title="${view === "week" ? "Open this day" : ""}">
          <span>${d.dow}</span><b class="num">${d.day}</b></button>`,
      )
      .join("");
  allDay.innerHTML =
    `<span class="tg-gutter muted">all day</span>` +
    days
      .map(
        (d) => `<div class="tg-adcell">${d.allDay
          .map((c) =>
            c.task
              ? `<button class="lab lab-task ${c.checked ? "is-done" : ""}" type="button" style="--c:${esc(c.color)}" data-act="openTask" data-id="${esc(c.id ?? "")}" data-list="${esc(c.listId ?? "")}" title="Due: ${esc(c.title)}" dir="auto">${esc(c.title)}</button>`
              : `<span class="lab" style="--c:${esc(c.color)}" title="${esc(c.title)}" dir="auto">${esc(c.title)}</span>`,
          )
          .join("")}</div>`,
      )
      .join("");
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const hours = Array.from({ length: 24 }, (_, h) => `<span class="tg-hour" style="top:${h * HOUR_PX}px">${h ? `${String(h).padStart(2, "0")}:00` : ""}</span>`).join("");
  const scroll = $("tg-scroll");
  scroll.innerHTML = `<div class="tg-body" ${cols}>
    <div class="tg-gutter tg-hours">${hours}</div>
    ${days
      .map(
        (d) => `<div class="tg-col ${d.today ? "today" : ""}" data-act="day" data-date="${d.date}">
          ${d.timed
            .map(
              (b) => `<div class="tg-ev ${b.now ? "now" : ""} ${b.past ? "past" : ""} ${b.height < 40 ? "short" : ""}" title="${esc(b.tip)}"
                style="--c:${esc(b.color)};top:${(b.top / 60) * HOUR_PX}px;height:${(b.height / 60) * HOUR_PX - 2}px;left:calc(${(b.lane / b.lanes) * 100}% + 2px);width:calc(${100 / b.lanes}% - 4px)">
                <span class="tg-ev-title" dir="auto">${esc(b.title)}</span><span class="tg-ev-time">${esc(b.time)}</span></div>`,
            )
            .join("")}
          ${d.today ? `<div class="tg-now" style="top:${(nowMin / 60) * HOUR_PX}px"></div>` : ""}
        </div>`,
      )
      .join("")}
  </div>`;
  if (!gridScrolled && scroll.clientHeight) {
    gridScrolled = true;
    const showsToday = days.some((d) => d.today);
    scroll.scrollTop = Math.max(0, ((showsToday ? Math.max(0, nowMin - 90) : 7 * 60) / 60) * HOUR_PX);
  }
}

function shiftDay(date: string, n: number): string {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function calStep(n: number): void {
  if (!data) return;
  const c = data.calendar;
  if (calView === "month") api.calMonth(shiftMonth(c.month, n));
  else api.calSelect(shiftDay(c.selected, calView === "week" ? 7 * n : n));
}

// ---- Settings ------------------------------------------------------------------------------
function settingsSkeleton(): void {
  const box = $("page-settings");
  if (box.dataset.built) return;
  box.dataset.built = "1";
  box.innerHTML = `
    <header class="page-head"><h1>Settings</h1></header>
    <div class="settings scroll">
      <div id="set-account" class="card pad"></div>
      <div id="set-general" class="card"></div>
      <div id="set-care" class="card"></div>
      <div class="card pad">
        <div class="set-title">Don't disturb</div>
        <div id="set-dnd"></div>
        <div class="quiet-row">
          <span class="muted small grow">Quiet hours: no self-care cards. Task reminders you set still come.</span>
          <label class="sr" for="quiet-start">From</label><input id="quiet-start" type="time">
          <span class="muted">to</span>
          <label class="sr" for="quiet-end">Until</label><input id="quiet-end" type="time">
        </div>
        <div class="pause-row" id="pause-row"></div>
      </div>
      <div class="card pad">
        <div class="set-title">Calendars</div>
        <p class="muted small">Jahshy shows your events on Today and Calendar, all calendars together. It reads each calendar's .ics link (read-only).</p>
        <ul class="muted small feed-how">
          <li><span class="dot src-google"></span><b>Google</b>: Google Calendar on the web → Settings ⚙ → your calendar → <b>Integrate calendar</b> → copy <b>Secret address in iCal format</b>.</li>
          <li><span class="dot src-outlook"></span><b>Outlook</b>: Outlook on the web → Settings ⚙ → Calendar → <b>Shared calendars</b> → <b>Publish a calendar</b> → pick the calendar and <b>Can view all details</b> → Publish → copy the <b>ICS</b> link.</li>
        </ul>
        <p class="muted small">          The link works like a password: Jahshy keeps it encrypted on this PC and never shows it again.</p>
        <div id="set-feeds"></div>
        <form id="feed-form" class="feed-form">
          <input id="feed-name" type="text" placeholder="Name (e.g. Personal)" maxlength="60" autocomplete="off">
          <input id="feed-url" type="password" placeholder="Calendar link (Google secret iCal or Outlook ICS)" autocomplete="off" spellcheck="false">
          <button class="btn primary" type="submit">Add calendar</button>
        </form>
        <p id="feed-msg" class="small" aria-live="polite"></p>
      </div>
      <div id="set-about" class="card pad"></div>
    </div>`;
}

function renderSettings(d: DashData): void {
  settingsSkeleton();
  const s = d.settings;
  $("set-account").innerHTML = `<div class="set-title">b-list account</div>${
    s.sample
      ? `<p class="muted small">This build has no Google sign-in (google-oauth.json missing), so it shows sample tasks.</p>`
      : s.user
        ? `<div class="field-row"><span>Signed in as <b>${esc(s.user)}</b></span><span class="grow"></span><button class="btn ghost" type="button" data-act="signOut">Sign out</button></div>`
        : `<div class="field-row"><span class="muted">Not signed in.</span><span class="grow"></span><button class="btn primary" type="button" data-act="signIn" ${s.conn === "signingIn" ? "disabled" : ""}>${s.conn === "signingIn" ? "Waiting for the browser..." : "Sign in with Google"}</button></div>`
  }`;
  const sw = (act: string, on: boolean, title: string, sub: string) => `<button class="opt" type="button" role="switch" aria-checked="${on}" data-act="${act}">
      <span class="opt-text">${title}<small>${sub}</small></span><span class="switch ${on ? "on" : ""}"><span></span></span></button>`;
  $("set-general").innerHTML =
    sw("startWin", s.startWithWindows, "Start with Windows", "Jahshy waits in the tray when you sign in to Windows (installed version only).") +
    sw("companion", s.companionOn, "Jahshy on the desktop", "He stands in the bottom-right corner. Click him to talk, double-click for your tasks, right-click for more.") +
    sw("celebrate", s.celebrateOn, "Celebrations", "Confetti when everything due today, or a whole list, is done.") +
    sw("sound", s.soundOn, "Sounds", "Chimes with reminder cards and celebrations.") +
    `<div class="opt static"><span class="opt-text">Focus mode<small>Focus, then a break. Start it from a task, the tray, Jahshy's menu or the sidebar.</small></span>
      <select id="focus-preset" aria-label="Focus length">${[["25/5", "25 min focus · 5 min break"], ["50/10", "50 min focus · 10 min break"], ["90/15", "90 min focus · 15 min break"]]
        .map(([k, v]) => `<option value="${k}"${k === s.focusPreset ? " selected" : ""}>${v}</option>`)
        .join("")}</select></div>` +
    (s.testMode ? `<p class="muted small test-note">Test mode is on (tray menu): focus rounds take about a minute, a self-care card comes every 30 to 60 seconds.</p>` : "");
  $("set-care").innerHTML =
    sw("selfCare", s.selfCareOn, "Self-care reminders", "One card every 20 to 40 minutes, taking turns between the ones you pick below. Time only counts while you're at the PC.") +
    `<div class="care-types ${s.selfCareOn ? "" : "off"}">${s.selfCare
      .map((c) => `<button class="care-chip ${c.on ? "on" : ""}" type="button" data-act="careType" data-type="${esc(c.id)}" aria-pressed="${c.on}" ${s.selfCareOn ? "" : "disabled"}>${esc(c.name)}</button>`)
      .join("")}</div>`;
  $("set-dnd").innerHTML =
    sw("dndFull", s.dndFullscreen, "During full screen", "Games, videos and presentations: cards wait until you're back.") +
    sw("dndCalls", s.dndCalls, "During calls", "When an app uses your microphone or camera (Zoom, Teams, Meet...).") +
    sw("quiet", s.quietOn, "Quiet hours", `${s.quietStart}–${s.quietEnd}`);
  const qs = $<HTMLInputElement>("quiet-start");
  const qe = $<HTMLInputElement>("quiet-end");
  if (document.activeElement !== qs) qs.value = s.quietStart;
  if (document.activeElement !== qe) qe.value = s.quietEnd;
  $("pause-row").innerHTML = s.paused
    ? `<span>⏸ ${esc(s.paused)}</span><button class="btn primary" type="button" data-act="resume">Resume</button>`
    : `<span class="muted">Pause all cards:</span><button class="btn ghost" type="button" data-act="pause" data-kind="30m">30 min</button><button class="btn ghost" type="button" data-act="pause" data-kind="1h">1 hour</button><button class="btn ghost" type="button" data-act="pause" data-kind="tomorrow">Until tomorrow</button>`;
  const feeds = d.calendar.feeds;
  $("set-feeds").innerHTML = feeds.length
    ? `<ul class="feeds">${feeds
        .map(
          (f) => `<li><span class="dot ${f.pending ? "" : f.ok ? "ok" : "bad"}"></span><b dir="auto">${esc(f.name)}</b>
            ${f.source !== "other" ? `<span class="src-tag src-${f.source}">${f.source === "google" ? "Google" : "Outlook"}</span>` : ""}
            <span class="muted small">${f.pending ? "Loading..." : f.ok ? `${f.count} events` : esc(f.error)}</span><span class="grow"></span>
            <button class="link danger" type="button" data-act="removeFeed" data-id="${esc(f.id)}">Remove</button></li>`,
        )
        .join("")}</ul>`
    : "";
  $<HTMLButtonElement>("feed-form").querySelector("button")!.disabled = !s.secure;
  if (!s.secure) $("feed-msg").textContent = "Windows can't encrypt the link on this PC, so calendars are off.";
  $("set-about").innerHTML = `<div class="set-title">About</div>
    <div class="field-row"><span class="muted small">Jahshy ${esc(s.version)}. Named after the Arabic word jahsh (جحش), a young donkey.</span><span class="grow"></span>
    <button class="btn ghost" type="button" data-act="dataFolder">Open data folder</button></div>`;
}

// ---- events ---------------------------------------------------------------------------------
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const nav = t.closest<HTMLElement>(".nav, [data-go]");
  if (nav) return show((nav.dataset.page ?? nav.dataset.go) as DashPage);
  if (t.closest("#page-notes") && notes.onClick(e)) return;
  const el = t.closest<HTMLElement>("[data-act]");
  if (!el || !data) return;
  // The Tasks page's own list and details handle their clicks.
  if (el.closest("#list-body, #detail")) return;
  const act = el.dataset.act;
  const holder = el.closest<HTMLElement>("[data-id]");
  const id = el.dataset.id ?? holder?.dataset.id ?? "";
  const listId = el.dataset.list ?? holder?.dataset.list ?? "";
  switch (act) {
    case "signIn": return api.signIn();
    case "signOut": return api.signOut();
    case "newNote": return void notes.newNote();
    case "check": return api.check(id, true);
    case "openTask":
      if (!id) return;
      api.openTask(listId, id);
      return show("tasks");
    case "prev": return calStep(-1);
    case "next": return calStep(1);
    case "calView": return setCalView(el.dataset.view as CalView);
    case "openDay":
      api.calSelect(el.dataset.date!);
      return setCalView("day");
    case "today": return api.calSelect(data.calendar.today);
    case "day": return api.calSelect(el.dataset.date!);
    case "sync": return api.syncCalendars();
    case "startWin": return api.setStartWithWindows(!data.settings.startWithWindows);
    case "sound": return api.setSound(!data.settings.soundOn);
    case "companion": return api.setCompanion(!data.settings.companionOn);
    case "celebrate": return api.setCelebrate(!data.settings.celebrateOn);
    case "selfCare": return api.setSelfCare(!data.settings.selfCareOn);
    case "careType": {
      const c = data.settings.selfCare.find((x) => x.id === el.dataset.type);
      return c && api.setSelfCareType(c.id, !c.on);
    }
    case "dndFull": return api.setDnd("fullscreen", !data.settings.dndFullscreen);
    case "dndCalls": return api.setDnd("calls", !data.settings.dndCalls);
    case "quiet": return api.setQuiet(!data.settings.quietOn, data.settings.quietStart, data.settings.quietEnd);
    case "pause": return api.pause(el.dataset.kind as "30m");
    case "resume": return api.pause(null);
    case "removeFeed": return api.removeFeed(id);
    case "dataFolder": return api.openDataFolder();
  }
});

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

document.addEventListener("submit", async (e) => {
  const form = e.target as HTMLFormElement;
  e.preventDefault();
  if (!data) return;
  if (form.id === "add") {
    const input = $<HTMLInputElement>("new-title");
    if (input.value.trim()) api.add(input.value);
    input.value = "";
  } else if (form.id === "cal-task") {
    const input = $<HTMLInputElement>("cal-task-title");
    if (input.value.trim()) api.add(input.value, data.calendar.selected);
    input.value = "";
  } else if (form.id === "cal-event") {
    const title = $<HTMLInputElement>("cal-ev-title");
    api.newEvent(title.value.trim(), data.calendar.selected, $<HTMLInputElement>("cal-ev-start").value, $<HTMLInputElement>("cal-ev-end").value);
    title.value = "";
  } else if (form.id === "feed-form") {
    const name = $<HTMLInputElement>("feed-name");
    const url = $<HTMLInputElement>("feed-url");
    const msg = $("feed-msg");
    if (!url.value.trim()) return;
    const err = await api.addFeed(name.value, url.value);
    msg.textContent = err || "Added. Loading your events...";
    msg.classList.toggle("due-over", !!err);
    if (!err) {
      name.value = "";
      url.value = "";
    }
  }
});

$<HTMLSelectElement>("list").addEventListener("change", (e) => {
  api.open(null);
  api.setList((e.target as HTMLSelectElement).value);
});
$("web").addEventListener("click", () => api.openWeb());
document.addEventListener("change", (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.id === "focus-preset") api.setFocusPreset(el.value);
  if ((el.id === "quiet-start" || el.id === "quiet-end") && data)
    api.setQuiet(data.settings.quietOn, $<HTMLInputElement>("quiet-start").value, $<HTMLInputElement>("quiet-end").value);
});
document.addEventListener("input", (e) => notes.onInput(e));
document.addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).id === "note-text") notes.flush();
});
window.addEventListener("blur", () => notes.flush());
document.addEventListener("keydown", (e) => {
  if (page === "notes" && notes.onKey(e)) return;
  // Ctrl+N: new note.
  if (e.ctrlKey && e.key.toLowerCase() === "n" && data && connected(data)) {
    e.preventDefault();
    show("notes");
    return void notes.newNote();
  }
  if (e.key === "Escape" && page === "tasks" && data?.tasks.detail) {
    if ((e.target as HTMLElement).closest?.("#detail input, #detail textarea")) return (e.target as HTMLElement).blur();
    api.open(null);
  }
  // Ctrl+1..5 switch pages.
  if (e.ctrlKey && e.key >= "1" && e.key <= "5") show(PAGES[Number(e.key) - 1]);
});

api.onPage(show);
api.onData(render);
api.ready();
