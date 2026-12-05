// Every change Jahshy makes to tasks, written the way the b-list web app writes it (rules.ts).
import type { RepeatKind } from "../shared/types";
import { parseQuickAdd } from "./view";
import {
  autoUncheckPatch, checkPatch, duePatch, newItem, orderBetween, reminderPatch, repeatPatch, uncheckPatch, type ItemDoc, type Patch,
} from "./rules";
import { newTagColors, type TaskSource } from "./source";

export class Actions {
  constructor(private src: TaskSource) {}

  private find(id: string): { list: string; doc: ItemDoc } | null {
    for (const [list, m] of this.src.itemDocs()) {
      const d = m.get(id);
      if (d) return { list, doc: d };
    }
    return null;
  }

  private patch(id: string, fn: (d: ItemDoc) => Patch | null): void {
    const f = this.find(id);
    if (!f) return;
    const p = fn(f.doc);
    if (p && Object.keys(p).length) this.src.write(f.list, id, p);
  }

  /** `had`: tags the item already carries (only newly added ones bring a done tag back). */
  private ensureTags(listId: string, tags: string[], had: string[] = []): void {
    const add = newTagColors(this.src, listId, tags);
    if (Object.keys(add).length) this.src.addListTags(listId, add);
    // Adding a tag marked done in b-list brings it back.
    const done = this.src.listDocs().get(listId)?.doneTags ?? [];
    const back = tags.filter((t) => done.includes(t) && !had.includes(t));
    if (back.length) this.src.reviveTags(listId, back);
  }

  check(id: string, checked: boolean): void {
    const f = this.find(id);
    if (!f || !!f.doc.checked === checked) return;
    const now = Date.now();
    if (checked) this.src.write(f.list, id, checkPatch(f.doc, now, this.src.myName()));
    else {
      // Unchecked items go to the end of their list.
      const max = Math.max(0, ...[...(this.src.itemDocs().get(f.list)?.values() ?? [])].map((d) => d.order ?? 0));
      this.src.write(f.list, id, uncheckPatch(f.doc, now, max + 1));
    }
  }

  star(id: string, on: boolean): void {
    this.patch(id, () => ({ star: on }));
  }

  /** Quick add: "Buy milk #home". */
  add(listId: string, text: string, extraTags: string[] = [], due: string | null = null): void {
    const { title, tags: typed } = parseQuickAdd(text);
    if (!title || !this.src.listDocs().has(listId)) return;
    const tags = [...extraTags, ...typed.filter((t) => !extraTags.includes(t))];
    this.ensureTags(listId, tags);
    const doc = newItem(title, tags, Date.now(), this.src.myName());
    this.src.create(listId, due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? { ...doc, ...duePatch(doc, due) } : doc);
  }

  /** A sub-task: same list, tagged with its main task. */
  addSub(parentId: string, text: string): void {
    const f = this.find(parentId);
    if (!f?.doc.parent) return;
    this.add(f.list, text, [f.doc.title]);
  }

  setTitle(id: string, title: string): void {
    const f = this.find(id);
    const t = title.trim();
    if (!f || !t || t === f.doc.title) return;
    // Renaming a task with sub-tasks renames its tag on the list and on every sub-task (as in b-list).
    const tags = this.src.listDocs().get(f.list)?.tags ?? {};
    if (f.doc.parent && tags[f.doc.title]) this.src.renameTag(f.list, f.doc.title, t, id, { title: t });
    else this.src.write(f.list, id, { title: t });
  }

  setTags(id: string, tags: string[]): void {
    const f = this.find(id);
    if (!f) return;
    const clean = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
    this.ensureTags(f.list, clean, f.doc.tags ?? []);
    this.src.write(f.list, id, { tags: clean });
  }

  /** "Has sub-tasks": the task's title becomes a tag that marks its sub-tasks. */
  setParent(id: string, on: boolean): void {
    const f = this.find(id);
    if (!f) return;
    if (on) this.ensureTags(f.list, [f.doc.title]);
    this.src.write(f.list, id, { parent: on });
  }

  setDue(id: string, due: string | null): void {
    this.patch(id, (d) => ((d.due ?? null) === (due || null) ? null : duePatch(d, due || null)));
  }

  setReminder(id: string, at: number | null): void {
    this.patch(id, () => reminderPatch(at, this.src.uid()));
  }

  setRepeat(id: string, kind: RepeatKind | null, n: number): void {
    this.patch(id, (d) => repeatPatch(d, kind, n, Date.now()));
  }

  setNotes(id: string, notes: string): void {
    this.patch(id, (d) => ((d.notes ?? "") === notes ? null : { notes }));
  }

  remove(id: string): void {
    const f = this.find(id);
    if (f) this.src.delete(f.list, id);
  }

  /** Drag and drop: between two neighbours (b-list moveItem). */
  move(id: string, beforeId: string, afterId: string): void {
    const f = this.find(id);
    if (!f) return;
    const m = this.src.itemDocs().get(f.list);
    const order = orderBetween(beforeId ? m?.get(beforeId)?.order : undefined, afterId ? m?.get(afterId)?.order : undefined);
    if (order !== null) this.src.write(f.list, id, { order });
  }

  /** Repeating items whose day has come uncheck themselves (b-list does this every minute). */
  autoUncheck(): void {
    const now = Date.now();
    for (const [list, m] of this.src.itemDocs()) {
      for (const [id, d] of m) {
        const p = autoUncheckPatch(d, now);
        if (p) this.src.write(list, id, p);
      }
    }
  }
}

