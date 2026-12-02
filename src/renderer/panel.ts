import "./panel.css";
import type { PanelApi, PanelData } from "../shared/types";
import { createTaskUi, esc } from "./tasks-ui";
import { createFocusBar } from "./focus-bar";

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

  if (inDetail) return ui.renderDetail(d);
  ui.renderList(d);
}

// ---- events -----------------------------------------------------------------------------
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
