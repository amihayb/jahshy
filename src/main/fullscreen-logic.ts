// Pure full-screen decision (from Nibbi), separate so it can be unit-tested without Electron.

/** QUERY_USER_NOTIFICATION_STATE values. */
export const QUNS_BUSY = 2;
export const QUNS_RUNNING_D3D_FULL_SCREEN = 3;
export const QUNS_PRESENTATION_MODE = 4;

/** What's in front right now, as far as full screen is concerned. */
export interface Foreground {
  className: string;
  ownApp: boolean; // one of Jahshy's own windows
  coversMonitor: boolean; // its rectangle covers its whole monitor
}

/** Windows' desktop, taskbar and start menu: they report "busy" but aren't full-screen apps. */
const SHELL_CLASSES = new Set(["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow"]);

/**
 * Decide "full screen" from Windows' notification state plus the window in front.
 * QUNS_BUSY alone is unreliable: Windows also reports it when the desktop is in front.
 */
export function isFullscreen(quns: number, fg: Foreground | null): boolean {
  if (quns === QUNS_RUNNING_D3D_FULL_SCREEN || quns === QUNS_PRESENTATION_MODE) return true;
  if (quns !== QUNS_BUSY || !fg) return false;
  if (fg.ownApp || SHELL_CLASSES.has(fg.className)) return false;
  return fg.coversMonitor;
}

/**
 * Parse `reg query <key> /s /v LastUsedTimeStop` output.
 * A device (microphone, camera) is in use when any app's LastUsedTimeStop is 0.
 */
export function deviceInUse(regOutput: string): boolean {
  return /LastUsedTimeStop\s+REG_QWORD\s+0x0+\s*$/im.test(regOutput);
}
