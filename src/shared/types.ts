// Types shared by main, preloads and renderers.
import type { AgendaEntry, DayBlock, DayChip, MonthCell, WeekDay } from "../main/calendar-logic";
export type { AgendaEntry, DayBlock, DayChip, MonthCell, WeekDay };

/** A b-list list (lists/{id}). */
export interface List {
  id: string;
  name: string;
  emoji: string;
  /** Accent colour from b-list's palette. */
  accent: string;
  /** Tag name → colour. */
  tags: Record<string, string>;
  /** Tags marked done in b-list: they stay on items but are no longer suggested. */
  doneTags?: string[];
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
  /** Focus mode, when running. */
  focus: FocusInfo | null;
  /** The panel shows tasks, or one note. */
  mode: PanelMode;
  /** The note the panel shows ("" = none yet). */
  noteId: string;
  notes: NotesData;
}

export type PanelMode = "tasks" | "notes";

/** Writing notes: the dashboard's Notes page and the panel's Notes mode. */
export interface NotesApi {
  /** Resolves to the new note's id. */
  newNote(): Promise<string>;
  setNoteText(id: string, text: string): void;
  setNoteColor(id: string, color: string): void;
  pinNote(id: string, on: boolean): void;
  moveNote(id: string, beforeId: string, afterId: string): void;
  /** Empty notes you leave are removed quietly (no undo). */
  deleteNote(id: string, quiet?: boolean): void;
  undoDeleteNote(): void;
  /** A link in a note, opened in your browser (http/https only). */
  openLink(url: string): void;
  openWeb(url?: string): void;
}

export interface PanelApi extends NotesApi {
  /** Tasks or Notes, and which note (remembered after restart). */
  setMode(mode: PanelMode): void;
  setNote(id: string): void;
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
  /** Open the big dashboard (on the open task, if any) and hide the panel. */
  openDash(): void;
  signIn(): void;
  onFocusAdd(cb: () => void): void;
  /** Focus mode: start (on a task, or none), stop, next round, skip the break. */
  focus(id: string | null): void;
  focusStop(): void;
  focusNext(): void;
  focusSkip(): void;
}

/** A reminder card (one task), or the summary of reminders missed while Jahshy wasn't running. */
export interface CardButton {
  act: string;
  label: string;
  primary?: boolean;
}

export interface CardData {
  mode: "remind" | "missed" | "focus";
  /** Focus cards: their own buttons instead of Done / Snooze / Open. */
  buttons?: CardButton[];
  id: string;
  title: string;
  listName: string;
  emoji: string;
  accent: string;
  /** "Due today", "⏰ 14:30"... */
  meta: string;
  pose: string;
  line: string;
  /** Shown when the card is ignored for a while. */
  nagPose: string;
  nagLine: string;
  nagAfterMs: number;
  /** Missed summary: the tasks. */
  items: { title: string; list: string }[];
  /** More cards waiting after this one. */
  more: number;
  sound: boolean;
}

export type CardAction = "done" | "snooze" | "open" | "dismiss" | (string & {});

export interface CardApi {
  onData(cb: (d: CardData) => void): void;
  act(action: CardAction): void;
  ready(): void;
}

// ---- dashboard ---------------------------------------------------------------------------
export type DashPage = "today" | "tasks" | "notes" | "calendar" | "settings";

/** A task on the Today page, with the list it lives in. */
export interface TodayRow extends Row {
  listId: string;
  /** "💼 Tasks" */
  list: string;
  /** "14:30" for a reminder later today, else "". */
  at: string;
}

export interface TodayData {
  /** "Wednesday, 2 December" */
  date: string;
  greeting: string;
  late: TodayRow[];
  due: TodayRow[];
  /** Reminders later today on tasks not already in late/due. */
  reminders: TodayRow[];
  tomorrow: TodayRow[];
  /** Today's calendar events. */
  events: AgendaEntry[];
  hasCalendar: boolean;
  doneToday: number;
  doneWeek: number;
}

export type FeedSource = "google" | "outlook" | "other";

export interface FeedInfo {
  id: string;
  name: string;
  source: FeedSource;
  ok: boolean;
  error: string;
  count: number;
  /** Not loaded yet. */
  pending: boolean;
}

export interface CalendarData {
  /** YYYY-MM */
  month: string;
  /** "December 2026" */
  monthLabel: string;
  /** YYYY-MM-DD */
  selected: string;
  selectedLabel: string;
  today: string;
  weeks: MonthCell[][];
  /** The week around the selected day (Sunday first), for the Week and Day views. */
  week: WeekDay[];
  /** "29 Nov – 5 Dec 2026" */
  weekLabel: string;
  agenda: AgendaEntry[];
  feeds: FeedInfo[];
  syncing: boolean;
  /** "Updated 14:05" or "". */
  synced: string;
}

export interface DashSettings {
  startWithWindows: boolean;
  soundOn: boolean;
  user: string;
  sample: boolean;
  conn: PanelData["conn"];
  version: string;
  /** Windows can encrypt calendar links on this PC. */
  secure: boolean;
  companionOn: boolean;
  celebrateOn: boolean;
  focusPreset: string;
  testMode: boolean;
  selfCareOn: boolean;
  selfCare: { id: string; name: string; on: boolean }[];
  dndFullscreen: boolean;
  dndCalls: boolean;
  quietOn: boolean;
  quietStart: string;
  quietEnd: string;
  /** "Paused until 19:30" or "". */
  paused: string;
  /** "Holding cards: you're on a call" or "". */
  busy: string;
}

/** A note (sticky note) on the Notes page. The text is markdown; the page renders it. */
export interface NoteInfo {
  id: string;
  text: string;
  /** First line without markdown marks. */
  title: string;
  color: string;
  pinned: boolean;
  order: number;
  /** How many other people it's shared with. */
  shared: number;
  /** "Edited by Tuti · 14:05" */
  edited: string;
}

export interface NotesData {
  notes: NoteInfo[];
  palette: string[];
  max: number;
}

export interface DashData {
  tasks: PanelData;
  today: TodayData;
  notes: NotesData;
  calendar: CalendarData;
  settings: DashSettings;
}

export interface DashApi extends NotesApi {
  onData(cb: (d: DashData) => void): void;
  /** Main asks to show a page (from the tray menu, or after opening a task elsewhere). */
  onPage(cb: (p: DashPage) => void): void;
  ready(): void;
  setList(id: string): void;
  check(id: string, checked: boolean): void;
  star(id: string, on: boolean): void;
  add(text: string, due?: string | null): void;
  open(id: string | null): void;
  /** Open a task from Today or the calendar on the Tasks page. */
  openTask(listId: string, id: string): void;
  setTitle(id: string, title: string): void;
  setTags(id: string, tags: string[]): void;
  setParent(id: string, on: boolean): void;
  setDue(id: string, due: string | null): void;
  setReminder(id: string, at: number | null): void;
  setRepeat(id: string, kind: RepeatKind | null, n: number): void;
  setNotes(id: string, notes: string): void;
  remove(id: string): void;
  addSub(parentId: string, text: string): void;
  move(id: string, beforeId: string, afterId: string): void;
  openWeb(url?: string): void;
  signIn(): void;
  signOut(): void;
  /** Calendar page. */
  calMonth(month: string): void;
  calSelect(date: string): void;
  newEvent(title: string, date: string, start: string, end: string): void;
  addFeed(name: string, url: string): Promise<string>;
  removeFeed(id: string): void;
  syncCalendars(): void;
  setStartWithWindows(on: boolean): void;
  setSound(on: boolean): void;
  openDataFolder(): void;
  focus(id: string | null): void;
  focusStop(): void;
  focusNext(): void;
  focusSkip(): void;
  setCompanion(on: boolean): void;
  setCelebrate(on: boolean): void;
  setFocusPreset(p: string): void;
  setSelfCare(on: boolean): void;
  setSelfCareType(type: string, on: boolean): void;
  setDnd(kind: "fullscreen" | "calls", on: boolean): void;
  setQuiet(on: boolean, start: string, end: string): void;
  /** Pause cards for a while; null resumes. */
  pause(kind: "30m" | "1h" | "tomorrow" | null): void;
}

// ---- focus mode, companion, celebration ----------------------------------------------------
/** Focus mode as the windows see it (main's FocusState). */
export interface FocusInfo {
  preset: string;
  phase: "focus" | "break";
  round: number;
  startedAt: number;
  endsAt: number;
  taskId: string | null;
  taskTitle: string;
  /** The break is over and Jahshy waits for you to start the next round. */
  waiting?: boolean;
}

export interface CompanionState {
  pose: string;
  focus: FocusInfo | null;
}

export interface CompanionApi {
  onState(cb: (s: CompanionState) => void): void;
  onSay(cb: (text: string) => void): void;
  onCheer(cb: () => void): void;
  /** figX: where his box starts inside the bigger window. */
  onBig(cb: (big: boolean, figX: number) => void): void;
  ready(): void;
  click(): void;
  dblclick(): void;
  menu(): void;
  quiet(): void;
  /** Something dragged onto him; shift: make it a task. */
  drop(d: DropData, shift: boolean): void;
  /** The speech bubble was clicked (e.g. "Saved to Inbox" opens the note). */
  bubble(): void;
}

/** What was dropped on Jahshy, as the drag carried it. */
export interface DropData {
  text?: string;
  html?: string;
  uriList?: string;
  files?: string[];
}

export interface Celebration {
  title: string;
  text: string;
  pose: string;
  sound: boolean;
}

export interface CelebrateApi {
  onShow(cb: (c: Celebration) => void): void;
  done(): void;
}
