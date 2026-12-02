import "./card.css";
import type { CardApi, CardData } from "../shared/types";

declare global {
  interface Window { jahshyCard: CardApi }
}

const api = window.jahshyCard;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let nagTimer: number | undefined;
let lastId = "";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** A soft two-note chime (no sound file needed). */
function chime(notes = [880, 1175]): void {
  try {
    const ctx = new AudioContext();
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* no audio device */
  }
}

function render(d: CardData): void {
  const fresh = d.id !== lastId;
  lastId = d.id;
  document.documentElement.style.setProperty("--acc", d.accent);
  $("card").classList.remove("nag");
  $<HTMLImageElement>("pose").src = d.pose;
  $("line").textContent = d.line;
  const missed = d.mode === "missed";
  $("title").textContent = missed ? `${d.items.length} reminder${d.items.length > 1 ? "s" : ""} while you were away` : d.title;
  $("meta").textContent = missed ? "" : `${d.emoji} ${d.listName}${d.meta ? " · " + d.meta : ""}`;
  const ul = $("items");
  ul.hidden = !missed;
  ul.innerHTML = missed ? d.items.slice(0, 3).map((i) => `<li dir="auto">${esc(i.title)} <small>${esc(i.list)}</small></li>`).join("") + (d.items.length > 3 ? `<li><small>and ${d.items.length - 3} more</small></li>` : "") : "";
  $("done").textContent = missed ? "Show tasks" : "Done";
  $("done").dataset.act = missed ? "open" : "done";
  $("snooze").hidden = missed;
  $("open").hidden = missed;
  $("x").setAttribute("aria-label", missed ? "OK" : "Dismiss");
  $("more").textContent = d.more ? `+${d.more} more` : "";
  // Focus cards bring their own buttons.
  const own = $("own");
  own.hidden = !d.buttons;
  $("std").hidden = !!d.buttons;
  own.innerHTML = (d.buttons ?? []).map((b) => `<button class="btn ${b.primary ? "primary" : ""}" type="button" data-act="${esc(b.act)}">${esc(b.label)}</button>`).join("");
  if (d.mode === "focus") $("meta").textContent = d.meta;

  clearTimeout(nagTimer);
  if (fresh && d.sound) chime();
  if (!missed && d.nagAfterMs > 0) {
    // Ignored for a while: Jahshy gets impatient.
    nagTimer = window.setTimeout(() => {
      $("card").classList.add("nag");
      const pose = $<HTMLImageElement>("pose");
      pose.src = d.nagPose;
      pose.classList.remove("shake");
      void pose.offsetWidth;
      pose.classList.add("shake");
      $("line").textContent = d.nagLine;
      if (d.sound) chime([660, 520]);
    }, d.nagAfterMs);
  }
}

document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (el) api.act(el.dataset.act as never);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") api.act("dismiss");
});

api.onData(render);
api.ready();
