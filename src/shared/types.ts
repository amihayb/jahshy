// Types shared by main, preloads and renderers.

/** A b-list list (lists/{id}). */
export interface List {
  id: string;
  name: string;
  emoji: string;
  /** Accent colour from b-list's palette. */
  accent: string;
  /** Tag name → colour. */
  tags: Record<string, string>;
}

/** A b-list item (lists/{list}/items/{id}). Same field names as the web app. */
export interface Item {
  id: string;
  list: string;
  title: string;
  tags: string[];
  checked: boolean;
  star: boolean;
  /** YYYY-MM-DD or null. */
  due: string | null;
  /** Reminder time (ms) or null. */
  remindAt?: number | null;
  /** A parent item is a group: its children are the items tagged with its title. */
  parent: boolean;
  order: number;
  notes?: string;
  checkedAt?: number | null;
}

export type Mood = "idle" | "happy" | "done" | "nag" | "wave" | "sleepy" | "thinking";

export interface Chip {
  name: string;
  color: string;
  /** Tag that is also a parent item (drawn as an outline chip, like the web app). */
  parent: boolean;
}

export interface Row {
  id: string;
  title: string;
  checked: boolean;
  star: boolean;
  chips: Chip[];
  /** "Today", "Tomorrow", "Overdue · 28/11", "02/12" or "". */
  dueLabel: string;
  late: boolean;
  /** "⏰ 14:30" or "". */
  remindLabel: string;
  due: string | null;
}

/** A block in the list: a parent item with its sub-tasks, or one loose item (parent = null, one row). */
export interface Block {
  parent: (Row & { color: string; open: number; total: number }) | null;
  rows: Row[];
}

export type RepeatKind = "day" | "weekdays" | "week" | "month" | "year" | "every";

/** Everything the task details view shows (like b-list's detail sheet). */
export interface Detail {
  id: string;
  listId: string;
  title: string;
  checked: boolean;
  star: boolean;
  chips: Chip[];
  /** Tags of this list not on the item yet (to pick from). */
  otherTags: Chip[];
  parent: boolean;
  /** Sub-tasks (when parent): open first, then done. */
  subs: { id: string; title: string; checked: boolean }[];
  /** The main task, when this item is a sub-task. */
  parentOf: { id: string; title: string } | null;
  due: string | null;
  dueLabel: string;
  late: boolean;
  /** Reminder as "YYYY-MM-DDTHH:MM" (local), or "". */
  remind: string;
  remindLabel: string;
  repeat: { kind: RepeatKind; n: number } | null;
  repeatLabel: string;
  notes: string;
  footer: string;
  webUrl: string;
}

export interface PanelData {
  lists: { id: string; name: string; emoji: string; accent: string }[];
  listId: string;
  listName: string;
  emoji: string;
  accent: string;
  /** Overdue + today, open. */
  urgent: Row[];
  /** The rest, open only, in b-list order (parents with their sub-tasks). */
  blocks: Block[];
  done: Row[];
  openCount: number;
  lateCount: number;
  mood: Mood;
  pose: string;
  line: string;
  status: string;
  sample: boolean;
  /** Connection to b-list. */
  conn: "sample" | "signedOut" | "signingIn" | "loading" | "ready" | "offline" | "error";
  user: string;
  /** The open task, or null for the list. */
  detail: Detail | null;
}

export interface PanelApi {
  onData(cb: (d: PanelData) => void): void;
  ready(): void;
  setList(id: string): void;
  check(id: string, checked: boolean): void;
  star(id: string, on: boolean): void;
  add(text: string): void;
  open(id: string | null): void;
  setTitle(id: string, title: string): void;
  setTags(id: string, tags: string[]): void;
  setParent(id: string, on: boolean): void;
  setDue(id: string, due: string | null): void;
  setReminder(id: string, at: number | null): void;
  setRepeat(id: string, kind: RepeatKind | null, n: number): void;
  setNotes(id: string, notes: string): void;
  remove(id: string): void;
  addSub(parentId: string, text: string): void;
  /** Drag and drop: place `id` between two neighbours (either may be ""). */
  move(id: string, beforeId: string, afterId: string): void;
  openWeb(url?: string): void;
  close(): void;
  signIn(): void;
  onFocusAdd(cb: () => void): void;
}
