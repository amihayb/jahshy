// Detects when you shouldn't be interrupted (Windows only; elsewhere: never busy). From Nibbi.
//  - Full screen: SHQueryUserNotificationState (games, videos, presentations), checked against the window in front.
//  - Calls: Windows' privacy registry marks the microphone/camera as "in use"
//    (LastUsedTimeStop = 0) for apps like Zoom, Teams, Discord, Meet in a browser.
import { execFile } from "node:child_process";
import { log } from "./log";
import { deviceInUse, isFullscreen, QUNS_BUSY, type Foreground } from "./fullscreen-logic";

export type BusyReason = "fullscreen" | "call" | null;

const DEVICE_KEYS = [
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone",
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam",
];

export class Presence {
  private quns: ((out: number[]) => number) | null = null;
  private foreground: (() => Foreground | null) | null = null;
  private inCall = false;
  private callTimer: NodeJS.Timeout | undefined;

  constructor(private opts: { fullscreen: () => boolean; calls: () => boolean }) {
    if (process.platform !== "win32") return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const koffi = require("koffi");
      const shell32 = koffi.load("shell32.dll");
      this.quns = shell32.func("int __stdcall SHQueryUserNotificationState(_Out_ int *pquns)");
      this.foreground = makeForeground(koffi);
      log("presence: full-screen detection ready");
    } catch (e) {
      log("presence: full-screen detection unavailable", e);
    }
    this.pollCalls();
    this.callTimer = setInterval(() => this.pollCalls(), 15_000);
  }

  private fullscreen(): boolean {
    if (!this.quns || !this.opts.fullscreen()) return false;
    try {
      const out = [0];
      if (this.quns(out) !== 0) return false;
      if (out[0] !== QUNS_BUSY) return isFullscreen(out[0], null);
      return isFullscreen(out[0], this.foreground ? this.foreground() : null);
    } catch {
      return false;
    }
  }

  private pollCalls(): void {
    if (!this.opts.calls()) {
      this.inCall = false;
      return;
    }
    let pending = DEVICE_KEYS.length;
    let used = false;
    for (const key of DEVICE_KEYS) {
      execFile("reg", ["query", key, "/s", "/v", "LastUsedTimeStop"], { windowsHide: true, timeout: 5000 }, (_err, stdout) => {
        if (stdout && deviceInUse(stdout)) used = true;
        if (--pending === 0) {
          if (used !== this.inCall) log(`presence: call ${used ? "started" : "ended"}`);
          this.inCall = used;
        }
      });
    }
  }

  /** Why you shouldn't be interrupted right now, or null. */
  busy(): BusyReason {
    if (this.fullscreen()) return "fullscreen";
    if (this.inCall) return "call";
    return null;
  }

  stop(): void {
    clearInterval(this.callTimer);
  }
}

/** Reads the window in front with user32 (Windows only). Returns null if anything fails. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeForeground(koffi: any): (() => Foreground | null) | null {
  try {
    const user32 = koffi.load("user32.dll");
    const RECT = koffi.struct("JAHSHY_RECT", { left: "long", top: "long", right: "long", bottom: "long" });
    const MONITORINFO = koffi.struct("JAHSHY_MONITORINFO", { cbSize: "uint32", rcMonitor: RECT, rcWork: RECT, dwFlags: "uint32" });
    const GetForegroundWindow = user32.func("void * __stdcall GetForegroundWindow()");
    const GetClassNameW = user32.func("int __stdcall GetClassNameW(void *hWnd, _Out_ uint8_t *buf, int max)");
    const GetWindowThreadProcessId = user32.func("uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *pid)");
    const GetWindowRect = user32.func("bool __stdcall GetWindowRect(void *hWnd, _Out_ JAHSHY_RECT *rect)");
    const MonitorFromWindow = user32.func("void * __stdcall MonitorFromWindow(void *hWnd, uint32 flags)");
    const GetMonitorInfoW = user32.func("bool __stdcall GetMonitorInfoW(void *hMonitor, _Inout_ JAHSHY_MONITORINFO *info)");
    return () => {
      try {
        const hwnd = GetForegroundWindow();
        if (!hwnd) return null;
        const buf = Buffer.alloc(512);
        const n = GetClassNameW(hwnd, buf, 256);
        const className = buf.toString("utf16le", 0, Math.max(0, n) * 2);
        const pid = [0];
        GetWindowThreadProcessId(hwnd, pid);
        const r = { left: 0, top: 0, right: 0, bottom: 0 };
        GetWindowRect(hwnd, r);
        const mi = { cbSize: koffi.sizeof(MONITORINFO), rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 }, rcWork: { left: 0, top: 0, right: 0, bottom: 0 }, dwFlags: 0 };
        const mon = MonitorFromWindow(hwnd, 2 /* MONITOR_DEFAULTTONEAREST */);
        const ok = mon && GetMonitorInfoW(mon, mi);
        const m = mi.rcMonitor;
        const coversMonitor = !!ok && r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
        return { className, ownApp: pid[0] === process.pid, coversMonitor };
      } catch {
        return null;
      }
    };
  } catch (e) {
    log("presence: foreground check unavailable", e);
    return null;
  }
}
