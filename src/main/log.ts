// Tiny file logger: %APPDATA%\Jahshy\jahshy.log (tray menu → Open data folder). Rotates past 1 MB.
import { app } from "electron";
import { appendFileSync, mkdirSync, statSync, renameSync } from "node:fs";
import { join } from "node:path";

let file: string | null = null;

function target(): string | null {
  if (file) return file;
  try {
    const dir = app.getPath("userData");
    mkdirSync(dir, { recursive: true });
    file = join(dir, "jahshy.log");
    try {
      if (statSync(file).size > 1_000_000) renameSync(file, file + ".old");
    } catch {
      /* no log yet */
    }
  } catch {
    file = null;
  }
  return file;
}

export function log(...parts: unknown[]): void {
  const line = `${new Date().toISOString()} ${parts
    .map((p) => (p instanceof Error ? `${p.message}\n${p.stack}` : typeof p === "string" ? p : JSON.stringify(p)))
    .join(" ")}\n`;
  console.log(line.trimEnd());
  const f = target();
  if (f) {
    try {
      appendFileSync(f, line);
    } catch {
      /* ignore */
    }
  }
}
