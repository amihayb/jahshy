// Notes: a small markdown renderer (no library). Everything is escaped first, then only these are added:
//   # / ## / ### headings · **bold** · *italic* / _italic_ · ~~strike~~ · `code` · [text](https://…) · bare links
//   - bullets (also * and +) · 1. numbers · > quotes · --- line · - [ ] / - [x] checkboxes (tickable)
// So a note can never run code. Copied from b-list (js/markdown.js): change both.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escMd = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c as keyof typeof ESC]);

const CHECK_RE = /^(\s*)[-*+] \[( |x|X)\](?:\s+|$)(.*)$/;
const BULLET_RE = /^(\s*)[-*+]\s+(.*)$/;
const NUM_RE = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;

// Inline marks on one escaped line. Links first (kept aside so their URLs aren't styled).
function inline(s: string): string {
  const keep: string[] = [];
  const put = (html: string) => `\u0000${keep.push(html) - 1}\u0000`;
  let t = escMd(s);
  t = t.replace(/`([^`]+)`/g, (_, c: string) => put(`<code>${c}</code>`));
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, txt: string, url: string) => put(`<a href="${url}" target="_blank" rel="noopener noreferrer">${txt}</a>`));
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)'"])/g, (_, pre: string, url: string) => pre + put(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`));
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  t = t.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, '$1<i>$2</i>');
  t = t.replace(/(^|[^_\w])_([^_\s][^_]*?)_(?![_\w])/g, '$1<i>$2</i>');
  t = t.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, k: string) => keep[+k]);
}

export interface MdOptions {
  /** HTML of a tickable checkbox for line `n` (0-based). */
  check?: (n: number, checked: boolean) => string;
  /** Stop after this many lines (board cards). */
  max?: number;
}

export function renderMarkdown(text: string, opt: MdOptions = {}): string {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const max = opt.max ?? Infinity;
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  const flushPara = () => { if (para.length) { out.push(`<p dir="auto">${para.join('<br>')}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const openList = (kind: "ul" | "ol") => { if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; } };
  const box = (n: number, on: boolean) => (opt.check ? opt.check(n, on) : `<span class="md-box ${on ? 'on' : ''}"></span>`);

  for (let n = 0; n < lines.length && n < max; n++) {
    const line = lines[n];
    let m: RegExpMatchArray | null;
    if (!line.trim()) { flushPara(); closeList(); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara(); closeList();
      out.push(`<h${m[1].length + 2} class="md-h${m[1].length}" dir="auto">${inline(m[2])}</h${m[1].length + 2}>`);
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara(); closeList(); out.push('<hr>');
    } else if ((m = line.match(CHECK_RE))) {
      flushPara(); openList('ul');
      const on = m[2] !== ' ';
      out.push(`<li class="md-task ${on ? 'done' : ''}" dir="auto" style="${m[1].length ? `margin-inline-start:${Math.min(m[1].length, 8) * 0.5}em` : ''}">${box(n, on)}<span>${inline(m[3])}</span></li>`);
    } else if ((m = line.match(BULLET_RE))) {
      flushPara(); openList('ul');
      out.push(`<li dir="auto" style="${m[1].length ? `margin-inline-start:${Math.min(m[1].length, 8) * 0.5}em` : ''}">${inline(m[2])}</li>`);
    } else if ((m = line.match(NUM_RE))) {
      flushPara(); openList('ol');
      out.push(`<li dir="auto" value="${+m[2]}">${inline(m[3])}</li>`);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flushPara(); closeList(); out.push(`<blockquote dir="auto">${inline(m[1])}</blockquote>`);
    } else {
      closeList(); para.push(inline(line));
    }
  }
  flushPara(); closeList();
  return out.join('');
}

// Tick or untick the checkbox on line `n` (0-based). Returns the new text (unchanged if that line has none).
export function toggleCheckbox(text: string, n: number): string {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const m = lines[n]?.match(/^(\s*[-*+] \[)( |x|X)(\].*)$/);
  if (!m) return text;
  lines[n] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3];
  return lines.join('\n');
}

// The note's title: its first line without markdown marks (for lists, the window title, undo bar).
export function noteTitle(text: string): string {
  const first = String(text ?? '').split('\n').find((l) => l.trim()) || '';
  return first.replace(/^\s*(#{1,3}\s+|[-*+] \[[ xX]\]\s*|[-*+]\s+|\d+[.)]\s+|>\s?)/, '').replace(/[*_~`]/g, '').trim().slice(0, 80);
}
