import "./panel.css";
import "./notes.css";
import type { PanelApi, PanelData } from "../shared/types";
import { createTaskUi, esc } from "./tasks-ui";
import { createFocusBar } from "./focus-bar";
import { createNotesUi } from "./notes-ui";

const api = (window as unknown as { jahshy: PanelApi }).jahshy;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let data: PanelData | null = null;
let lastMood = "";
const ui = createTaskUi({
  api,
  listEl: $("list-body"),
  detailEl: $("detail"),
  key: "panel",
  rerender: () => data && render(data),
  signIn: () => api.signIn(),
});

const focusBar = createFocusBar($("focus-bar"), api);

// Notes mode: one note, picked in the header.
const NEW_NOTE = "__new__";
const notes = createNotesUi({
  api,
  editorEl: $("note-editor"),
  emptyEl: $("note-empty"),
  undoEl: $("note-undo"),
  single: true,
});

// ---- render ---------------------------------------------------------------------------
function render(d: PanelData): void {
  data = d;
  if (ui.isDragging()) return; // re-rendered when the drag ends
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
  focusBar.update(d.focus);

  const st = $("status");
  st.textContent = d.status;
  st.classList.toggle("sample", d.sample);
  st.classList.toggle("bad", d.conn === "error" || d.conn === "offline");

  const connected = d.conn === "ready" || d.conn === "sample";
  const noteMode = connected && d.mode === "notes";
  const inDetail = connected && !noteMode && !!d.detail;
  $("mode").hidden = !connected;
  for (const b of $("mode").querySelectorAll<HTMLElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.mode === (noteMode ? "notes" : "tasks")));
  $("add").hidden = !connected || inDetail || noteMode;
  $<HTMLSelectElement>("list").hidden = !connected || noteMode;
  $<HTMLSelectElement>("note-pick").hidden = !noteMode || !d.notes.notes.length;
  $("list-body").hidden = inDetail || noteMode;
  $("detail").hidden = !inDetail;
  $("note-pane").hidden = !noteMode;
  if (noteMode) return renderNotes(d);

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

  if (inDetail) return ui.renderDetail(d);
  ui.renderList(d);
}

function renderNotes(d: PanelData): void {
  const pick = $<HTMLSelectElement>("note-pick");
  if (document.activeElement !== pick) {
    pick.innerHTML =
      d.notes.notes.map((n) => `<option value="${esc(n.id)}"${n.id === d.noteId ? " selected" : ""}>${esc(`${n.pinned ? "📌 " : ""}${n.title || "Empty note"}`)}</option>`).join("") +
      `<option value="${NEW_NOTE}">+ New note</option>`;
  }
  notes.show(d.noteId || null);
  notes.render(d.notes);
}

// ---- events -----------------------------------------------------------------------------
$("mode").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-mode]");
  if (!b) return;
  notes.flush();
  api.setMode(b.dataset.mode === "notes" ? "notes" : "tasks");
});
$<HTMLSelectElement>("note-pick").addEventListener("change", (e) => {
  const v = (e.target as HTMLSelectElement).value;
  if (v === NEW_NOTE) return void notes.newNote();
  notes.show(v);
  api.setNote(v);
});
$("note-pane").addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("[data-nnew]")) return void notes.newNote();
  notes.onClick(e);
});
document.addEventListener("input", (e) => notes.onInput(e));
document.addEventListener("focusout", (e) => {
  if ((e.target as HTMLElement).id === "note-text") notes.flush();
});
window.addEventListener("blur", () => notes.flush());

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
$("web").addEventListener("click", () => api.openDash());
$("close").addEventListener("click", () => api.close());
document.addEventListener("keydown", (e) => {
  if (data?.mode === "notes" && notes.onKey(e)) return;
  if (e.key !== "Escape") return;
  if ((e.target as HTMLElement).closest?.("#detail input, #detail textarea")) return (e.target as HTMLElement).blur();
  if (data?.detail && data.mode !== "notes") api.open(null);
  else api.close();
});

api.onFocusAdd(() => {
  if (data?.mode === "notes") api.setMode("tasks");
  api.open(null);
  $<HTMLInputElement>("new-title").focus();
});
api.onData(render);
api.ready();
