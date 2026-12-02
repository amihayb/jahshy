import { contextBridge, ipcRenderer } from "electron";
import type { PanelApi, PanelData } from "../shared/types";

const send = (ch: string, ...args: unknown[]) => ipcRenderer.send(`panel:${ch}`, ...args);

const api: PanelApi = {
  onData: (cb) => {
    ipcRenderer.on("panel:data", (_e, d: PanelData) => cb(d));
  },
  onFocusAdd: (cb) => {
    ipcRenderer.on("panel:focusAdd", () => cb());
  },
  ready: () => send("ready"),
  setList: (id) => send("setList", id),
  check: (id, checked) => send("check", id, checked),
  star: (id, on) => send("star", id, on),
  add: (text) => send("add", text),
  open: (id) => send("open", id),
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
  close: () => send("close"),
  openDash: () => send("openDash"),
  signIn: () => send("signIn"),
  setMode: (m) => send("setMode", m),
  setNote: (id) => send("setNote", id),
  newNote: () => ipcRenderer.invoke("panel:newNote"),
  setNoteText: (id, t) => send("setNoteText", id, t),
  setNoteColor: (id, c) => send("setNoteColor", id, c),
  pinNote: (id, on) => send("pinNote", id, on),
  moveNote: (id, before, after) => send("moveNote", id, before, after),
  deleteNote: (id, quiet) => send("deleteNote", id, !!quiet),
  undoDeleteNote: () => send("undoDeleteNote"),
  openLink: (url) => send("openLink", url),
};

contextBridge.exposeInMainWorld("jahshy", api);
