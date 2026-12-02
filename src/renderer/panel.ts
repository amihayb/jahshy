import "./panel.css";
import Sortable from "sortablejs";
import type { Block, Detail, PanelApi, PanelData, Row } from "../shared/types";

declare global {
  interface Window { jahshy: PanelApi }
}

const api = window.jahshy;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const svg = (d: string, extra = "") => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}/></svg>`;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const STAR = svg("M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z");
const CHEV = (open: boolean) => svg(open ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6");
const BACK = svg("M15 6l-6 6 6 6");
const UP = svg("M12 19V5M6 11l6-6 6 6");
const EXT = svg("M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5");
const TRASH = svg("M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3");
const X = svg("M6 6l12 12M18 6L6 18");
const GRIP = svg("M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", 'stroke-width="3"');

let data: PanelData | null = null;
let showDone = false;
let lastMood = "";
let dragging = false;
let confirmDelete = false;
const collapsed = new Set<string>(JSON.parse(localStorage.getItem("collapsed") || "[]"));
const saveCollapsed = () => localStorage.setItem("collapsed", JSON.stringify([...collapsed]));

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const chipHtml = (c: { name: string; color: string; parent: boolean }, extra = "") =>
  `<span class="chip ${c.parent ? "chip-parent" : ""}" style="--c:${esc(c.color)}" dir="auto">${c.parent ? "▸ " : ""}${esc(c.name)}${extra}</span>`;

// ---- list view -------------------------------------------------------------------
function rowHtml(r: Row, cls = "", extra = "", drag = false): string {
  const due = r.dueLabel ? `<span class="meta-due ${r.late ? "due-over" : r.dueLabel === "Today" ? "due-today" : ""}">${esc(r.dueLabel)}</span>` : "";
  const rem = r.remindLabel ? `<span class="meta-rem">${esc(r.remindLabel)}</span>` : "";
  const chips = r.chips.map((c) => chipHtml(c)).join("");
  const meta = due || rem || chips ? `<div class="meta">${due}${rem}${chips}</div>` : "";
  return `<div class="row ${cls} ${r.checked ? "is-done" : ""}" role="listitem" data-id="${esc(r.id)}">
    ${drag ? `<span class="grip" aria-hidden="true">${GRIP}</span>` : ""}
    <button class="check" type="button" data-act="check" aria-label="${r.checked ? "Uncheck" : "Mark done"}: ${esc(r.title)}"><span class="ring">${CHECK}</span></button>
    <button class="row-main" type="button" data-act="open" title="Open details"><span class="title" dir="auto">${esc(r.title)}</span>${meta}</button>
    ${extra}
    <button class="mini star ${r.star ? "on" : ""}" type="button" data-act="star" aria-pressed="${r.star}" aria-label="Star: ${esc(r.title)}">${STAR}</button>
  </div>`;
}

function blockHtml(b: Block): string {
  if (!b.parent) return `<div class="block" data-id="${esc(b.rows[0].id)}">${rowHtml(b.rows[0], "", "", true)}</div>`;
  const p = b.parent;
  const shut = collapsed.has(p.id);
  const count = p.total ? `<span class="g-count">${p.total - p.open}/${p.total}</span>` : "";
  const chev = `<button class="mini chev" type="button" data-act="collapse" aria-expanded="${!shut}" aria-label="${shut ? "Show" : "Hide"} sub-tasks">${CHEV(!shut)}</button>`;
  const subs = shut ? "" : b.rows.map((r) => rowHtml(r, "sub", "", true)).join("");
  return `<div class="block group" data-id="${esc(p.id)}" style="--c:${esc(p.color)}">${rowHtml(p, "g-head", count + chev, true)}<div class="subs" data-parent="${esc(p.id)}">${subs}</div></div>`;
}

function renderList(d: PanelData): void {
  const parts: string[] = [];
  if (d.urgent.length) {
    parts.push(`<h2 class="section ${d.lateCount ? "late" : ""}">${d.lateCount ? "Overdue & today" : "Today"}</h2>`);
    parts.push(...d.urgent.map((r) => rowHtml(r)));
  }
  if (d.blocks.length) {
    if (d.urgent.length) parts.push(`<h2 class="section">Tasks</h2>`);
    parts.push(`<div class="blocks">${d.blocks.map(blockHtml).join("")}</div>`);
  }
  if (!d.urgent.length && !d.blocks.length) parts.push(`<p class="nothing">Nothing open here. Add something below.</p>`);
  if (d.done.length) {
    parts.push(`<h2 class="section"><button type="button" data-act="toggleDone" aria-expanded="${showDone}">${CHEV(showDone)} Done (${d.done.length})</button></h2>`);
    if (showDone) parts.push(...d.done.map((r) => rowHtml(r)));
  }
  const body = $("list-body");
  const scroll = body.scrollTop;
  body.innerHTML = parts.join("");
  body.scrollTop = scroll;
  makeSortable(body);
}

/** Drag to reorder: whole tasks/groups among themselves, sub-tasks inside their group. */
function makeSortable(body: HTMLElement): void {
  const opts = (onEnd: (e: Sortable.SortableEvent) => void): Sortable.Options => ({
    animation: 150,
    handle: ".grip",
    ghostClass: "drag-ghost",
    chosenClass: "drag-chosen",
    onStart: () => (dragging = true),
    onEnd: (e) => {
      dragging = false;
      onEnd(e);
      if (data) setTimeout(() => data && render(data), 0);
    },
  });
  const blocks = body.querySelector<HTMLElement>(".blocks");
  if (blocks) {
    Sortable.create(blocks, opts((e) => {
      const el = e.item as HTMLElement;
      if (e.oldIndex === e.newIndex) return;
      const prev = (el.previousElementSibling as HTMLElement | null)?.dataset.id ?? "";
      const next = (el.nextElementSibling as HTMLElement | null)?.dataset.id ?? "";
      api.move(el.dataset.id!, prev, next);
    }));
  }
  for (const subs of body.querySelectorAll<HTMLElement>(".subs")) {
    Sortable.create(subs, opts((e) => {
      const el = e.item as HTMLElement;
      if (e.oldIndex === e.newIndex) return;
      const prev = (el.previousElementSibling as HTMLElement | null)?.dataset.id ?? "";
      const next = (el.nextElementSibling as HTMLElement | null)?.dataset.id ?? "";
      api.move(el.dataset.id!, prev, next);
    }));
  }
}

// ---- details view ----------------------------------------------------------------------
const REPEATS: [string, string][] = [["", "Doesn't repeat"], ["day", "Every day"], ["weekdays", "Weekdays (Sun–Thu)"], ["week", "Every week"], ["month", "Every month"], ["year", "Every year"], ["every", "Every N days after done"]];

function detailHtml(t: Detail, d: PanelData): string {
  const subs = t.parent
    ? `<div class="d-subs" style="--c:${esc(t.chips.find((c) => c.name === t.title)?.color ?? "var(--acc)")}">
        <div class="lbl">Sub-tasks · ${t.subs.filter((s) => s.checked).length}/${t.subs.length} done</div>
        ${t.subs
          .map(
            (s) => `<div class="row sub ${s.checked ? "is-done" : ""}" data-id="${esc(s.id)}">
              <button class="check" type="button" data-act="check" aria-label="${s.checked ? "Uncheck" : "Mark done"}: ${esc(s.title)}"><span class="ring">${CHECK}</span></button>
              <button class="row-main" type="button" data-act="open"><span class="title" dir="auto">${esc(s.title)}</span></button></div>`,
          )
          .join("")}
        <form class="inline-add" data-form="sub"><input id="d-sub" type="text" placeholder="Add a sub-task... (#tag works)" autocomplete="off" maxlength="300" dir="auto"><button class="btn ghost" type="submit">Add</button></form>
      </div>`
    : "";
  const kind = t.repeat?.kind ?? "";
  return `
    <div class="d-nav">
      <button class="link" type="button" data-act="back">${BACK}<span>${esc(`${d.emoji} ${d.listName}`)}</span></button>
      <button class="link" type="button" data-act="web" title="Everything else is in the web app">More in b-list ${EXT}</button>
    </div>
    ${t.parentOf ? `<button class="link up" type="button" data-act="open" data-id="${esc(t.parentOf.id)}">${UP}<span dir="auto">${esc(t.parentOf.title)}</span></button>` : ""}
    <div class="card title-card ${t.checked ? "is-done" : ""}" data-id="${esc(t.id)}">
      <button class="check" type="button" data-act="check" aria-label="${t.checked ? "Uncheck" : "Mark done"}"><span class="ring">${CHECK}</span></button>
      <input id="d-title" class="title-input" type="text" value="${esc(t.title)}" maxlength="300" dir="auto" aria-label="Title">
      <button class="mini star ${t.star ? "on" : ""}" type="button" data-act="star" aria-pressed="${t.star}" aria-label="Star">${STAR}</button>
    </div>

    <div class="card pad">
      <div class="lbl">Tags</div>
      <div class="chips">${t.chips.map((c) => chipHtml(c, `<button class="chip-x" type="button" data-act="untag" data-tag="${esc(c.name)}" aria-label="Remove tag ${esc(c.name)}">${X}</button>`)).join("") || '<span class="muted">No tags</span>'}</div>
      ${t.otherTags.length ? `<div class="chips picks">${t.otherTags.map((c) => `<button class="pick" type="button" data-act="tag" data-tag="${esc(c.name)}" style="--c:${esc(c.color)}">+ ${esc(c.name)}</button>`).join("")}</div>` : ""}
      <form class="inline-add" data-form="tag"><input id="d-tag" type="text" placeholder="New tag..." autocomplete="off" maxlength="60" dir="auto"><button class="btn ghost" type="submit">Add</button></form>
    </div>

    <div class="card">
      <button class="opt" type="button" role="switch" aria-checked="${t.parent}" data-act="parent">
        <span class="opt-text">Has sub-tasks<small>${t.parent ? `Tag “${esc(t.title)}” marks its sub-tasks` : "Creates a tag with this task’s name"}</small></span>
        <span class="switch ${t.parent ? "on" : ""}"><span></span></span>
      </button>
      ${subs}
    </div>

    <div class="card pad grid">
      <label class="lbl" for="d-due">Due date</label>
      <div class="field-row"><input id="d-due" type="date" value="${t.due ?? ""}"><span class="${t.late ? "due-over" : "muted"}">${esc(t.dueLabel)}</span>${t.due ? `<button class="mini" type="button" data-act="clearDue" aria-label="Remove due date">${X}</button>` : ""}</div>
      <label class="lbl" for="d-remind">Reminder</label>
      <div class="field-row"><input id="d-remind" type="datetime-local" value="${t.remind}"><span class="muted">${esc(t.remindLabel ? t.remindLabel.split(" ")[0] + (t.remindLabel.startsWith("Remind me") ? " me" : "") : "")}</span>${t.remind ? `<button class="mini" type="button" data-act="clearRemind" aria-label="Remove reminder">${X}</button>` : ""}</div>
      <label class="lbl" for="d-repeat">Repeat</label>
      <div class="field-row"><select id="d-repeat">${REPEATS.map(([k, v]) => `<option value="${k}"${k === kind ? " selected" : ""}>${v}</option>`).join("")}</select>
        ${kind === "every" ? `<input id="d-every" type="number" min="1" max="365" value="${t.repeat?.n ?? 2}" aria-label="Days"><span class="muted">days</span>` : ""}</div>
      ${t.repeatLabel ? `<div class="muted small">${esc(t.repeatLabel)}</div>` : ""}
    </div>

    <label class="card pad"><span class="lbl">Notes</span><textarea id="d-notes" rows="3" placeholder="Add a note" dir="auto">${esc(t.notes)}</textarea></label>

    <div class="d-foot"><span>${esc(t.footer)}</span>
      <button class="link danger" type="button" data-act="delete">${TRASH}<span>${confirmDelete ? "Click again to delete" : "Delete"}</span></button>
    </div>`;
}

// ---- render ---------------------------------------------------------------------------
function render(d: PanelData): void {
  data = d;
  if (dragging) return; // re-rendered when the drag ends
  document.documentElement.style.setProperty("--acc", d.accent);

  const pose = $<HTMLImageElement>("pose");
  if (pose.getAttribute("src") !== d.pose) pose.src = d.pose;
  if (d.mood !== lastMood && d.mood === "happy") {
    pose.classList.remove("bounce");
    void pose.offsetWidth; // restart the animation
    pose.classList.add("bounce");
  }
  lastMood = d.mood;
  $("line").textContent = d.line;

  const st = $("status");
  st.textContent = d.status;
  st.classList.toggle("sample", d.sample);
  st.classList.toggle("bad", d.conn === "error" || d.conn === "offline");

  const connected = d.conn === "ready" || d.conn === "sample";
  const inDetail = connected && !!d.detail;
  $("add").hidden = !connected || inDetail;
  $<HTMLSelectElement>("list").hidden = !connected;
  $("list-body").hidden = inDetail;
  $("detail").hidden = !inDetail;

  if (!connected) {
    const busy = d.conn === "signingIn" || d.conn === "loading";
    const btn = d.conn === "loading" || d.conn === "offline" ? "" : `<button id="sign-in" class="btn primary big" type="button" ${busy ? "disabled" : ""}>${d.conn === "signingIn" ? "Waiting for the browser..." : "Sign in with Google"}</button>`;
    $("list-body").innerHTML = `<div class="connect">${btn}<p class="hint">${
      d.conn === "loading" ? "" : "Google's sign-in opens in your browser. Jahshy never sees your password. You sign in once; Jahshy remembers it."
    }</p></div>`;
    return;
  }

  const sel = $<HTMLSelectElement>("list");
  sel.innerHTML = d.lists.map((l) => `<option value="${esc(l.id)}"${l.id === d.listId ? " selected" : ""}>${esc(`${l.emoji} ${l.name}`)}</option>`).join("");

  if (inDetail) {
    const box = $("detail");
    const same = box.dataset.id === d.detail!.id;
    const active = document.activeElement as HTMLInputElement | null;
    // Don't replace the title or notes while you type in them; they refresh when you leave them.
    if (same && active && box.contains(active) && (active.id === "d-title" || active.id === "d-notes")) return;
    // Keep what you're typing in the "add" boxes (sub-task, tag) across updates.
    const keep = same && active && box.contains(active) && active.id ? { id: active.id, value: active.value } : null;
    const scroll = same ? box.scrollTop : 0;
    box.dataset.id = d.detail!.id;
    box.innerHTML = detailHtml(d.detail!, d);
    box.scrollTop = scroll;
    if (keep) {
      const el = document.getElementById(keep.id) as HTMLInputElement | null;
      if (el) {
        if (el.type === "text") el.value = keep.value;
        el.focus();
      }
    }
    return;
  }
  confirmDelete = false;
  renderList(d);
}

// ---- events -----------------------------------------------------------------------------
const idOf = (el: HTMLElement) => el.dataset.id ?? el.closest<HTMLElement>("[data-id]")?.dataset.id ?? "";
const detailId = () => data?.detail?.id ?? "";

$("list-body").addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("#sign-in")) return api.signIn();
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!el || !data) return;
  const act = el.dataset.act;
  if (act === "toggleDone") {
    showDone = !showDone;
    return render(data);
  }
  const id = idOf(el);
  if (!id) return;
  if (act === "collapse") {
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    saveCollapsed();
    return render(data);
  }
  const r = findRow(id);
  if (act === "check" && r) api.check(id, !r.checked);
  else if (act === "star" && r) api.star(id, !r.star);
  else if (act === "open") api.open(id);
});

function findRow(id: string): Row | undefined {
  if (!data) return;
  const all = [...data.urgent, ...data.done, ...data.blocks.flatMap((b) => [...(b.parent ? [b.parent] : []), ...b.rows])];
  return all.find((r) => r.id === id);
}

$("detail").addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  const t = data?.detail;
  if (!el || !t) return;
  const act = el.dataset.act;
  if (act !== "delete") confirmDelete = false;
  switch (act) {
    case "back": return api.open(null);
    case "web": return api.openWeb(t.webUrl);
    case "open": return api.open(idOf(el));
    case "check": {
      const id = idOf(el);
      if (id === t.id) return api.check(id, !t.checked);
      const s = t.subs.find((x) => x.id === id);
      return s && api.check(id, !s.checked);
    }
    case "star": return api.star(t.id, !t.star);
    case "untag": return api.setTags(t.id, t.chips.map((c) => c.name).filter((n) => n !== el.dataset.tag));
    case "tag": return api.setTags(t.id, [...t.chips.map((c) => c.name), el.dataset.tag!]);
    case "parent": return api.setParent(t.id, !t.parent);
    case "clearDue": return api.setDue(t.id, null);
    case "clearRemind": return api.setReminder(t.id, null);
    case "delete":
      if (!confirmDelete) {
        confirmDelete = true;
        return data && render(data);
      }
      confirmDelete = false;
      return api.remove(t.id);
  }
});

$("detail").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = data?.detail;
  const form = e.target as HTMLFormElement;
  const input = form.querySelector<HTMLInputElement>("input");
  if (!t || !input?.value.trim()) return;
  if (form.dataset.form === "sub") api.addSub(t.id, input.value);
  if (form.dataset.form === "tag") api.setTags(t.id, [...t.chips.map((c) => c.name), input.value.trim().replace(/^#/, "")]);
  input.value = "";
  input.focus();
});

// Fields save when they change (text fields when you leave them or press Enter).
$("detail").addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement;
  const id = detailId();
  if (!id) return;
  if (el.id === "d-title") api.setTitle(id, el.value);
  else if (el.id === "d-notes") api.setNotes(id, el.value);
  else if (el.id === "d-due") api.setDue(id, el.value || null);
  else if (el.id === "d-remind") api.setReminder(id, el.value ? new Date(el.value).getTime() : null);
  else if (el.id === "d-repeat") api.setRepeat(id, (el.value || null) as never, Number($<HTMLInputElement>("d-every")?.value) || 2);
  else if (el.id === "d-every") api.setRepeat(id, "every", Number(el.value) || 2);
});
$("detail").addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  if (e.key === "Enter" && el.id === "d-title") (el as HTMLInputElement).blur();
});
$("detail").addEventListener("focusout", () => setTimeout(() => data && !$("detail").contains(document.activeElement) && render(data), 0));

$("add").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("new-title");
  if (!input.value.trim()) return;
  api.add(input.value);
  input.value = "";
});

$<HTMLSelectElement>("list").addEventListener("change", (e) => {
  api.open(null);
  api.setList((e.target as HTMLSelectElement).value);
});
$("web").addEventListener("click", () => api.openWeb(data?.detail?.webUrl));
$("close").addEventListener("click", () => api.close());
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if ((e.target as HTMLElement).closest?.("#detail input, #detail textarea")) return (e.target as HTMLElement).blur();
  if (data?.detail) api.open(null);
  else api.close();
});

api.onFocusAdd(() => {
  api.open(null);
  $<HTMLInputElement>("new-title").focus();
});
api.onData(render);
api.ready();
