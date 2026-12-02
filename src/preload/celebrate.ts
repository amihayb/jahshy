import { contextBridge, ipcRenderer } from "electron";
import type { CelebrateApi, Celebration } from "../shared/types";

const api: CelebrateApi = {
  onShow: (cb) => void ipcRenderer.on("celebrate:show", (_e, c: Celebration) => cb(c)),
  done: () => ipcRenderer.send("celebrate:done"),
};

contextBridge.exposeInMainWorld("jahshyCelebrate", api);
