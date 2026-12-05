// Drop on Jahshy: text dragged onto the figure on the desktop is added to one note, "📥 Inbox", with an empty line
// between drops (newest at the bottom). When the Inbox is full it is renamed "📥 Inbox backup N" and a new Inbox starts.
// With Shift held the drop becomes a new task instead. Pure, unit-tested in test/inbox.test.ts.
import { noteTitle } from "../shared/markdown";
import type { DropData } from "../shared/types";

export const INBOX = "📥 Inbox";
const HEAD = `# ${INBOX}`;
const BACKUP_RE = /^📥 Inbox backup (\d+)$/;

const http = (s: string) => /^https?:\/\/\S+$/i.test(s);
const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const stripTags = (html: string) => decode(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
/** Markdown link text can't hold brackets. */
const linkText = (s: string) => s.replace(/\[/g, "(").replace(/\]/g, ")");
const clean = (s: string) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, "");

/** What a drop is: an image (by its link), a link (with its title if the page sent one), text, or file names. */
export type Dropped =
  | { kind: "image"; url: string; title: string }
  | { kind: "link"; url: string; title: string }
  | { kind: "text"; text: string }
  | { kind: "files"; names: string[] }
  | null;

export function readDrop(d: DropData): Dropped {
  const text = clean(d.text ?? "");
  const html = String(d.html ?? "");
  const uri = String(d.uriList ?? "").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "";
  // An image from a web page: keep the image's own link (not the page it links to).
  const img = html.match(/<img\b[^>]*?\bsrc\s*=\s*["']?(https?:\/\/[^"'\s>]+)/i);
  if (img && (!text || http(text))) {
    const alt = html.match(/<img\b[^>]*?\balt\s*=\s*["']([^"']*)["']/i);
    return { kind: "image", url: decode(img[1]), title: alt ? decode(alt[1]).trim() : "" };
  }
  // A link: from the uri-list, or text that is only a URL.
  const url = http(uri) ? uri : http(text) ? text : "";
  if (url) {
    const a = html.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
    let title = a ? stripTags(a[1]) : "";
    if (!title && text && text !== url) title = text.split("\n")[0].trim();
    if (title === url) title = "";
    return { kind: "link", url, title };
  }
  if (text) return { kind: "text", text };
  const names = (d.files ?? []).map((f) => String(f).trim()).filter(Boolean);
  return names.length ? { kind: "files", names } : null;
}

/** The lines a drop adds to the Inbox. */
export function dropNoteText(x: NonNullable<Dropped>): string {
  switch (x.kind) {
    case "image": return x.title ? `🖼 [${linkText(x.title)}](${x.url})` : `🖼 ${x.url}`;
    case "link": return x.title ? `[${linkText(x.title)}](${x.url})` : x.url;
    case "text": return x.text;
    case "files": return x.names.map((n) => `📎 ${n}`).join("\n");
  }
}

/** The title of a task made from a drop (Shift): one line. */
export function dropTaskTitle(x: NonNullable<Dropped>, max = 300): string {
  const t = x.kind === "text" ? x.text : x.kind === "files" ? x.names.join(", ") : [x.title, x.url].filter(Boolean).join(" ");
  return t.replace(/\s+/g, " ").trim().slice(0, max);
}

export const isInbox = (text: string) => noteTitle(text) === INBOX;

/** A new Inbox note's text, holding the first drop (cut to fit). */
export function newInboxText(add: string, max: number): string {
  return `${HEAD}\n\n${add}`.slice(0, max);
}

/** The Inbox with the drop added at the bottom after an empty line, or null if it won't fit. */
export function appendToInbox(text: string, add: string, max: number): string | null {
  const body = String(text ?? "").replace(/\s+$/, "");
  const next = body ? `${body}\n\n${add}` : newInboxText(add, max);
  return next.length <= max ? next : null;
}

/** The next backup name: one more than the highest "📥 Inbox backup N". */
export function backupTitle(titles: string[]): string {
  const n = Math.max(0, ...titles.map((t) => Number(t.match(BACKUP_RE)?.[1] ?? 0)));
  return `${INBOX} backup ${n + 1}`;
}

/** The note with its first line (the title) replaced, kept as a heading. */
export function retitle(text: string, title: string): string {
  const lines = String(text ?? "").split("\n");
  const i = lines.findIndex((l) => l.trim());
  if (i < 0) return `# ${title}`;
  lines[i] = `# ${title}`;
  return lines.join("\n");
}

/** Which note is the Inbox: the one remembered (if it's still called Inbox), else the first called Inbox. */
export function findInbox(notes: Map<string, { text?: string }>, remembered: string): string | null {
  const r = notes.get(remembered);
  if (r && isInbox(r.text ?? "")) return remembered;
  for (const [id, d] of notes) if (isInbox(d.text ?? "")) return id;
  return null;
}
