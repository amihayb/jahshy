// Notes (sticky notes), stored in b-list's Firestore as notes/{id}. Same fields as b-list's js/store.js
// (addNote, updateNote, moveNote): change both. Pure, unit-tested in test/notes.test.ts.
import type { NoteInfo } from "../shared/types";
import { noteTitle } from "../shared/markdown";
import { PALETTE } from "./rules";

/** Characters (b-list's NOTE_MAX; firestore.rules refuses longer). */
export const NOTE_MAX = 20000;

export interface NoteDoc {
  text?: string;
  color?: string;
  pinned?: boolean;
  order?: number;
  memberEmails?: string[];
  owner?: string;
  ownerEmail?: string;
  createdAt?: number;
  updatedAt?: number;
  updatedBy?: string;
}

export type NotePatch = Pick<NoteDoc, "text" | "color" | "pinned" | "order">;

/** Notes as the dashboard shows them: pinned first, then your order (new notes on top). */
export function toNotes(docs: Map<string, NoteDoc>, me: string): NoteInfo[] {
  return [...docs.entries()]
    .map(([id, d]) => ({
      id,
      text: d.text ?? "",
      title: noteTitle(d.text ?? ""),
      color: d.color || PALETTE[0],
      pinned: !!d.pinned,
      order: d.order ?? 0,
      shared: (d.memberEmails ?? []).filter((e) => e !== me).length,
      edited: d.updatedAt ? `Edited by ${d.updatedBy || "you"} · ${stamp(d.updatedAt)}` : "",
    }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "14:05" today, "02/12/2026" otherwise (like b-list's formatStamp). */
export function stamp(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const t = new Date(now);
  if (d.toDateString() === t.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** A new note on top of the board, in the next colour (b-list addNote). */
export function newNoteDoc(count: number, uid: string, email: string, name: string, now: number, text = ""): NoteDoc {
  return {
    text, color: PALETTE[count % PALETTE.length], pinned: false, order: -now, owner: uid, ownerEmail: email,
    memberEmails: [email], createdAt: now, updatedAt: now, updatedBy: name,
  };
}

/** A change to a note, stamped with who and when (b-list updateNote). */
export function notePatch(patch: NotePatch, name: string, now: number): NoteDoc {
  const p: NoteDoc = { ...patch, updatedAt: now, updatedBy: name };
  if (typeof p.text === "string") p.text = p.text.slice(0, NOTE_MAX);
  return p;
}

/** Order value to place a note between two neighbours on the board (b-list moveNote). */
export function orderBetween(prev: number | undefined, next: number | undefined): number | null {
  if (prev !== undefined && next !== undefined) return (prev + next) / 2;
  if (prev !== undefined) return prev + 1;
  if (next !== undefined) return next - 1;
  return null;
}
