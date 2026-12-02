import { contextBridge, ipcRenderer } from "electron";
import type { CardApi, CardData } from "../shared/types";

const api: CardApi = {
  onData: (cb) => {
    ipcRenderer.on("card:data", (_e, d: CardData) => cb(d));
  },
  act: (action) => ipcRenderer.send("card:act", action),
  ready: () => ipcRenderer.send("card:ready"),
};

contextBridge.exposeInMainWorld("jahshyCard", api);
