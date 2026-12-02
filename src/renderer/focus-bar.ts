// The focus strip (panel header, dashboard sidebar): time left, the task, skip/stop.
import type { FocusInfo } from "../shared/types";
import { esc } from "./tasks-ui";

interface FocusBarApi {
  focus(id: string | null): void;
  focusStop(): void;
  focusNext(): void;
}

export function createFocusBar(el: HTMLElement, api: FocusBarApi, opts: { idleButton?: () => string } = {}) {
  let f: FocusInfo | null = null;
  let key = "";

  const left = () => {
    if (!f) return "";
    const sec = Math.max(0, Math.ceil((f.endsAt - Date.now()) / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  };

  function draw(): void {
    const k = JSON.stringify(f) + (opts.idleButton?.() ?? "");
    if (k === key) {
      const t = el.querySelector(".f-time");
      if (t) t.textContent = left();
      return;
    }
    key = k;
    if (!f) {
      const label = opts.idleButton?.();
      el.hidden = !label;
      el.className = "fbar idle";
      el.innerHTML = label ? `<button class="f-start" type="button" data-f="start">${esc(label)}</button>` : "";
      return;
    }
    el.hidden = false;
    el.className = `fbar ${f.phase}`;
    const what = f.waiting ? "Break's over" : f.phase === "focus" ? `Focus · round ${f.round}` : "Break";
    const time = f.waiting ? "" : ` · <b class="f-time">${left()}</b>`;
    const btn = f.phase === "break" ? `<button type="button" data-f="next">${f.waiting ? "Next round" : "Skip break"}</button>` : "";
    el.innerHTML = `<span class="f-ico" aria-hidden="true">${f.phase === "focus" ? "🎯" : "☕"}</span>
      <span class="f-text"><span>${what}${time}</span>${f.taskTitle ? `<small dir="auto">${esc(f.taskTitle)}</small>` : ""}</span>
      ${btn}<button type="button" data-f="stop">Stop</button>`;
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-f]");
    if (!b) return;
    if (b.dataset.f === "stop") api.focusStop();
    else if (b.dataset.f === "next") api.focusNext();
    else if (b.dataset.f === "start") api.focus(null);
  });
  setInterval(draw, 1000);

  return {
    update(next: FocusInfo | null): void {
      f = next;
      draw();
    },
  };
}
