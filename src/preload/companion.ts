import { contextBridge, ipcRenderer } from "electron";
import type { CompanionApi, CompanionState, DropData } from "../shared/types";

const send = (ch: string, ...args: unknown[]) => ipcRenderer.send(`companion:${ch}`, ...args);

const api: CompanionApi = {
  onState: (cb) => void ipcRenderer.on("companion:state", (_e, s: CompanionState) => cb(s)),
  onSay: (cb) => void ipcRenderer.on("companion:say", (_e, t: string) => cb(t)),
  onCheer: (cb) => void ipcRenderer.on("companion:cheer", () => cb()),
  onBig: (cb) => void ipcRenderer.on("companion:big", (_e, b: boolean, figX: number) => cb(b, figX)),
  ready: () => send("ready"),
  click: () => send("click"),
  dblclick: () => send("dblclick"),
  menu: () => send("menu"),
  quiet: () => send("quiet"),
  drop: (d: DropData, shift: boolean) => send("drop", d, shift),
  bubble: () => send("bubble"),
};

contextBridge.exposeInMainWorld("jahshyCompanion", api);
