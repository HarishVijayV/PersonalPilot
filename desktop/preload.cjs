const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "personalPilotDesktop",
  Object.freeze({
    signIn: () => ipcRenderer.invoke("personalpilot:sign-in"),
    finishSignIn: () => ipcRenderer.invoke("personalpilot:finish-sign-in"),
    retry: () => ipcRenderer.invoke("personalpilot:retry"),
  }),
);
