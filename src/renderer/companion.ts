import "./companion.css";
import type { CompanionApi, CompanionState } from "../shared/types";

const api = (window as unknown as { jahshyCompanion: CompanionApi }).jahshyCompanion;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fig = $("fig");
const bubble = $("bubble");
const pose = $<HTMLImageElement>("pose");
const time = $("time");
const arc = document.getElementById("arc") as unknown as SVGCircleElement;
const CIRC = 2 * Math.PI * 46;

let state: CompanionState | null = null;
let quietTimer: number | undefined;

// ---- state and focus ring -----------------------------------------------------------------
function render(): void {
  if (!state) return;
  if (pose.getAttribute("src") !== state.pose) pose.src = state.pose;
  const f = state.focus;
  document.body.classList.toggle("focus", !!f);
  document.body.classList.toggle("break", f?.phase === "break");
  time.hidden = !f;
  if (!f) return;
  const now = Date.now();
  const left = Math.max(0, f.endsAt - now);
  const total = Math.max(1, f.endsAt - f.startedAt);
  const sec = Math.ceil(left / 1000);
  time.textContent = f.waiting ? "Ready?" : `${f.phase === "break" ? "☕ " : ""}${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  arc.style.strokeDasharray = String(CIRC);
  arc.style.strokeDashoffset = String(f.waiting ? 0 : CIRC * (left / total));
}
setInterval(render, 1000);

// ---- talking ------------------------------------------------------------------------------
function say(text: string): void {
  bubble.textContent = text;
  clearTimeout(quietTimer);
  // The window grows first (main), then the bubble fades in.
  requestAnimationFrame(() => bubble.classList.add("on"));
  quietTimer = window.setTimeout(hush, Math.min(9000, 3500 + text.length * 45));
}
function hush(): void {
  clearTimeout(quietTimer);
  bubble.classList.remove("on");
  window.setTimeout(() => api.quiet(), 220);
}
bubble.addEventListener("click", () => {
  api.bubble();
  hush();
});

// ---- mouse: click, double-click, right-click (he stays in his corner) ----------------------------
let clickTimer: number | undefined;
fig.addEventListener("click", (e) => {
  if (e.detail > 1) return;
  clearTimeout(clickTimer);
  clickTimer = window.setTimeout(() => api.click(), 300);
});
fig.addEventListener("dblclick", () => {
  clearTimeout(clickTimer);
  api.dblclick();
});
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  api.menu();
});

// ---- drop: text, links and images dragged onto him go to the Inbox note (Shift: a new task) ----------
// Every drag is caught here, so a dropped file or link never opens inside his window.
let dragDepth = 0;
const dragging = (on: boolean) => document.body.classList.toggle("dropping", on);
document.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  dragging(true);
});
document.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
document.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dragging(false);
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  dragging(false);
  const dt = e.dataTransfer;
  if (!dt) return;
  api.drop(
    {
      text: dt.getData("text/plain"),
      html: dt.getData("text/html"),
      uriList: dt.getData("text/uri-list"),
      files: Array.from(dt.files ?? []).map((f) => f.name),
    },
    e.shiftKey,
  );
});

api.onState((s) => {
  state = s;
  render();
});
api.onSay(say);
api.onBig((b, figX) => {
  // Big window: his box at figX, the bubble over him but inside the window.
  fig.style.left = b ? `${figX}px` : "0px";
  const center = b ? figX + 66 : 66;
  bubble.style.left = "150px";
  bubble.style.setProperty("--tail", `${center - 150 + 140}px`);
});
api.onCheer(() => {
  fig.classList.remove("cheer");
  void fig.offsetWidth;
  fig.classList.add("cheer");
});
api.ready();
