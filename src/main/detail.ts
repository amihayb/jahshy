// The task details view (like b-list's detail sheet). Pure, unit-tested.
import type { Detail, List } from "../shared/types";
import { repeatLabel, type ItemDoc } from "./rules";
import { dueLabel, localDate } from "./view";

const pad = (n: number) => String(n).padStart(2, "0");
const FALLBACK_TAG = "#B8B8B8";

/** "2026-12-02T14:30" in local time (for <input type="datetime-local">). */
export const localDateTime = (ms: number) => {
  const d = new Date(ms);
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function stamp(ms?: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export const WEB_URL = "https://b-lists.web.app";
/** Opens the item in the b-list web app (its own #item= link). */
export const itemUrl = (listId: string, id: string) => `${WEB_URL}/#item=${encodeURIComponent(listId)}/${encodeURIComponent(id)}`;

export function detailView(list: List, docs: Map<string, ItemDoc>, id: string, now: number): Detail | null {
  const d = docs.get(id);
  if (!d) return null;
  const today = localDate(new Date(now));
  const parents = new Map([...docs.entries()].filter(([, x]) => x.parent).map(([pid, x]) => [x.title, pid]));
  const tags = d.tags ?? [];
  const chip = (name: string) => ({ name, color: list.tags[name] ?? FALLBACK_TAG, parent: parents.has(name) });
  const subs = d.parent
    ? [...docs.entries()]
        .filter(([sid, x]) => sid !== id && !x.parent && x.tags?.includes(d.title))
        .sort((a, b) => Number(!!a[1].checked) - Number(!!b[1].checked) || (a[1].order ?? 0) - (b[1].order ?? 0))
        .map(([sid, x]) => ({ id: sid, title: x.title, checked: !!x.checked }))
    : [];
  const parentTag = tags.find((t) => parents.has(t) && parents.get(t) !== id);
  const due = dueLabel(d.due ?? null, today);
  const remindOn = !!d.remindAt && (!!d.remindDue || !!d.remindSentAt);
  return {
    id,
    listId: list.id,
    title: d.title,
    checked: !!d.checked,
    star: !!d.star,
    chips: tags.map(chip),
    otherTags: Object.keys(list.tags).filter((t) => !tags.includes(t) && t !== d.title && !(list.doneTags ?? []).includes(t)).map(chip),
    parent: !!d.parent,
    subs,
    parentOf: parentTag ? { id: parents.get(parentTag)!, title: parentTag } : null,
    due: d.due ?? null,
    dueLabel: due.label,
    late: due.late && !d.checked,
    remind: d.remindAt ? localDateTime(d.remindAt) : "",
    remindLabel: remindOn ? `${d.remindDue ? "Remind me" : "Reminded"} ${localDateTime(d.remindAt!).replace("T", " ")}` : "",
    repeat: d.repeat ? { kind: d.repeat.kind, n: d.repeat.n ?? 2 } : null,
    repeatLabel: repeatLabel(d.repeat),
    notes: d.notes ?? "",
    footer: d.checked && d.checkedAt ? `Checked by ${d.checkedBy || "you"} · ${stamp(d.checkedAt)}` : `Created by ${d.createdBy || "you"} · ${stamp(d.createdAt)}`,
    webUrl: itemUrl(list.id, id),
  };
}
