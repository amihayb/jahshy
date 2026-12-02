// Confetti (from Nibbi) in b-list's palette.
import "./celebrate.css";
import type { CelebrateApi } from "../shared/types";

const api = (window as unknown as { jahshyCelebrate: CelebrateApi }).jahshyCelebrate;
const canvas = document.getElementById("confetti") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const card = document.getElementById("card")!;

interface Bit { x: number; y: number; vx: number; vy: number; r: number; vr: number; w: number; h: number; color: string }
const COLORS = ["#4FC3B5", "#9EC4FF", "#E8C468", "#FF9A8F", "#C9A0FF", "#7BC47F", "#F3F3F3"];

function confetti(ms: number): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bits: Bit[] = Array.from({ length: 200 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200,
    y: innerHeight * 0.42,
    vx: (Math.random() - 0.5) * 22,
    vy: -Math.random() * 20 - 4,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    w: 6 + Math.random() * 6,
    h: 10 + Math.random() * 8,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));
  const start = performance.now();
  const frame = (t: number) => {
    const age = t - start;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalAlpha = Math.max(0, Math.min(1, (ms - age) / 600));
    for (const b of bits) {
      b.vy += 0.35;
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.r += b.vr;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.r);
      ctx.fillStyle = b.color;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2)));
      ctx.restore();
    }
    if (age < ms) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  };
  requestAnimationFrame(frame);
}

function fanfare(): void {
  try {
    const a = new AudioContext();
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      const t = a.currentTime + i * 0.11;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + (i === 3 ? 0.8 : 0.3));
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + 0.9);
    });
    setTimeout(() => void a.close(), 1800);
  } catch {
    /* no audio device */
  }
}

api.onShow((c) => {
  (document.getElementById("pose") as HTMLImageElement).src = c.pose;
  document.getElementById("title")!.textContent = c.title;
  document.getElementById("text")!.textContent = c.text;
  if (c.sound) fanfare();
  const ms = 4200;
  card.className = "card";
  requestAnimationFrame(() => card.classList.add("in"));
  confetti(ms);
  window.setTimeout(() => card.classList.add("out"), ms - 500);
  window.setTimeout(() => api.done(), ms);
});
