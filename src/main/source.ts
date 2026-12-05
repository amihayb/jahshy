// Where tasks come from: BlistSource (your b-list database, blist.ts) or SampleSource (made-up tasks,
// used when the app was built without google-oauth.json). Both only store documents; what a change
// writes is decided in actions.ts with b-list's rules (rules.ts), so both behave the same.
import type { Item, List } from "../shared/types";
import { PALETTE, tagColorFor, type ItemDoc, type Patch } from "./rules";
import type { NoteDoc } from "./notes";
import { addDays, localDate } from "./view";

export type SourceState = "sample" | "signedOut" | "signingIn" | "loading" | "ready" | "offline" | "error";

export interface ListDoc {
  name?: string;
  emoji?: string;
  accent?: string;
  tags?: Record<string, string>;
  doneTags?: string[];
  createdAt?: number;
}

export interface TaskSource {
  readonly sample: boolean;
  state(): SourceState;
  /** Signed-in email, or "". */
  user(): string;
  /** Signed-in user id (reminders are sent to it), or null. */
  uid(): string | null;
  /** First name, for "checked by" / "created by". */
  myName(): string;
  signIn(): void;
  signOut(): void;
  status(): string;
  /** Called after every change (own or from another device). */
  onChange(cb: () => void): void;

  listDocs(): Map<string, ListDoc>;
  /** listId → (itemId → document). */
  itemDocs(): Map<string, Map<string, ItemDoc>>;

  write(listId: string, id: string, patch: Patch | ItemDoc): void;
  create(listId: string, doc: ItemDoc): void;
  delete(listId: string, id: string): void;
  /** Adds tags (name → colour) to a list's tag colours. */
  addListTags(listId: string, tags: Record<string, string>): void;
  /** Takes tags off a list's done tags: using a done tag again brings it back (b-list ensureTag). */
  reviveTags(listId: string, names: string[]): void;
  /** Renames a tag on a list and on its items, and patches one item, together. */
  renameTag(listId: string, from: string, to: string, itemId: string, patch: Patch): void;

  /** Notes (sticky notes): noteId → document. */
  noteDocs(): Map<string, NoteDoc>;
  /** Merges the changed fields only. */
  writeNote(id: string, patch: NoteDoc): void;
  /** Creates (or puts back) a note with this id. */
  setNote(id: string, doc: NoteDoc): void;
  deleteNote(id: string): void;
}

/** Lists and items as the panel uses them. */
export function toLists(docs: Map<string, ListDoc>): List[] {
  return [...docs.entries()]
    .sort((a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0))
    .map(([id, d]) => ({ id, name: d.name ?? "List", emoji: d.emoji ?? "📋", accent: d.accent ?? PALETTE[0], tags: d.tags ?? {}, doneTags: d.doneTags ?? [] }));
}

export function toItems(docs: Map<string, Map<string, ItemDoc>>): Item[] {
  const items: Item[] = [];
  for (const [list, m] of docs) {
    for (const [id, d] of m) {
      items.push({
        id, list, title: d.title ?? "", tags: d.tags ?? [], checked: !!d.checked, star: !!d.star, due: d.due ?? null,
        remindAt: d.remindAt ?? null, parent: !!d.parent, order: d.order ?? 0, notes: d.notes ?? "", checkedAt: d.checkedAt ?? null,
      });
    }
  }
  return items.sort((a, b) => a.order - b.order);
}

/** Made-up tasks in memory, to try the panel without b-list. */
export class SampleSource implements TaskSource {
  readonly sample = true;
  private lists = new Map<string, ListDoc>();
  private items = new Map<string, Map<string, ItemDoc>>();
  private notes = new Map<string, NoteDoc>();
  private listeners: (() => void)[] = [];
  private n = 0;

  constructor(now = Date.now()) {
    const note = (id: string, text: string, color: string, order: number, pinned = false) =>
      this.notes.set(id, { text, color, order, pinned, memberEmails: [""], updatedAt: now, updatedBy: "you" });
    note("n1", "# Groceries\n- [ ] Milk\n- [x] Eggs\n- [ ] Bread", "#F2A65A", 1, true);
    note("n2", "Wi-Fi at the office: **Blau-5G**\n\nSee https://b-lists.web.app", "#6CA8FF", 2);
    note("n3", "## Ideas\n1. Jahshy wears a hat on Fridays\n2. *Sticky notes* on the desktop?", "#B794F6", 3);
    const today = localDate(new Date(now));
    const day = (k: number) => addDays(today, k);
    this.lists.set("tasks", { name: "Tasks", emoji: "💼", accent: "#6CA8FF", createdAt: 1, tags: { home: "#7BC47F", work: "#6CA8FF", "Robot head": "#B794F6", urgent: "#FF8A65" } });
    this.lists.set("shop", { name: "Shopping", emoji: "🛒", accent: "#F2A65A", createdAt: 2, tags: { veg: "#7BC47F", dairy: "#E8C468" } });
    this.lists.set("trip", { name: "Eilat trip", emoji: "⛺", accent: "#4FC3B5", createdAt: 3, tags: {} });
    const it = (list: string, title: string, extra: Partial<ItemDoc> = {}) => {
      if (!this.items.has(list)) this.items.set(list, new Map());
      this.items.get(list)!.set(`${list}-${++this.n}`, { title, tags: [], checked: false, star: false, due: null, parent: false, order: this.n, createdBy: "you", createdAt: now, ...extra });
    };
    it("tasks", "Send the gimbal test report", { tags: ["work", "urgent"], due: day(-1), star: true });
    it("tasks", "Call the accountant", { due: day(0), remindAt: now + 2 * 3600_000, remindDue: now + 2 * 3600_000 });
    it("tasks", "Robot head", { parent: true });
    it("tasks", "Order servo brackets", { tags: ["Robot head", "work"], due: day(2) });
    it("tasks", "Print the new ear covers", { tags: ["Robot head"] });
    it("tasks", "Update the firmware", { tags: ["Robot head"], checked: true, checkedAt: now - 3600_000 });
    it("tasks", "Fix the kitchen tap", { tags: ["home"], due: day(1) });
    it("tasks", "לקנות מתנה ליום הולדת", { tags: ["home"] });
    it("tasks", "Water the plants", { tags: ["home"], due: day(0), repeat: { kind: "every", n: 3 } });
    it("tasks", "Renew the car insurance", { tags: ["home"], checked: true, checkedAt: now - 7200_000 });
    it("shop", "Tomatoes", { tags: ["veg"] });
    it("shop", "Milk", { tags: ["dairy"] });
    it("trip", "Book the hotel", { due: day(5) });
  }

  state(): SourceState { return "sample"; }
  user(): string { return ""; }
  uid(): string | null { return null; }
  myName(): string { return "you"; }
  signIn(): void {}
  signOut(): void {}
  status(): string { return "Sample tasks: this build has no Google sign-in (google-oauth.json missing)"; }
  onChange(cb: () => void): void { this.listeners.push(cb); }
  private changed(): void { for (const l of this.listeners) l(); }

  listDocs(): Map<string, ListDoc> { return this.lists; }
  itemDocs(): Map<string, Map<string, ItemDoc>> { return this.items; }

  write(listId: string, id: string, patch: Patch | ItemDoc): void {
    const m = this.items.get(listId);
    const d = m?.get(id);
    if (!m || !d) return;
    m.set(id, { ...d, ...patch });
    this.changed();
  }
  create(listId: string, doc: ItemDoc): void {
    if (!this.items.has(listId)) this.items.set(listId, new Map());
    this.items.get(listId)!.set(`${listId}-new-${++this.n}`, doc);
    this.changed();
  }
  delete(listId: string, id: string): void {
    this.items.get(listId)?.delete(id);
    this.changed();
  }
  addListTags(listId: string, tags: Record<string, string>): void {
    const l = this.lists.get(listId);
    if (l) l.tags = { ...(l.tags ?? {}), ...tags };
    this.changed();
  }
  reviveTags(listId: string, names: string[]): void {
    const l = this.lists.get(listId);
    if (l?.doneTags) l.doneTags = l.doneTags.filter((t) => !names.includes(t));
    this.changed();
  }
  renameTag(listId: string, from: string, to: string, itemId: string, patch: Patch): void {
    const l = this.lists.get(listId);
    if (l?.tags) {
      if (l.doneTags) l.doneTags = renamedDoneTags(l, from, to);
      l.tags = { ...l.tags, [to]: l.tags[to] || l.tags[from] };
      delete l.tags[from];
    }
    for (const [id, d] of this.items.get(listId) ?? []) {
      if (id !== itemId && d.tags?.includes(from)) d.tags = [...new Set(d.tags.map((x) => (x === from ? to : x)))];
    }
    this.write(listId, itemId, patch);
  }

  noteDocs(): Map<string, NoteDoc> { return this.notes; }
  writeNote(id: string, patch: NoteDoc): void {
    const d = this.notes.get(id);
    if (!d) return;
    this.notes.set(id, { ...d, ...patch });
    this.changed();
  }
  setNote(id: string, doc: NoteDoc): void {
    this.notes.set(id, doc);
    this.changed();
  }
  deleteNote(id: string): void {
    this.notes.delete(id);
    this.changed();
  }
}

/** A list's done tags after renaming `from` to `to` (as b-list renameTag): a done tag stays done
 *  under its new name, unless it joins a tag that is still in use. */
export function renamedDoneTags(l: ListDoc, from: string, to: string): string[] {
  const done = l.doneTags ?? [];
  if (!done.includes(from)) return done;
  if (l.tags?.[to] && !done.includes(to)) return done.filter((t) => t !== from);
  return [...new Set(done.map((t) => (t === from ? to : t)))];
}

/** Colours for tags a list doesn't have yet (b-list ensureTag). */
export function newTagColors(src: TaskSource, listId: string, tags: string[]): Record<string, string> {
  const l = src.listDocs().get(listId);
  const have = { ...(l?.tags ?? {}) };
  const all = [...src.listDocs().values()].map((x) => x.tags ?? {});
  const add: Record<string, string> = {};
  for (const t of tags) if (!have[t]) have[t] = add[t] = tagColorFor(t, have, all);
  return add;
}
