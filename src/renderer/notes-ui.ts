// The dashboard's Notes page (a board of sticky notes and the open note beside it), and the panel's
// Notes mode (one note only: `single`).
// Same behaviour as b-list's Notes (js/app.js): rendered view, Edit for the plain markdown, saved as you type,
// tickable checkboxes, a colour per note, pin, drag to reorder. Sharing is done in b-list.
import Sortable from "sortablejs";
import type { NoteInfo, NotesApi, NotesData } from "../shared/types";
import { noteTitle, renderMarkdown, toggleCheckbox } from "../shared/markdown";
import { esc } from "./tasks-ui";

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PIN = svg("M9 3.5h6M10 3.5v6l-3 3.5h10l-3-3.5v-6M12 13v7.5");
const PEOPLE = svg("M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zM3.5 19a5.5 5.5 0 0 1 11 0M16 5.2a3 3 0 0 1 0 5.6M17.5 13.6A5.5 5.5 0 0 1 20.5 19");
const TRASH = svg("M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3");
const X = svg("M6 6l12 12M18 6L6 18");
const MD_HINT = "# heading · **bold** · *italic* · - list · 1. list · - [ ] checkbox · [link](https://…)";
const SAVE_MS = 700;

export interface NotesUiOptions {
  api: NotesApi;
  /** The board of all notes (dashboard only). */
  boardEl?: HTMLElement;
  editorEl: HTMLElement;
  emptyEl: HTMLElement;
  undoEl: HTMLElement;
  countEl?: HTMLElement;
  /** One note only (the panel): no board, no close button. */
  single?: boolean;
  /** A note was deleted (the panel then shows another). */
  onDeleted?(): void;
}

export function createNotesUi(opts: NotesUiOptions) {
  const { api, boardEl, editorEl, emptyEl, undoEl, countEl, single } = opts;
  let data: NotesData | null = null;
  // The open note: edit mode, what's in the box, the text last saved or loaded, changed elsewhere while typing.
  let openId: string | null = null;
  let waitingFor: string | null = null; // a note just created, not in the data yet
  let edit = false;
  let draft = "";
  let saved = "";
  let conflict = false;
  let dragging = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  let built = ""; // what the editor body shows now (to rebuild only when it changes)

  const note = (id: string | null): NoteInfo | undefined => (id ? data?.notes.find((n) => n.id === id) : undefined);
  const checkbox = (id: string) => (n: number, on: boolean) =>
    `<button class="md-check ${on ? "on" : ""}" type="button" data-nact="check" data-id="${esc(id)}" data-line="${n}" role="checkbox" aria-checked="${on}" aria-label="${on ? "Untick" : "Tick"}">${CHECK}</button>`;

  // ---- board ----------------------------------------------------------------------------
  function renderBoard(): void {
    if (!data || dragging || !boardEl) return;
    const notes = data.notes;
    if (countEl) countEl.textContent = notes.length ? `${notes.length} note${notes.length > 1 ? "s" : ""}` : "";
    const scroll = boardEl.scrollTop;
    boardEl.innerHTML = notes.length
      ? `<div class="note-grid">${notes
          .map(
            (n) => `<div class="note-card ${n.id === openId ? "is-open" : ""}" data-note="${esc(n.id)}" data-nact="open" style="--nc:${esc(n.color)}" tabindex="0" role="button" aria-label="Open note ${esc(n.title || "Empty note")}">
          ${n.pinned || n.shared ? `<span class="note-flags">${n.pinned ? PIN : ""}${n.shared ? PEOPLE : ""}</span>` : ""}
          <div class="md">${n.text.trim() ? renderMarkdown(n.text, { check: checkbox(n.id), max: 40 }) : '<p class="muted">Empty note</p>'}</div>
        </div>`,
          )
          .join("")}</div>`
      : `<div class="empty"><p>No notes yet.</p><p class="muted small">Notes are short markdown texts, like sticky notes. They sync with b-list on your phone.</p></div>`;
    boardEl.scrollTop = scroll;
    const grid = boardEl.querySelector<HTMLElement>(".note-grid");
    if (grid) {
      Sortable.create(grid, {
        draggable: ".note-card",
        animation: 150,
        ghostClass: "drag-ghost",
        onStart: () => (dragging = true),
        onEnd: (e) => {
          dragging = false;
          const el = e.item as HTMLElement;
          if (e.oldIndex !== e.newIndex) {
            const prev = (el.previousElementSibling as HTMLElement | null)?.dataset.note ?? "";
            const next = (el.nextElementSibling as HTMLElement | null)?.dataset.note ?? "";
            api.moveNote(el.dataset.note!, prev, next);
          }
          setTimeout(renderBoard, 0);
        },
      });
    }
  }

  // ---- the open note --------------------------------------------------------------------
  function renderEditor(): void {
    const n = note(openId);
    emptyEl.hidden = !!n;
    editorEl.hidden = !n;
    if (!n) {
      editorEl.innerHTML = "";
      built = "";
      return;
    }
    editorEl.style.setProperty("--nc", n.color);
    const key = edit ? `edit:${n.id}` : `view:${n.id}:${n.text}`;
    if (key !== built) {
      built = key;
      editorEl.innerHTML = `
        <header class="note-top">
          <h2 class="note-head" dir="auto"></h2>
          <button class="icon-btn note-pin" type="button" data-nact="pin" aria-pressed="false"></button>
          <button class="btn ghost note-mode" type="button" data-nact="${edit ? "done" : "edit"}">${edit ? "Done" : "Edit"}</button>
          ${single ? "" : `<button class="icon-btn" type="button" data-nact="close" aria-label="Close note">${X}</button>`}
        </header>
        <div class="note-conflict" role="alert" hidden><span class="grow">Changed in b-list while you were typing.</span>
          <button class="link" type="button" data-nact="theirs">Load theirs</button><button class="btn ghost" type="button" data-nact="mine">Keep mine</button></div>
        ${edit
          ? `<textarea id="note-text" class="note-text" dir="auto" maxlength="${data!.max}" placeholder="Write here...  ${esc(MD_HINT)}" aria-label="Note text"></textarea>
             <p class="muted small md-hint">${esc(MD_HINT)}</p>`
          : `<div class="note-view md" data-nact="edit" title="Click to edit">${n.text.trim() ? renderMarkdown(n.text, { check: checkbox(n.id) }) : '<p class="muted">Empty note. Click to write.</p>'}</div>`}
        <div class="note-colors" role="group" aria-label="Note colour"></div>
        <footer class="note-foot"><span class="muted small note-edited"></span><span class="grow"></span>
          <button class="link note-share" type="button" data-nact="share" hidden></button>
          <button class="icon-btn danger" type="button" data-nact="delete" aria-label="Delete note" title="Delete note">${TRASH}</button></footer>`;
      if (edit) {
        const t = editorEl.querySelector<HTMLTextAreaElement>("#note-text")!;
        t.value = draft;
        t.focus();
        t.setSelectionRange(t.value.length, t.value.length);
      }
    }
    // The parts that change without rebuilding (so the box you type in stays).
    editorEl.querySelector<HTMLElement>(".note-head")!.textContent = noteTitle(edit ? draft : n.text) || "Note";
    const pin = editorEl.querySelector<HTMLElement>(".note-pin")!;
    pin.innerHTML = PIN;
    pin.classList.toggle("on", n.pinned);
    pin.setAttribute("aria-pressed", String(n.pinned));
    pin.setAttribute("aria-label", n.pinned ? "Unpin" : "Pin to top");
    pin.title = n.pinned ? "Unpin" : "Pin to top";
    editorEl.querySelector<HTMLElement>(".note-conflict")!.hidden = !conflict;
    editorEl.querySelector<HTMLElement>(".note-colors")!.innerHTML = data!.palette
      .map((c) => `<button type="button" data-nact="color" data-color="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c.toLowerCase() === n.color.toLowerCase()}"></button>`)
      .join("");
    editorEl.querySelector<HTMLElement>(".note-edited")!.textContent = n.edited;
    const share = editorEl.querySelector<HTMLElement>(".note-share")!;
    share.hidden = !n.shared;
    share.textContent = n.shared ? `Shared with ${n.shared} · manage in b-list` : "";
  }

  // A change from b-list to the note you're editing: take it if nothing is unsaved, otherwise ask.
  function syncOpen(): void {
    if (!openId) return;
    const n = note(openId);
    if (!n) {
      if (waitingFor === openId) return;
      openId = null;
      edit = false;
      conflict = false;
      return;
    }
    if (waitingFor === openId) waitingFor = null;
    if (!edit || n.text === saved) return;
    if (draft === saved) {
      draft = saved = n.text;
      conflict = false;
      const t = editorEl.querySelector<HTMLTextAreaElement>("#note-text");
      if (t && t.value !== draft) t.value = draft;
    } else if (n.text === draft) {
      saved = n.text;
      conflict = false;
    } else conflict = true;
  }

  function flush(): void {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const n = note(openId);
    if (!n || !edit || conflict || draft === saved) return;
    if (n.text !== saved) {
      conflict = true;
      renderEditor();
      return;
    }
    saved = draft;
    api.setNoteText(n.id, draft);
  }

  function open(id: string | null, editNow = false): void {
    flush();
    leaveEmpty();
    const n = note(id);
    openId = id;
    edit = editNow;
    draft = saved = n?.text ?? "";
    conflict = false;
    built = "";
    render();
  }

  /** A note left empty (e.g. New note, then nothing typed) isn't kept. */
  function leaveEmpty(): void {
    const n = note(openId);
    if (n && !n.text.trim() && !draft.trim() && !n.shared) api.deleteNote(n.id, true);
  }

  function showUndo(): void {
    undoEl.hidden = false;
    undoEl.innerHTML = `<span>Note deleted</span><button type="button" data-nact="undo">Undo</button>`;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (undoEl.hidden = true), 6000);
  }

  function render(d?: NotesData): void {
    if (d) data = d;
    if (!data) return;
    syncOpen();
    renderBoard();
    renderEditor();
  }

  async function newNote(): Promise<void> {
    flush();
    leaveEmpty();
    const id = await api.newNote();
    waitingFor = id;
    openId = id;
    edit = true;
    draft = saved = "";
    conflict = false;
    built = "";
    render();
  }

  // ---- events (the dashboard forwards clicks inside the Notes page) ---------------------
  function onClick(e: MouseEvent): boolean {
    const t = e.target as HTMLElement;
    const a = t.closest<HTMLAnchorElement>("a[href]");
    if (a) {
      e.preventDefault();
      api.openLink(a.href);
      return true;
    }
    const el = t.closest<HTMLElement>("[data-nact]");
    if (!el) return false;
    const n = note(openId);
    switch (el.dataset.nact) {
      case "open": open(el.dataset.note!); break;
      case "check": {
        const id = el.dataset.id!;
        const target = note(id);
        if (!target) break;
        if (id === openId && edit) flush();
        const text = toggleCheckbox(target.text, Number(el.dataset.line));
        if (id === openId) draft = saved = text;
        api.setNoteText(id, text);
        break;
      }
      case "edit":
        if (!n) break;
        edit = true;
        draft = saved = n.text;
        conflict = false;
        renderEditor();
        break;
      case "done":
        flush();
        if (!conflict) {
          edit = false;
          renderEditor();
        }
        break;
      case "close": open(null); break;
      case "pin": if (n) api.pinNote(n.id, !n.pinned); break;
      case "color": if (n) api.setNoteColor(n.id, el.dataset.color!); break;
      case "mine":
        if (!n) break;
        conflict = false;
        saved = draft;
        api.setNoteText(n.id, draft);
        renderEditor();
        break;
      case "theirs": {
        if (!n) break;
        draft = saved = n.text;
        conflict = false;
        const box = editorEl.querySelector<HTMLTextAreaElement>("#note-text");
        if (box) box.value = draft;
        renderEditor();
        break;
      }
      case "delete":
        if (!n) break;
        clearTimeout(saveTimer);
        api.deleteNote(n.id);
        openId = null;
        edit = false;
        conflict = false;
        showUndo();
        render();
        opts.onDeleted?.();
        break;
      case "undo":
        api.undoDeleteNote();
        undoEl.hidden = true;
        break;
      case "share": api.openWeb(); break;
    }
    return true;
  }

  function onInput(e: Event): void {
    const t = e.target as HTMLTextAreaElement;
    if (t.id !== "note-text") return;
    draft = t.value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_MS);
    editorEl.querySelector<HTMLElement>(".note-head")!.textContent = noteTitle(draft) || "Note";
  }

  function onKey(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement;
    if (e.key === "Enter" && t.classList.contains("note-card")) {
      open(t.dataset.note!);
      return true;
    }
    if (e.key === "Escape" && openId && (edit || !single)) {
      if (edit) {
        flush();
        if (!conflict) {
          edit = false;
          renderEditor();
        }
      } else open(null);
      return true;
    }
    return false;
  }

  /** Show this note (the panel's picker). */
  function show(id: string | null): void {
    if (id === openId) return;
    open(id);
  }

  return { render, newNote, onClick, onInput, onKey, flush, show, current: () => openId };
}
