import { contextBridge, ipcRenderer } from "electron";
import type { DashApi, DashData, DashPage } from "../shared/types";

const send = (ch: string, ...args: unknown[]) => ipcRenderer.send(`dash:${ch}`, ...args);

const api: DashApi = {
  onData: (cb) => {
    ipcRenderer.on("dash:data", (_e, d: DashData) => cb(d));
  },
  onPage: (cb) => {
    ipcRenderer.on("dash:page", (_e, p: DashPage) => cb(p));
  },
  ready: () => send("ready"),
  setList: (id) => send("setList", id),
  check: (id, checked) => send("check", id, checked),
  star: (id, on) => send("star", id, on),
  add: (text, due) => send("add", text, due ?? null),
  open: (id) => send("open", id),
  openTask: (listId, id) => send("openTask", listId, id),
  setTitle: (id, t) => send("setTitle", id, t),
  setTags: (id, tags) => send("setTags", id, tags),
  setParent: (id, on) => send("setParent", id, on),
  setDue: (id, due) => send("setDue", id, due),
  setReminder: (id, at) => send("setReminder", id, at),
  setRepeat: (id, kind, n) => send("setRepeat", id, kind, n),
  setNotes: (id, notes) => send("setNotes", id, notes),
  remove: (id) => send("remove", id),
  addSub: (id, text) => send("addSub", id, text),
  move: (id, before, after) => send("move", id, before, after),
  openWeb: (url) => send("openWeb", url),
  focus: (id) => send("focus", id),
  focusStop: () => send("focusStop"),
  focusNext: () => send("focusNext"),
  focusSkip: () => send("focusSkip"),
  signIn: () => send("signIn"),
  signOut: () => send("signOut"),
  newNote: () => ipcRenderer.invoke("dash:newNote"),
  setNoteText: (id, t) => send("setNoteText", id, t),
  setNoteColor: (id, c) => send("setNoteColor", id, c),
  pinNote: (id, on) => send("pinNote", id, on),
  moveNote: (id, before, after) => send("moveNote", id, before, after),
  deleteNote: (id, quiet) => send("deleteNote", id, !!quiet),
  undoDeleteNote: () => send("undoDeleteNote"),
  openLink: (url) => send("openLink", url),
  calMonth: (m) => send("calMonth", m),
  calSelect: (d) => send("calSelect", d),
  newEvent: (title, date, start, end) => send("newEvent", title, date, start, end),
  addFeed: (name, url) => ipcRenderer.invoke("dash:addFeed", name, url),
  removeFeed: (id) => send("removeFeed", id),
  syncCalendars: () => send("syncCalendars"),
  setStartWithWindows: (on) => send("setStartWithWindows", on),
  setSound: (on) => send("setSound", on),
  openDataFolder: () => send("openDataFolder"),
  setCompanion: (on) => send("setCompanion", on),
  setCelebrate: (on) => send("setCelebrate", on),
  setFocusPreset: (p) => send("setFocusPreset", p),
  setSelfCare: (on) => send("setSelfCare", on),
  setSelfCareType: (t, on) => send("setSelfCareType", t, on),
  setDnd: (k, on) => send("setDnd", k, on),
  setQuiet: (on, s, e) => send("setQuiet", on, s, e),
  pause: (k) => send("pause", k),
};

contextBridge.exposeInMainWorld("jahshy", api);
